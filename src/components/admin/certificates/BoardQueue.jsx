// Board view: sign or decline pending certificate requests, issue certificates
// directly, see signed ones, and manage the signature. Active tab lives in ?tab=.
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import AdminBanner from "@components/admin/AdminBanner";
import AdminTabs, { AdminTabPanel } from "@components/admin/AdminTabs";
import Button from "@components/ui/Button";
import { useAsyncData } from "@hooks/useAsyncData";
import {
  CERTIFICATE_STATUS,
  declineCertificateRequest,
  downloadCertificatePdf,
  fetchCertificateIssueMembers,
  fetchCertificateRequestsByStatus,
  fetchMySignature,
  signCertificateRequest,
} from "@data";
import { buildCertificatePdf, downloadBlob } from "@utils/certificatePdf";
import {
  certificateFileName,
  formatContribution,
  formatHours,
  formatMonthYear,
  todayIsoDate,
} from "@utils/certificateText";
import CertificatePreview from "./CertificatePreview";
import IssueForm from "./IssueForm";
import RequesterView from "./RequesterView";
import SignatureSettings from "./SignatureSettings";
import { StatusBadge, errorText, formatShortDate } from "./certificateUi";

const TAB_IDS = ["pending", "issue", "signed", "signature"];
const ID_PREFIX = "certificates";
// Issue tab: issue for a member, or request your own certificate from another
// board member (nobody signs their own).
const ISSUE_MODES = [
  { id: "member", label: "For a member" },
  { id: "self", label: "For myself" },
];
const ISSUE_PREFIX = "certificate-issue";

function useObjectUrl(blob) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!blob) {
      setUrl("");
      return undefined;
    }
    const next = URL.createObjectURL(blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [blob]);
  return url;
}

function RequestSummary({ request, myId }) {
  const forMe = myId && request.notifyBoardMember === myId;
  return (
    <div className="min-w-0 space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        <p className="font-medium text-white">{request.fullName}</p>
        <StatusBadge status={request.status} />
        {request.status === CERTIFICATE_STATUS.PENDING && forMe && (
          <span className="rounded-full border border-accent/40 bg-accent/10 px-2 py-0.5 text-[11px] text-blue-200">
            Sent to you
          </span>
        )}
      </div>
      <p className="text-sm text-white/70">
        {formatContribution(request)} · since {formatMonthYear(request.startMonth)} ·{" "}
        {formatHours(request.hoursPerWeek)} h/week
      </p>
      <p className="text-xs text-white/50">
        {request.issued
          ? `Issued ${formatShortDate(request.signedOn)} by ${request.signerName} (no request)`
          : `Requested ${formatShortDate(request.createdAt)}`}
        {!request.issued &&
          request.requestedBy !== request.memberId &&
          request.requestedByName
          ? ` by ${request.requestedByName} (project lead)`
          : ""}
        {request.status === CERTIFICATE_STATUS.PENDING &&
          request.notifyBoardMemberName &&
          !forMe &&
          ` · sent to ${request.notifyBoardMemberName}`}
        {request.status === CERTIFICATE_STATUS.SIGNED &&
          !request.issued &&
          ` · signed ${formatShortDate(request.signedOn)} by ${request.signerName}`}
      </p>
      {request.requestReason && (
        <p className="text-sm text-white/70 whitespace-pre-line">
          <span className="text-white/45">Reason: </span>
          {request.requestReason}
        </p>
      )}
    </div>
  );
}

function PendingRequest({ request, myId, signerName, signature, signatureUrl, onDone, onError, goToSignature }) {
  const [mode, setMode] = useState(null); // null | "sign" | "decline"
  const isOwn = Boolean(myId) && request.memberId === myId;
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const signedOn = todayIsoDate();

  const sign = async () => {
    setBusy(true);
    try {
      const pdfBytes = await buildCertificatePdf({
        request,
        signerName,
        signedOn,
        signature: signature.blob,
      });
      await signCertificateRequest({ requestId: request.id, pdfBytes, signedOn });
      onDone(`Certificate for ${request.fullName} signed.`);
    } catch (err) {
      onError(errorText(err, "Could not sign the certificate."));
      onDone();
    } finally {
      setBusy(false);
    }
  };

  const decline = async (event) => {
    event.preventDefault();
    setBusy(true);
    try {
      await declineCertificateRequest(request.id, reason);
      onDone(`Request from ${request.fullName} declined.`);
    } catch (err) {
      onError(errorText(err, "Could not decline the request."));
      onDone();
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className="card-surface p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <RequestSummary request={request} myId={myId} />
        {isOwn ? (
          <p className="text-xs text-white/50 sm:max-w-[14rem] sm:text-right">
            Your own certificate - another board member signs it. You can
            withdraw it under Issue certificate → For myself.
          </p>
        ) : (
          <div className="flex shrink-0 gap-2">
            <Button
              size="sm"
              variant={mode === "sign" ? "secondary" : "primary"}
              onClick={() => setMode(mode === "sign" ? null : "sign")}
              aria-expanded={mode === "sign"}
            >
              {mode === "sign" ? "Close" : "Review & sign"}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setMode(mode === "decline" ? null : "decline")}
              aria-expanded={mode === "decline"}
            >
              Decline
            </Button>
          </div>
        )}
      </div>

      {mode === "sign" && (
        <div className="mt-5 grid gap-6 border-t border-white/10 pt-5 md:grid-cols-[minmax(0,20rem)_minmax(0,1fr)] items-start">
          <CertificatePreview
            request={request}
            signedOn={signedOn}
            signerName={signerName}
            signatureUrl={signatureUrl}
          />
          <div className="space-y-3 text-sm text-white/70">
            <p>
              Check the details. Signing adds today’s date, your name and your
              saved signature, and sends the PDF to{" "}
              {request.requestedBy !== request.memberId ? "the requester and " : ""}
              {request.fullName}.
            </p>
            {signature ? (
              <Button size="sm" loading={busy} disabled={busy} onClick={sign}>
                Sign certificate
              </Button>
            ) : (
              <div className="space-y-2">
                <p className="text-amber-200">Upload your signature before signing.</p>
                <Button size="sm" variant="secondary" onClick={goToSignature}>
                  Go to My signature
                </Button>
              </div>
            )}
          </div>
        </div>
      )}

      {mode === "decline" && (
        <form onSubmit={decline} className="mt-5 space-y-3 border-t border-white/10 pt-5">
          <label htmlFor={`decline-${request.id}`} className="text-xs text-white/70">
            Reason (shown to the requester)
          </label>
          <textarea
            id={`decline-${request.id}`}
            rows={2}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="field-input"
            placeholder="e.g. Start date doesn't match our records - please send a corrected request."
            required
          />
          <Button
            type="submit"
            size="sm"
            variant="danger"
            loading={busy}
            disabled={busy || !reason.trim()}
          >
            Decline request
          </Button>
        </form>
      )}
    </li>
  );
}

export default function BoardQueue({ member, allProjects, boardMembers }) {
  const [issueMode, setIssueMode] = useState(ISSUE_MODES[0].id);
  // Other board members only: you can't ask yourself to sign.
  const otherBoardMembers = useMemo(
    () => (boardMembers ?? []).filter((b) => b.id !== member.id),
    [boardMembers, member.id],
  );
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = TAB_IDS.includes(searchParams.get("tab")) ? searchParams.get("tab") : TAB_IDS[0];
  const [successMsg, setSuccessMsg] = useState("");
  const [actionError, setActionError] = useState("");
  const [busyId, setBusyId] = useState(null);

  const pending = useAsyncData(
    () => fetchCertificateRequestsByStatus(CERTIFICATE_STATUS.PENDING),
    [],
    { errorMessage: "Failed to load certificate requests.", initialData: [] },
  );
  const signed = useAsyncData(
    () => fetchCertificateRequestsByStatus(CERTIFICATE_STATUS.SIGNED),
    [],
    { errorMessage: "Failed to load signed certificates.", initialData: [] },
  );
  const issueMembers = useAsyncData(fetchCertificateIssueMembers, [], {
    errorMessage: "Failed to load members. Has migration 0016 been applied?",
    initialData: [],
  });
  const signatureData = useAsyncData(() => fetchMySignature(member.id), [member.id], {
    errorMessage: "Failed to load your signature.",
  });
  const signature = signatureData.data;
  const signatureUrl = useObjectUrl(signature?.blob ?? null);

  // Requests addressed to this board member first, otherwise oldest first.
  const pendingSorted = useMemo(
    () =>
      [...(pending.data ?? [])].sort(
        (a, b) =>
          Number(b.notifyBoardMember === member.id) -
          Number(a.notifyBoardMember === member.id),
      ),
    [pending.data, member.id],
  );

  const tabs = useMemo(
    () => [
      { id: "pending", label: "To sign", count: pending.data?.length ?? 0 },
      { id: "issue", label: "Issue certificate" },
      { id: "signature", label: "My signature" },
      // Right end of the bar, without a count: nothing left to do there.
      { id: "signed", label: "Signed", end: true },
    ],
    [pending.data],
  );

  const changeTab = (tabId) => {
    setSuccessMsg("");
    setActionError("");
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set("tab", tabId);
        return next;
      },
      { replace: true },
    );
  };

  const handleDone = (message) => {
    if (message) {
      setActionError("");
      setSuccessMsg(message);
    }
    pending.reload();
    signed.reload();
  };
  const handleError = (message) => {
    setSuccessMsg("");
    setActionError(message);
  };

  const download = async (request) => {
    setBusyId(request.id);
    try {
      const blob = await downloadCertificatePdf(request.pdfPath);
      downloadBlob(blob, certificateFileName(request.fullName));
    } catch (err) {
      handleError(errorText(err, "Could not download the certificate."));
    } finally {
      setBusyId(null);
    }
  };

  const loadError =
    pending.error ||
    signed.error ||
    signatureData.error ||
    (activeTab === "issue" && issueMode === "member" ? issueMembers.error : "");

  return (
    <>
      <AdminBanner message={loadError || actionError} />
      <AdminBanner message={successMsg} tone="success" />

      <AdminTabs
        tabs={tabs}
        activeId={activeTab}
        onChange={changeTab}
        label="Certificate views"
        idPrefix={ID_PREFIX}
      />

      <AdminTabPanel id={activeTab} idPrefix={ID_PREFIX}>
        {activeTab === "pending" &&
          (pending.loading && pending.data.length === 0 ? (
            <p className="text-sm text-white/60">Loading…</p>
          ) : pending.data.length === 0 ? (
            <div className="card-surface p-6 text-sm text-white/60">
              Nothing to sign right now.
            </div>
          ) : (
            <ul className="space-y-3">
              {pendingSorted.map((r) => (
                <PendingRequest
                  key={r.id}
                  request={r}
                  myId={member.id}
                  signerName={member.fullName}
                  signature={signature}
                  signatureUrl={signatureUrl}
                  onDone={handleDone}
                  onError={handleError}
                  goToSignature={() => changeTab("signature")}
                />
              ))}
            </ul>
          ))}

        {activeTab === "issue" && (
          <AdminTabs
            tabs={ISSUE_MODES}
            activeId={issueMode}
            onChange={setIssueMode}
            label="Who the certificate is for"
            idPrefix={ISSUE_PREFIX}
          />
        )}
        {activeTab === "issue" && issueMode === "self" && (
          <AdminTabPanel id="self" idPrefix={ISSUE_PREFIX}>
            <RequesterView
              member={member}
              leadMembers={[]}
              allProjects={allProjects}
              boardMembers={otherBoardMembers}
              onChanged={() => pending.reload()}
            />
          </AdminTabPanel>
        )}
        {activeTab === "issue" && issueMode === "member" && (
          <AdminTabPanel id="member" idPrefix={ISSUE_PREFIX}>
            <IssueForm
              signer={member}
              members={issueMembers.data ?? []}
              membersLoading={issueMembers.loading}
              allProjects={allProjects}
              signature={signature}
              signatureUrl={signatureUrl}
              onIssued={() => {
                setActionError("");
                signed.reload();
              }}
              onError={handleError}
              goToSignature={() => changeTab("signature")}
            />
          </AdminTabPanel>
        )}

        {activeTab === "signed" &&
          (signed.loading && signed.data.length === 0 ? (
            <p className="text-sm text-white/60">Loading…</p>
          ) : signed.data.length === 0 ? (
            <div className="card-surface p-6 text-sm text-white/60">
              No certificates signed yet.
            </div>
          ) : (
            <ul className="space-y-3">
              {signed.data.map((r) => (
                <li key={r.id} className="card-surface p-4 sm:p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <RequestSummary request={r} />
                    {r.pdfPath && (
                      <Button
                        size="sm"
                        variant="secondary"
                        loading={busyId === r.id}
                        disabled={busyId !== null}
                        onClick={() => download(r)}
                      >
                        Download PDF
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          ))}

        {activeTab === "signature" && (
          <SignatureSettings
            memberId={member.id}
            signature={signature}
            signatureUrl={signatureUrl}
            onSaved={(message) => {
              setActionError("");
              setSuccessMsg(message);
              signatureData.reload();
            }}
            onError={handleError}
          />
        )}
      </AdminTabPanel>
    </>
  );
}
