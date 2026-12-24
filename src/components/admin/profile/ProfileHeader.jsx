// Name, photo, status and memberships; the photo can be changed directly.
import { useRef, useState } from "react";
import Button from "@components/ui/Button";
import MemberAvatar from "@components/admin/MemberAvatar";
import {
  MemberStatusBadge,
  MemberStatusTiming,
  MemberTag,
} from "@components/admin/members/memberUi";
import { removeMyAvatar, uploadMyAvatar } from "@data";
import { prepareAvatarImage } from "@utils/avatarImage";
import { formatEnumLabel } from "@utils/formatCategory";
import { logger } from "@utils/logger";

export default function ProfileHeader({ profile, canEdit, onSaved, onError }) {
  const inputRef = useRef(null);
  const [busy, setBusy] = useState(false);

  const run = async (action, successMessage) => {
    setBusy(true);
    try {
      await action();
      onSaved(successMessage);
    } catch (err) {
      logger.error("Error changing profile photo:", err);
      onError(err.message || "Could not change your photo.");
    } finally {
      setBusy(false);
    }
  };

  const handleFile = (event) => {
    const file = event.target.files?.[0];
    event.target.value = ""; // so the same file can be picked again
    if (!file) return;
    run(
      async () =>
        uploadMyAvatar({
          memberId: profile.id,
          file: await prepareAvatarImage(file),
          currentUrl: profile.avatarUrl,
        }),
      "Photo updated.",
    );
  };

  const handleRemove = () => {
    if (!window.confirm("Remove your profile photo?")) return;
    run(() => removeMyAvatar(profile.avatarUrl), "Photo removed.");
  };

  return (
    <section
      aria-label="Overview"
      className="card-surface flex flex-col gap-5 p-6 sm:flex-row sm:items-center sm:p-8"
    >
      <MemberAvatar
        name={profile.fullName}
        url={profile.avatarUrl}
        className="h-20 w-20 text-2xl"
      />
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-xl font-semibold text-white">
            {profile.fullName}
          </h2>
          <MemberStatusBadge status={profile.status} />
        </div>
        {profile.memberships.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {profile.memberships.map((m) => (
              <MemberTag key={m.type}>
                {formatEnumLabel(m.type)}
                {m.title && ` · ${m.title}`}
              </MemberTag>
            ))}
          </div>
        )}
        <MemberStatusTiming
          member={profile}
          statusLabel={formatEnumLabel(profile.status)}
        />
      </div>

      {canEdit && (
        <div className="space-y-2 sm:max-w-52">
          <div className="flex flex-wrap gap-2">
            <Button
              size="xs"
              variant="secondary"
              loading={busy}
              onClick={() => inputRef.current?.click()}
            >
              {profile.avatarUrl ? "Change photo" : "Add photo"}
            </Button>
            {profile.avatarUrl && (
              <Button
                size="xs"
                variant="danger"
                disabled={busy}
                onClick={handleRemove}
              >
                Remove
              </Button>
            )}
          </div>
          <input
            ref={inputRef}
            type="file"
            accept="image/*"
            className="hidden"
            aria-label="Profile photo"
            onChange={handleFile}
          />
          <p className="text-xs text-white/50">
            Your photo is public. If you are listed on the About page, it shows
            there right away.
          </p>
        </div>
      )}
    </section>
  );
}
