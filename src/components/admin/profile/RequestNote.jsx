// Status of the latest request for one field, shown next to that field:
// pending (can be withdrawn) or declined with the reason. Approved ones need
// no note, the value itself has changed. Declined ones disappear after a month;
// /admin/requests keeps them.
import { useState } from "react";
import Button from "@components/ui/Button";
import {
  CANCELLATIONS_BUCKET,
  PROFILE_REQUEST_STATUS,
  withdrawRequest,
} from "@data";
import { logger } from "@utils/logger";
import { requestTypeLabel } from "@config/requestTypes";
import { daysFromNow, toDate } from "@utils/relativeTime";
import { openProfileFile, RequestStatusBadge } from "./profileUi";

const DECLINED_VISIBLE_DAYS = 30;

export default function RequestNote({ request, onSaved, onError }) {
  const [busy, setBusy] = useState(false);
  const pending = request?.status === PROFILE_REQUEST_STATUS.PENDING;
  const decidedAt = toDate(request?.decidedAt);
  const declined =
    request?.status === PROFILE_REQUEST_STATUS.DECLINED &&
    (!decidedAt || daysFromNow(decidedAt) >= -DECLINED_VISIBLE_DAYS);
  if (!pending && !declined) return null;

  const run = async (action, successMessage) => {
    setBusy(true);
    try {
      await action();
      if (successMessage) onSaved(successMessage);
    } catch (err) {
      logger.error("Profile request action failed:", err);
      onError(err.message || "Something went wrong with your request.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-2 space-y-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-xs text-white/70">
      <div className="flex flex-wrap items-center gap-2">
        <span>
          {request.filePath
            ? "Your cancellation"
            : request.projectName
              ? `${requestTypeLabel(request.field)}: ${request.projectName}`
              : "Requested change"}
        </span>
        <RequestStatusBadge status={request.status} />
      </div>
      {!request.filePath && (
        <p className="whitespace-pre-line break-words text-white">
          {request.newValue}
        </p>
      )}
      {declined && request.declineReason && (
        <p className="break-words text-red-200">Reason: {request.declineReason}</p>
      )}
      <div className="flex flex-wrap gap-2">
        {request.filePath && (
          <Button
            size="xs"
            variant="secondary"
            disabled={busy}
            onClick={() =>
              run(() => openProfileFile(CANCELLATIONS_BUCKET, request.filePath))
            }
          >
            View PDF
          </Button>
        )}
        {pending && (
          <Button
            size="xs"
            variant="secondary"
            disabled={busy}
            onClick={() =>
              run(() => withdrawRequest(request), "Request withdrawn.")
            }
          >
            Withdraw
          </Button>
        )}
      </div>
    </div>
  );
}
