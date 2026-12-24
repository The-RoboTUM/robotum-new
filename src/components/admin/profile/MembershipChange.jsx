// Ask for another club membership, e.g. Juniors -> Seniors. The Board decides
// (request_membership_change, migration 0020). Board itself can't be requested.
import { useState } from "react";
import Button from "@components/ui/Button";
import { ENUM_TYPES, requestMembershipChange } from "@data";
import { useEnumOptions } from "@hooks/useEnumOptions";
import { formatEnumLabel } from "@utils/formatCategory";
import { logger } from "@utils/logger";
import { Field } from "./profileUi";
import RequestNote from "./RequestNote";
import { isPending } from "./requestUtils";

const BOARD = "Board";

export default function MembershipChange({
  profile,
  request,
  canEdit,
  onSaved,
  onError,
}) {
  const { options } = useEnumOptions(ENUM_TYPES.MEMBERSHIP_TYPE, {
    includeAll: true,
  });
  const [form, setForm] = useState(null); // null = closed
  const [sending, setSending] = useState(false);

  const current = profile.memberships.map((m) => m.type);
  const available = options.filter(
    (o) => o.value !== BOARD && !current.includes(o.value),
  );
  const set = (name) => (event) =>
    setForm((prev) => ({ ...prev, [name]: event.target.value }));

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSending(true);
    try {
      await requestMembershipChange(form);
      setForm(null);
      onSaved("Request sent to the Board.");
    } catch (err) {
      logger.error("Error sending membership request:", err);
      onError(err.message || "Could not send the request.");
    } finally {
      setSending(false);
    }
  };

  return (
    <>
      <RequestNote request={request} onSaved={onSaved} onError={onError} />
      {canEdit && !form && !isPending(request) && (
        <Button
          size="xs"
          variant="secondary"
          className="mt-3"
          onClick={() =>
            setForm({
              membership: "",
              replaces: current.length === 1 ? current[0] : "",
              note: "",
            })
          }
        >
          Request a change
        </Button>
      )}
      {form && (
        <form className="mt-4 space-y-4" onSubmit={handleSubmit}>
          <Field htmlFor="membership-new" label="New membership">
            <select
              id="membership-new"
              required
              value={form.membership}
              onChange={set("membership")}
              className="field-input"
            >
              <option value="">Choose a membership</option>
              {available.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </Field>
          {current.length > 0 && (
            <Field htmlFor="membership-old" label="Replaces">
              <select
                id="membership-old"
                value={form.replaces}
                onChange={set("replaces")}
                className="field-input"
              >
                {current.map((type) => (
                  <option key={type} value={type}>
                    {formatEnumLabel(type)}
                  </option>
                ))}
                <option value="">Nothing, in addition</option>
              </select>
            </Field>
          )}
          <Field htmlFor="membership-note" label="Note for the Board (optional)">
            <input
              id="membership-note"
              type="text"
              maxLength={1000}
              value={form.note}
              onChange={set("note")}
              className="field-input"
            />
          </Field>
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              size="xs"
              variant="secondary"
              disabled={sending}
              onClick={() => setForm(null)}
            >
              Cancel
            </Button>
            <Button type="submit" size="xs" loading={sending}>
              Send request
            </Button>
          </div>
        </form>
      )}
    </>
  );
}
