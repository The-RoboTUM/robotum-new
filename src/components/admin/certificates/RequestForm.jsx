// Request a membership certificate for yourself or (project leads) for a
// member of one of your projects. The server re-checks everything
// (create_certificate_request, migration 0015).
import { useMemo, useState } from "react";
import { CheckCircleIcon } from "@heroicons/react/24/outline";
import Button from "@components/ui/Button";
import { createCertificateRequest } from "@data";
import { currentMonthValue } from "@utils/certificateText";
import CertificatePreview from "./CertificatePreview";
import ProjectPicker, { orderProjects } from "./ProjectPicker";
import { MAX_HOURS, MAX_ROLE, MIN_HOURS, errorText } from "./certificateUi";

const MAX_REASON = 1000;

function initialForm(person) {
  return {
    fullName: person?.fullName ?? "",
    projects: person?.projects ?? [],
    roleTitle: person?.title ?? "",
    startMonth: "",
    hoursPerWeek: "",
    requestReason: "",
  };
}

export default function RequestForm({
  member,
  leadMembers,
  allProjects,
  boardMembers,
  onCreated,
  onError,
}) {
  const people = useMemo(() => [member, ...leadMembers], [member, leadMembers]);
  const [forId, setForId] = useState(member.id);
  const person = people.find((p) => p.id === forId) ?? member;
  const [form, setForm] = useState(() => initialForm(member));
  const [saving, setSaving] = useState(false);
  // Kept between requests: people usually ask the same board member.
  const [boardId, setBoardId] = useState("");
  // Set after a successful submit: shows the confirmation instead of the form.
  const [sent, setSent] = useState(null);
  const board = boardMembers.find((b) => b.id === boardId) ?? null;

  const projectOptions = useMemo(
    () => orderProjects(allProjects ?? [], person.projects),
    [allProjects, person.projects],
  );
  // Chosen projects in list order (not click order).
  const chosenProjects = projectOptions
    .filter((p) => form.projects.includes(p.name))
    .map((p) => p.name);

  const maxMonth = currentMonthValue();
  const hours = Number(form.hoursPerWeek);
  const problems = [
    !board && "a board member to notify",
    !form.fullName.trim() && "a name",
    form.projects.length === 0 && !form.roleTitle.trim() && "at least one project or a role",
    (!form.startMonth || form.startMonth > maxMonth) && "a start month (not in the future)",
    !(hours >= MIN_HOURS && hours <= MAX_HOURS) && `hours per week (${MIN_HOURS}–${MAX_HOURS})`,
    form.requestReason.length > MAX_REASON && `a shorter reason (max ${MAX_REASON} characters)`,
  ].filter(Boolean);

  const changeFor = (id) => {
    setForId(id);
    setForm(initialForm(people.find((p) => p.id === id)));
  };

  const toggleProject = (name) =>
    setForm((f) => ({
      ...f,
      projects: f.projects.includes(name)
        ? f.projects.filter((p) => p !== name)
        : [...f.projects, name],
    }));

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (problems.length > 0) return;
    setSaving(true);
    try {
      await createCertificateRequest({
        memberId: person.id,
        fullName: form.fullName,
        projects: chosenProjects,
        roleTitle: form.roleTitle,
        startMonth: form.startMonth,
        hoursPerWeek: hours,
        requestReason: form.requestReason,
        notifyBoardMemberId: board.id,
      });
      setSent({
        boardName: board.fullName,
        forSelf: person.id === member.id,
        forName: form.fullName.trim(),
      });
      setForm(initialForm(person));
      onCreated();
    } catch (err) {
      onError(errorText(err, "Could not send the request. Please try again."));
    } finally {
      setSaving(false);
    }
  };

  const previewRequest = {
    fullName: form.fullName,
    projects: chosenProjects,
    roleTitle: form.roleTitle,
    startMonth: form.startMonth,
    hoursPerWeek: form.hoursPerWeek,
  };

  if (sent) {
    return (
      <div className="card-surface p-6 sm:p-8" role="status">
        <div className="flex items-start gap-4">
          <CheckCircleIcon className="h-8 w-8 shrink-0 text-emerald-300" aria-hidden="true" />
          <div className="space-y-3">
            <h2 className="text-base font-semibold text-white">
              {sent.forSelf ? "Request sent" : `Request for ${sent.forName} sent`}
            </h2>
            <ul className="space-y-2 text-sm text-white/75">
              <li>
                <span className="text-white">{sent.boardName}</span> is being
                notified by email and can review it now. Any board member can
                sign it.
              </li>
              <li>
                Once it’s signed, you’ll get an email
                {member.email ? (
                  <>
                    {" "}at <span className="text-white">{member.email}</span>
                  </>
                ) : null}
                {sent.forSelf ? "" : ` and so will ${sent.forName}`}.
              </li>
              <li>
                You can follow it under “My requests” below, and withdraw it
                there while it’s pending.
              </li>
            </ul>
            <Button size="sm" variant="secondary" onClick={() => setSent(null)}>
              Request another certificate
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] items-start">
      <form onSubmit={handleSubmit} className="card-surface p-6 sm:p-8 space-y-5" noValidate>
        <div>
          <h2 className="text-base font-semibold text-white">Request a certificate</h2>
          <p className="mt-1 text-sm text-white/60">
            A board member checks and signs it. You can follow it and download
            the signed PDF under “My requests”.
          </p>
        </div>

        {leadMembers.length > 0 && (
          <div className="space-y-1.5">
            <label htmlFor="cert-for" className="text-xs text-white/70">
              Certificate for
            </label>
            <select
              id="cert-for"
              value={forId}
              onChange={(e) => changeFor(e.target.value)}
              className="field-input"
            >
              <option value={member.id}>Myself ({member.fullName})</option>
              <optgroup label="Members of my projects">
                {leadMembers.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.fullName}
                  </option>
                ))}
              </optgroup>
            </select>
            <p className="text-[11px] text-white/45">
              As a project lead you can request certificates for members of your
              projects.
            </p>
          </div>
        )}

        <div className="space-y-1.5">
          <label htmlFor="cert-name" className="text-xs text-white/70">
            Name on the certificate
          </label>
          <input
            id="cert-name"
            type="text"
            value={form.fullName}
            onChange={(e) => setForm((f) => ({ ...f, fullName: e.target.value }))}
            className="field-input"
            autoComplete="name"
            required
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="cert-role" className="text-xs text-white/70">
            Role / title <span className="text-white/40">(optional if projects are ticked)</span>
          </label>
          <input
            id="cert-role"
            type="text"
            maxLength={MAX_ROLE}
            value={form.roleTitle}
            onChange={(e) => setForm((f) => ({ ...f, roleTitle: e.target.value }))}
            className="field-input"
            placeholder="e.g. Treasurer, Head of Software"
          />
          <p className="text-[11px] text-white/45">
            Printed as “contributing as …”. Prefilled from the membership title -
            board members usually give their role instead of projects.
          </p>
        </div>

        <ProjectPicker
          key={person.id}
          idPrefix="cert"
          options={projectOptions}
          selected={form.projects}
          onToggle={toggleProject}
          hint={
            person.projects.length > 0
              ? "Current projects are ticked. Add earlier ones too, e.g. after switching teams."
              : `${person.id === member.id ? "You aren't" : `${person.fullName} isn't`} on a project right now - tick the ones ${person.id === member.id ? "you" : "they"} worked on, or just give a role.`
          }
        />

        <div className="grid gap-5 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label htmlFor="cert-start" className="text-xs text-white/70">
              Member since
            </label>
            <input
              id="cert-start"
              type="month"
              max={maxMonth}
              value={form.startMonth}
              onChange={(e) => setForm((f) => ({ ...f, startMonth: e.target.value }))}
              className="field-input [color-scheme:dark]"
              required
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="cert-hours" className="text-xs text-white/70">
              Average hours per week
            </label>
            <input
              id="cert-hours"
              type="number"
              inputMode="decimal"
              min={MIN_HOURS}
              max={MAX_HOURS}
              step="0.5"
              value={form.hoursPerWeek}
              onChange={(e) => setForm((f) => ({ ...f, hoursPerWeek: e.target.value }))}
              className="field-input"
              required
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="cert-reason" className="text-xs text-white/70">
            Reason for the request <span className="text-white/40">(optional)</span>
          </label>
          <textarea
            id="cert-reason"
            rows={3}
            maxLength={MAX_REASON}
            value={form.requestReason}
            onChange={(e) => setForm((f) => ({ ...f, requestReason: e.target.value }))}
            className="field-input"
            placeholder="e.g. For a job application at … / for my scholarship / proof for TUM credits"
          />
          <p className="text-[11px] text-white/45">
            Only the board sees this. It is not printed on the certificate.
          </p>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="cert-board" className="text-xs text-white/70">
            Board member to notify
          </label>
          <select
            id="cert-board"
            value={boardId}
            onChange={(e) => setBoardId(e.target.value)}
            className="field-input"
            required
          >
            <option value="">Choose a board member…</option>
            {boardMembers.map((b) => (
              <option key={b.id} value={b.id}>
                {b.fullName}
              </option>
            ))}
          </select>
          <p className="text-[11px] text-white/45">
            {boardMembers.length === 0
              ? "No active board member with a roboTUM email found - ask an admin to check the Board memberships."
              : "They get an email about your request. Any board member can sign it."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <Button type="submit" size="sm" loading={saving} disabled={problems.length > 0 || saving}>
            Send request
          </Button>
          {problems.length > 0 && (
            <p className="text-xs text-white/50">Still needed: {problems.join(", ")}.</p>
          )}
        </div>
      </form>

      <div className="space-y-2 lg:sticky lg:top-6">
        <p className="text-[11px] uppercase tracking-[0.12em] text-white/50">Preview</p>
        <CertificatePreview request={previewRequest} highlight />
        <p className="text-[11px] text-white/45">
          Date, signature and board member are added when it is signed.
        </p>
      </div>
    </div>
  );
}
