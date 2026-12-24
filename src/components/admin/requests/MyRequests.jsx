// For every member: what can be requested, who decides, and their own requests.
import { useState } from "react";
import { Link } from "react-router-dom";
import Button from "@components/ui/Button";
import {
  Card,
  LINK_CLASS,
  Muted,
  RequestStatusBadge,
} from "@components/admin/profile/profileUi";
import { REQUEST_TYPES, requestTypeLabel } from "@config/requestTypes";
import {
  PROFILE_REQUEST_FIELDS,
  PROFILE_REQUEST_STATUS,
  withdrawRequest,
} from "@data";
import { logger } from "@utils/logger";
import { formatShortDate, toDate } from "@utils/relativeTime";

export default function MyRequests({ requests, onSaved, onError }) {
  return (
    <div className="grid items-start gap-6 lg:grid-cols-2">
      <Card id="requests-mine" title="Your requests">
        <OwnRequests requests={requests} onSaved={onSaved} onError={onError} />
      </Card>
      <Card id="requests-types" title="What you can request">
        <ul className="divide-y divide-white/10">
          {REQUEST_TYPES.map((t) => (
            <li key={t.field} className="space-y-0.5 py-3 text-sm">
              <Link to={`/admin/profile#${t.anchor}`} className={LINK_CLASS}>
                {t.label}
              </Link>
              <p className="text-white/70">{t.description}</p>
              <p className="text-xs text-white/50">Decided by: {t.decidedBy}</p>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-white/50">
          Some projects and departments come with admin rights. The Board
          decides who joins those. Phone, university, study program, LinkedIn,
          photo, CV and skills you can change yourself.
        </p>
      </Card>
    </div>
  );
}

function OwnRequests({ requests, onSaved, onError }) {
  const [busyId, setBusyId] = useState(null);

  const withdraw = async (request) => {
    setBusyId(request.id);
    try {
      await withdrawRequest(request);
      onSaved("Request withdrawn.");
    } catch (err) {
      logger.error("Error withdrawing request:", err);
      onError(err.message || "Could not withdraw the request.");
    } finally {
      setBusyId(null);
    }
  };

  if (requests.length === 0) {
    return <Muted>You haven’t sent any requests yet.</Muted>;
  }

  return (
    <ul className="divide-y divide-white/10">
      {requests.map((r) => {
        const createdAt = toDate(r.createdAt);
        const pending = r.status === PROFILE_REQUEST_STATUS.PENDING;
        return (
          <li key={r.id} className="space-y-1 py-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="min-w-0 break-words text-white">
                {requestTypeLabel(r.field)}
                {r.projectName && ` · ${r.projectName}`}
              </span>
              <RequestStatusBadge status={r.status} />
            </div>
            {r.field !== PROFILE_REQUEST_FIELDS.CANCELLATION &&
              r.field !== PROFILE_REQUEST_FIELDS.PROJECT_LEAVE && (
                <p className="break-words text-white/70">{r.newValue}</p>
              )}
            {r.declineReason && (
              <p className="break-words text-red-200">Reason: {r.declineReason}</p>
            )}
            <p className="text-xs text-white/50">
              {createdAt && `Requested ${formatShortDate(createdAt)}`}
              {pending &&
                ` · Waiting for ${r.leadName ? `${r.leadName} or the Board` : "the Board"}`}
              {!pending && r.decidedByName && ` · Decided by ${r.decidedByName}`}
            </p>
            {pending && (
              <Button
                size="xs"
                variant="secondary"
                loading={busyId === r.id}
                disabled={busyId !== null}
                onClick={() => withdraw(r)}
              >
                Withdraw
              </Button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
