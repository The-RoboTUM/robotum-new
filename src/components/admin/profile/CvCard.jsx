// The member's CV: one PDF in a private bucket.
import { useRef, useState } from "react";
import Button from "@components/ui/Button";
import {
  confirmMyCv,
  deleteMemberCv,
  MEMBER_CVS_BUCKET,
  uploadMyCv,
} from "@data";
import { logger } from "@utils/logger";
import { formatShortDate, toDate } from "@utils/relativeTime";
import { Card, Muted, openProfileFile } from "./profileUi";

export default function CvCard({ profile, cv, onSaved, onError }) {
  const inputRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const updatedAt = toDate(cv?.updatedAt);

  const run = async (action, successMessage) => {
    setBusy(true);
    try {
      await action();
      if (successMessage) onSaved(successMessage);
    } catch (err) {
      logger.error("CV action failed:", err);
      onError(err.message || "Something went wrong with your CV.");
    } finally {
      setBusy(false);
    }
  };

  const handleFile = (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    run(
      () =>
        uploadMyCv({ memberId: profile.id, file, currentPath: cv?.filePath }),
      "CV saved.",
    );
  };

  const handleDelete = () => {
    if (!window.confirm("Delete your CV? This can’t be undone.")) return;
    run(() => deleteMemberCv(cv), "CV deleted.");
  };

  return (
    <Card id="profile-cv" title="CV">
      {cv ? (
        <>
          <p className="break-words text-sm text-white">{cv.fileName}</p>
          {updatedAt && !cv.needsCheck && (
            <p className="mt-0.5 text-xs text-white/50">
              Last updated {formatShortDate(updatedAt)}
            </p>
          )}
          {cv.needsCheck && (
            <p className="mt-3 rounded-xl border border-amber-400/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
              We added this CV for you and it may be outdated. Please check it
              and replace it if needed.
            </p>
          )}
        </>
      ) : (
        <Muted>No CV uploaded yet.</Muted>
      )}

      <div className="mt-4 flex flex-wrap gap-2">
        {cv && (
          <Button
            size="xs"
            variant="secondary"
            disabled={busy}
            onClick={() => run(() => openProfileFile(MEMBER_CVS_BUCKET, cv.filePath))}
          >
            View
          </Button>
        )}
        {cv?.needsCheck && (
          <Button
            size="xs"
            variant="secondary"
            disabled={busy}
            onClick={() => run(confirmMyCv, "Thanks, your CV is marked as up to date.")}
          >
            Still up to date
          </Button>
        )}
        <Button
          size="xs"
          variant={cv ? "secondary" : "primary"}
          loading={busy}
          onClick={() => inputRef.current?.click()}
        >
          {cv ? "Replace" : "Upload PDF"}
        </Button>
        {cv && (
          <Button size="xs" variant="danger" disabled={busy} onClick={handleDelete}>
            Delete
          </Button>
        )}
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="application/pdf"
        className="hidden"
        aria-label="CV (PDF)"
        onChange={handleFile}
      />
      <p className="mt-3 text-xs text-white/50">
        PDF, up to 10 MB. Only you, the Board and admins can open it.
      </p>
    </Card>
  );
}
