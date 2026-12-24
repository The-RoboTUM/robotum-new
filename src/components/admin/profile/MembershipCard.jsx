// Membership: current status, asking for another membership, and cancelling the NEXT Prototypes membership,
// which is how a member asks to be set to inactive.
import { useState } from "react";
import Button from "@components/ui/Button";
import {
  MemberStatusBadge,
  MemberTag,
} from "@components/admin/members/memberUi";
import { MEMBER_STATUS_ACTIVE, PROFILE_REQUEST_FIELDS } from "@data";
import { formatEnumLabel } from "@utils/formatCategory";
import CancellationForm from "./CancellationForm";
import MembershipChange from "./MembershipChange";
import { Card, Muted } from "./profileUi";
import RequestNote from "./RequestNote";
import { isPending, latestRequest } from "./requestUtils";

export default function MembershipCard({
  profile,
  requests,
  canEdit,
  onSaved,
  onError,
}) {
  const [open, setOpen] = useState(false);
  const request = latestRequest(requests, PROFILE_REQUEST_FIELDS.CANCELLATION);
  const canCancel =
    canEdit && profile.status === MEMBER_STATUS_ACTIVE && !isPending(request);

  return (
    <Card id="profile-membership" title="Membership">
      <div className="flex flex-wrap items-center gap-1.5">
        <MemberStatusBadge status={profile.status} />
        {profile.memberships.map((m) => (
          <MemberTag key={m.type}>
            {formatEnumLabel(m.type)}
            {m.title && ` · ${m.title}`}
          </MemberTag>
        ))}
      </div>

      <MembershipChange
        profile={profile}
        request={latestRequest(requests, PROFILE_REQUEST_FIELDS.MEMBERSHIP)}
        canEdit={canEdit}
        onSaved={onSaved}
        onError={onError}
      />

      {(canCancel || request) && (
        <div className="mt-5 border-t border-white/10 pt-5">
          <h3 className="text-sm font-semibold text-white">
            Cancel NEXT Prototypes membership
          </h3>
          <RequestNote request={request} onSaved={onSaved} onError={onError} />
          {canCancel &&
            (open ? (
              <CancellationForm
                profile={profile}
                onClose={() => setOpen(false)}
                onSent={() => {
                  setOpen(false);
                  onSaved("Cancellation sent to the Board.");
                }}
                onError={onError}
              />
            ) : (
              <div className="mt-2 space-y-3">
                <Muted>
                  Leaving roboTUM? Fill in and sign the cancellation form. Once
                  the Board approves it, your account is set to inactive.
                </Muted>
                <Button size="xs" variant="secondary" onClick={() => setOpen(true)}>
                  Start cancellation
                </Button>
              </div>
            ))}
        </div>
      )}
    </Card>
  );
}
