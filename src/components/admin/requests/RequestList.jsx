// Member requests with approve / decline, on the dashboard and /admin/requests.
import { useState } from "react";
import { Link } from "react-router-dom";
import Button from "@components/ui/Button";
import {
  Field,
  LINK_CLASS,
  openProfileFile,
  RequestStatusBadge,
} from "@components/admin/profile/profileUi";
import { requestTypeLabel } from "@config/requestTypes";
import {
  CANCELLATIONS_BUCKET,
  decideRequest,
  PROFILE_REQUEST_FIELDS,
  PROFILE_REQUEST_STATUS,
} from "@data";
import { logger } from "@utils/logger";
import { formatShortDate, toDate } from "@utils/relativeTime";

// Show "(empty) → new value" when there was nothing before.
const PERSONAL_FIELDS = [
  PROFILE_REQUEST_FIELDS.FULL_NAME,
  PROFILE_REQUEST_FIELDS.PERSONAL_EMAIL,
  PROFILE_REQUEST_FIELDS.MATRICULATION_NUMBER,
];

/** What changes, in one line. */
function RequestChange({ request: r }) {
  if (r.field === PROFILE_REQUEST_FIELDS.CANCELLATION) return "Active → Inactive";
  const showsOld = r.oldValue || PERSONAL_FIELDS.includes(r.field);
  return (
    <>
      {showsOld && (
        <span className="text-white/50">{r.oldValue || "(empty)"} → </span>
      )}
      {r.newValue}
    </>
  );
}

/** Who can decide: Board members see here which lead got the request. */
function DecidedBy({ request: r }) {
  if (!r.projectId) return "Board";
  return r.leadName ? `${r.leadName} (project lead) or Board` : "Board";
}

/**
 * Open and decided requests. Buttons only show where the database says this
 * user may decide (`canDecide`).
 */
export default function RequestList({
  requests,
  onSaved,
  onError,
  emptyText = "No open requests.",
}) {
  const [busyId, setBusyId] = useState(null);
  const [declining, setDeclining] = useState(null); // { id, reason }

  const decide = async (request, decision) => {
    if (
      decision.approve &&
      request.field === PROFILE_REQUEST_FIELDS.CANCELLATION &&
      !window.confirm(
        `Set ${request.memberName} to inactive?\n\nTheir Google account is suspended and later deleted automatically unless they sign in to Google again.`,
      )
    ) {
      return;
    }
    setBusyId(request.id);
    try {
      await decideRequest(request.id, decision);
      setDeclining(null);
      onSaved(
        `Request from ${request.memberName} ${decision.approve ? "approved" : "declined"}.`,
      );
    } catch (err) {
      logger.error("Error deciding request:", err);
      onError(
        // Postgres unique_violation, e.g. another member has this email.
        err.code === "23505"
          ? "Another member already uses this value."
          : err.message || "Could not save the decision.",
      );
    } finally {
      setBusyId(null);
    }
  };

  const viewPdf = async (request) => {
    try {
      await openProfileFile(CANCELLATIONS_BUCKET, request.filePath);
    } catch (err) {
      logger.error("Error opening cancellation PDF:", err);
      onError("Could not open the PDF.");
    }
  };

  if (requests.length === 0) {
    return <p className="text-sm text-white/60">{emptyText}</p>;
  }

  return (
    <ul className="space-y-3">
      {requests.map((r) => {
        const manual = r.field === PROFILE_REQUEST_FIELDS.ASSIGNMENTS;
        const cancellation = r.field === PROFILE_REQUEST_FIELDS.CANCELLATION;
        const pending = r.status === PROFILE_REQUEST_STATUS.PENDING;
        const decidedAt = toDate(r.decidedAt);
        const createdAt = toDate(r.createdAt);
        return (
          <li key={r.id} className="card-surface space-y-3 p-4 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 space-y-1 text-sm">
                <p className="font-medium text-white">{r.memberName}</p>
                <p className="text-white/60">
                  {requestTypeLabel(r.field)}
                  {r.projectName && (
                    <span className="text-white"> · {r.projectName}</span>
                  )}
                </p>
                <p className="whitespace-pre-line break-words text-white">
                  <RequestChange request={r} />
                </p>
                {r.note && <p className="text-white/70">Note: {r.note}</p>}
                {createdAt && (
                  <p className="text-xs text-white/50">
                    Requested {formatShortDate(createdAt)}
                    {pending && (
                      <>
                        {" · Decided by: "}
                        <DecidedBy request={r} />
                      </>
                    )}
                  </p>
                )}
                {!pending && (
                  <p className="text-xs text-white/50">
                    {r.status === PROFILE_REQUEST_STATUS.APPROVED
                      ? "Approved"
                      : "Declined"}
                    {r.decidedByName && ` by ${r.decidedByName}`}
                    {decidedAt && ` on ${formatShortDate(decidedAt)}`}
                  </p>
                )}
                {r.declineReason && (
                  <p className="break-words text-red-200">
                    Reason: {r.declineReason}
                  </p>
                )}
                {pending && manual && (
                  <p className="text-xs text-amber-200">
                    Make this change in{" "}
                    <Link to="/admin/members" className={LINK_CLASS}>
                      Members
                    </Link>{" "}
                    first, then mark it as done.
                  </p>
                )}
                {pending && cancellation && (
                  <p className="text-xs text-amber-200">
                    The PDF isn’t sent to NEXT Prototypes automatically. Please
                    forward it to them.
                  </p>
                )}
                {r.filePath && (
                  <Button size="xs" variant="secondary" onClick={() => viewPdf(r)}>
                    View PDF
                  </Button>
                )}
              </div>
              {!pending ? (
                <RequestStatusBadge status={r.status} />
              ) : !r.canDecide ? (
                <p className="text-xs text-white/50">
                  Someone else has to decide this.
                </p>
              ) : (
                declining?.id !== r.id && (
                  <div className="flex shrink-0 gap-2">
                    <Button
                      size="xs"
                      loading={busyId === r.id}
                      disabled={busyId !== null}
                      onClick={() => decide(r, { approve: true })}
                    >
                      {manual ? "Mark as done" : "Approve"}
                    </Button>
                    <Button
                      size="xs"
                      variant="secondary"
                      disabled={busyId !== null}
                      onClick={() => setDeclining({ id: r.id, reason: "" })}
                    >
                      Decline
                    </Button>
                  </div>
                )
              )}
            </div>
            {declining?.id === r.id && (
              <form
                className="space-y-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  decide(r, { approve: false, reason: declining.reason });
                }}
              >
                <Field
                  htmlFor={`decline-${r.id}`}
                  label={`Reason (${r.memberName} will see this)`}
                >
                  <input
                    id={`decline-${r.id}`}
                    type="text"
                    required
                    maxLength={500}
                    value={declining.reason}
                    onChange={(e) =>
                      setDeclining({ id: r.id, reason: e.target.value })
                    }
                    className="field-input"
                  />
                </Field>
                <div className="flex justify-end gap-2">
                  <Button
                    size="xs"
                    variant="secondary"
                    onClick={() => setDeclining(null)}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    size="xs"
                    variant="danger"
                    loading={busyId === r.id}
                  >
                    Decline request
                  </Button>
                </div>
              </form>
            )}
          </li>
        );
      })}
    </ul>
  );
}
