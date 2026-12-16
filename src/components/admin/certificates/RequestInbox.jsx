// "My requests": certificates the user asked for or that were asked for them.
import { useState } from "react";
import Button from "@components/ui/Button";
import {
  CERTIFICATE_STATUS,
  downloadCertificatePdf,
  withdrawCertificateRequest,
} from "@data";
import { downloadBlob } from "@utils/certificatePdf";
import {
  certificateFileName,
  formatContribution,
  formatHours,
  formatMonthYear,
} from "@utils/certificateText";
import { StatusBadge, errorText, formatShortDate } from "./certificateUi";

export default function RequestInbox({ requests, loading, memberId, onChanged, onError }) {
  const [busyId, setBusyId] = useState(null);

  const withdraw = async (request) => {
    if (!window.confirm(`Withdraw the certificate request for ${request.fullName}?`)) return;
    setBusyId(request.id);
    try {
      await withdrawCertificateRequest(request.id);
      onChanged("Request withdrawn.");
    } catch (err) {
      onError(errorText(err, "Could not withdraw the request."));
      onChanged();
    } finally {
      setBusyId(null);
    }
  };

  const download = async (request) => {
    setBusyId(request.id);
    try {
      const blob = await downloadCertificatePdf(request.pdfPath);
      downloadBlob(blob, certificateFileName(request.fullName));
    } catch (err) {
      onError(errorText(err, "Could not download the certificate."));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section aria-labelledby="cert-inbox-heading" className="mt-10">
      <h2 id="cert-inbox-heading" className="text-base font-semibold text-white mb-3">
        My requests
      </h2>

      {loading && requests.length === 0 ? (
        <p className="text-sm text-white/60">Loading…</p>
      ) : requests.length === 0 ? (
        <div className="card-surface p-6 text-sm text-white/60">
          No requests yet. Requests you send show up here until they are signed.
        </div>
      ) : (
        <ul className="space-y-3">
          {requests.map((r) => (
            <li key={r.id} className="card-surface p-4 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-medium text-white">{r.fullName}</p>
                    <StatusBadge status={r.status} />
                  </div>
                  <p className="text-sm text-white/70">
                    {formatContribution(r)} · since {formatMonthYear(r.startMonth)} ·{" "}
                    {formatHours(r.hoursPerWeek)} h/week
                  </p>
                  <p className="text-xs text-white/50">
                    {r.issued
                      ? `Issued ${formatShortDate(r.signedOn)} by ${r.signerName}`
                      : `Requested ${formatShortDate(r.createdAt)}`}
                    {!r.issued && (r.requestedBy !== memberId && r.requestedByName
                      ? ` by ${r.requestedByName}`
                      : r.memberId !== memberId
                        ? " by you"
                        : "")}
                    {r.status === CERTIFICATE_STATUS.SIGNED &&
                      !r.issued &&
                      ` · signed ${formatShortDate(r.signedOn)} by ${r.signerName}`}
                    {r.status === CERTIFICATE_STATUS.DECLINED &&
                      ` · declined ${formatShortDate(r.declinedAt)}`}
                    {r.status === CERTIFICATE_STATUS.WITHDRAWN &&
                      ` · withdrawn ${formatShortDate(r.withdrawnAt)}`}
                  </p>
                  {r.status === CERTIFICATE_STATUS.PENDING && r.notifyBoardMemberName && (
                    <p className="text-xs text-white/50">
                      {r.boardNotifiedAt
                        ? `${r.notifyBoardMemberName} was emailed ${formatShortDate(r.boardNotifiedAt)}.`
                        : `Email to ${r.notifyBoardMemberName} not sent yet.`}
                    </p>
                  )}
                  {r.status === CERTIFICATE_STATUS.SIGNED && r.requesterNotifiedAt && (
                    <p className="text-xs text-white/50">
                      Signed-notice emailed {formatShortDate(r.requesterNotifiedAt)}.
                    </p>
                  )}
                  {r.requestReason && (
                    <p className="text-xs text-white/50 whitespace-pre-line">
                      Your reason (board only): {r.requestReason}
                    </p>
                  )}
                  {r.status === CERTIFICATE_STATUS.DECLINED && r.declineReason && (
                    <p className="text-sm text-red-200/90">Reason: {r.declineReason}</p>
                  )}
                </div>

                <div className="flex shrink-0 gap-2">
                  {r.status === CERTIFICATE_STATUS.PENDING && (
                    <Button
                      variant="secondary"
                      size="sm"
                      loading={busyId === r.id}
                      disabled={busyId !== null}
                      onClick={() => withdraw(r)}
                    >
                      Withdraw
                    </Button>
                  )}
                  {r.status === CERTIFICATE_STATUS.SIGNED && r.pdfPath && (
                    <Button
                      size="sm"
                      loading={busyId === r.id}
                      disabled={busyId !== null}
                      onClick={() => download(r)}
                    >
                      Download PDF
                    </Button>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
