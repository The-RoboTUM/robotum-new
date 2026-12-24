// Personal data with one edit form. Phone, university, study program and
// LinkedIn change right away; protected fields can be edited too, but saving
// sends them to the Board as a request (submit_profile_edit, migration 0019).
import { useState } from "react";
import { LockClosedIcon } from "@heroicons/react/24/outline";
import Button from "@components/ui/Button";
import { PROFILE_REQUEST_FIELDS, submitProfileEdit } from "@data";
import { logger } from "@utils/logger";
import { formatShortDate, toDate } from "@utils/relativeTime";
import { Card, Field, LINK_CLASS } from "./profileUi";
import RequestNote from "./RequestNote";
import { isPending, latestRequest } from "./requestUtils";

const OPEN_FIELDS = [
  { name: "phone", label: "Phone", type: "tel", maxLength: 50, autoComplete: "tel" },
  { name: "university", label: "University", type: "text", maxLength: 200 },
  { name: "studyProgram", label: "Study program", type: "text", maxLength: 200 },
  {
    name: "linkedinUrl",
    label: "LinkedIn",
    type: "text",
    inputMode: "url",
    maxLength: 300,
    placeholder: "https://www.linkedin.com/in/…",
    hint: "Public if you are listed on the About page.",
  },
];

// `request` = the request type the new value is sent as.
const PROTECTED_FIELDS = [
  {
    name: "fullName",
    request: PROFILE_REQUEST_FIELDS.FULL_NAME,
    label: "Full name",
    type: "text",
    maxLength: 200,
  },
  {
    name: "personalEmail",
    request: PROFILE_REQUEST_FIELDS.PERSONAL_EMAIL,
    label: "Personal email",
    type: "email",
    maxLength: 200,
  },
  {
    name: "matriculationNumber",
    request: PROFILE_REQUEST_FIELDS.MATRICULATION_NUMBER,
    label: "Matriculation number",
    type: "text",
    inputMode: "numeric",
    maxLength: 12,
  },
];

const PROTECTED_HINT =
  "You can’t change this yourself, but you can send a request: enter the new value and save.";
const PENDING_HINT =
  "You already have an open request for this. Withdraw it to send a new one.";

function ProtectedHint({ pending }) {
  return (
    <span className="flex gap-1.5">
      <LockClosedIcon aria-hidden="true" className="mt-0.5 h-3 w-3 shrink-0" />
      {pending ? PENDING_HINT : PROTECTED_HINT}
    </span>
  );
}

/** Protected fields the member filled in differently: { requestType: value }. */
function changedRequests(form, profile) {
  const requests = {};
  for (const { name, request } of PROTECTED_FIELDS) {
    const value = form[name].trim();
    // An emptied field is not a request; there is nothing to approve.
    if (value && value !== profile[name].trim()) requests[request] = value;
  }
  return requests;
}

export default function PersonalDataCard({
  profile,
  requests,
  canEdit,
  onSaved,
  onError,
}) {
  const [form, setForm] = useState(null); // null = not editing
  const [saving, setSaving] = useState(false);

  const startEdit = () =>
    setForm({
      ...Object.fromEntries(
        [...OPEN_FIELDS, ...PROTECTED_FIELDS].map((f) => [f.name, profile[f.name]]),
      ),
      note: "",
    });
  const set = (name) => (event) =>
    setForm((prev) => ({ ...prev, [name]: event.target.value }));

  const toRequest = form ? changedRequests(form, profile) : {};
  const hasRequests = Object.keys(toRequest).length > 0;
  const hasOpenRequest = (field) => isPending(latestRequest(requests, field));

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      await submitProfileEdit({
        ...form,
        requests: toRequest,
        note: hasRequests ? form.note : "",
      });
      setForm(null);
      onSaved(
        hasRequests
          ? "Saved. The Board will look at your request."
          : "Profile saved.",
      );
    } catch (err) {
      logger.error("Error saving profile:", err);
      onError(err.message || "Could not save your profile.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card
      id="profile-personal"
      title="Personal data"
      action={
        canEdit &&
        !form && (
          <Button size="xs" variant="secondary" onClick={startEdit}>
            Edit
          </Button>
        )
      }
    >
      {form ? (
        <form className="space-y-4" onSubmit={handleSubmit}>
          {OPEN_FIELDS.map(({ name, label, hint, ...input }) => (
            <Field key={name} htmlFor={`profile-${name}`} label={label} hint={hint}>
              <input
                {...input}
                id={`profile-${name}`}
                value={form[name]}
                onChange={set(name)}
                className="field-input"
              />
            </Field>
          ))}

          {PROTECTED_FIELDS.map(({ name, label, request, ...input }) => {
            const pending = hasOpenRequest(request);
            return (
              <Field
                key={name}
                htmlFor={`profile-${name}`}
                label={label}
                hint={<ProtectedHint pending={pending} />}
              >
                <input
                  {...input}
                  id={`profile-${name}`}
                  value={form[name]}
                  onChange={set(name)}
                  disabled={pending}
                  className="field-input disabled:opacity-60"
                />
              </Field>
            );
          })}

          <Field
            htmlFor="profile-robotumEmail"
            label="roboTUM email"
            hint="This is your login and can’t be changed."
          >
            <input
              id="profile-robotumEmail"
              value={profile.robotumEmail}
              disabled
              className="field-input opacity-60"
            />
          </Field>

          {hasRequests && (
            <Field htmlFor="profile-note" label="Note for the Board (optional)">
              <input
                id="profile-note"
                type="text"
                maxLength={1000}
                value={form.note}
                onChange={set("note")}
                className="field-input"
              />
            </Field>
          )}

          <div className="flex flex-wrap justify-end gap-2">
            <Button
              size="sm"
              variant="secondary"
              disabled={saving}
              onClick={() => setForm(null)}
            >
              Cancel
            </Button>
            <Button type="submit" size="sm" loading={saving}>
              {hasRequests ? "Save and send request" : "Save"}
            </Button>
          </div>
        </form>
      ) : (
        <PersonalDataList
          profile={profile}
          noteFor={(field) => (
            <RequestNote
              request={latestRequest(requests, field)}
              onSaved={onSaved}
              onError={onError}
            />
          )}
        />
      )}
    </Card>
  );
}

function PersonalDataList({ profile, noteFor }) {
  const createdAt = toDate(profile.createdAt);
  const rows = [
    ["Full name", profile.fullName, PROFILE_REQUEST_FIELDS.FULL_NAME],
    ["roboTUM email", profile.robotumEmail],
    [
      "Personal email",
      profile.personalEmail,
      PROFILE_REQUEST_FIELDS.PERSONAL_EMAIL,
    ],
    ["Phone", profile.phone],
    ["University", profile.university],
    ["Study program", profile.studyProgram],
    [
      "Matriculation number",
      profile.matriculationNumber,
      PROFILE_REQUEST_FIELDS.MATRICULATION_NUMBER,
    ],
    [
      "LinkedIn",
      // Free-text column: only link real web addresses.
      /^https?:\/\//i.test(profile.linkedinUrl) ? (
        <a
          href={profile.linkedinUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={LINK_CLASS}
        >
          {profile.linkedinUrl.replace(/^https?:\/\/(www\.)?/i, "")}
        </a>
      ) : (
        profile.linkedinUrl
      ),
    ],
    ["In the directory since", createdAt && formatShortDate(createdAt)],
  ];

  return (
    <dl className="divide-y divide-white/10">
      {rows.map(([label, value, requestField]) => (
        <div
          key={label}
          className="grid gap-1 py-2.5 text-sm sm:grid-cols-[10rem_1fr] sm:gap-4"
        >
          <dt className="text-white/50">{label}</dt>
          <dd className="min-w-0 break-words text-white">
            {value || <span className="text-white/40">Not provided</span>}
            {requestField && noteFor(requestField)}
          </dd>
        </div>
      ))}
    </dl>
  );
}
