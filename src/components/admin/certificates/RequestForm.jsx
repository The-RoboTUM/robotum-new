// Request a membership certificate for yourself or (project leads) for a
// member of one of your projects. The server re-checks everything
// (create_certificate_request, migration 0015).
import { useMemo, useState } from "react";
import { CheckCircleIcon } from "@heroicons/react/24/outline";
import Button from "@components/ui/Button";
import { createCertificateRequest } from "@data";
import { formatEnumLabel } from "@utils/formatCategory";
import { currentMonthValue } from "@utils/certificateText";
import CertificatePreview from "./CertificatePreview";
import { errorText } from "./certificateUi";

const MIN_HOURS = 1;
const MAX_HOURS = 40;
const MAX_REASON = 1000;
const SEARCH_FROM = 8; // show the project search when the list is this long
const STATUS_ORDER = { active: 0, paused: 1, completed: 2 };

function initialForm(person) {
  return {
    fullName: person?.fullName ?? "",
    projects: person?.projects ?? [],
    startMonth: "",
    hoursPerWeek: "",
    requestReason: "",
  };
}

/**
 * Every project, the person's current ones first; the rest active before
 * paused before completed, then by name.
 */
function orderProjects(allProjects, current) {
  const byName = new Map(allProjects.map((p) => [p.name, p]));
  // A current project missing from the list (shouldn't happen) is still offered.
  for (const name of current) {
    if (!byName.has(name)) byName.set(name, { name, status: "" });
  }
  const rank = (p) => STATUS_ORDER[p.status] ?? 3;
  return [...byName.values()]
    .map((p) => ({ ...p, current: current.includes(p.name) }))
    .sort(
      (a, b) =>
        Number(b.current) - Number(a.current) ||
        rank(a) - rank(b) ||
        a.name.localeCompare(b.name),
    );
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
  const [projectQuery, setProjectQuery] = useState("");
  // Kept between requests: people usually ask the same board member.
  const [boardId, setBoardId] = useState("");
  // Set after a successful submit: shows the confirmation instead of the form.
  const [sent, setSent] = useState(null);
  const board = boardMembers.find((b) => b.id === boardId) ?? null;

  const projectOptions = useMemo(
    () => orderProjects(allProjects ?? [], person.projects),
    [allProjects, person.projects],
  );
  const query = projectQuery.trim().toLowerCase();
  const shownProjects = query
    ? projectOptions.filter((p) => p.name.toLowerCase().includes(query))
    : projectOptions;
  // Chosen projects in list order (not click order).
  const chosenProjects = projectOptions
    .filter((p) => form.projects.includes(p.name))
    .map((p) => p.name);

  const maxMonth = currentMonthValue();
  const hours = Number(form.hoursPerWeek);
  const problems = [
    !board && "a board member to notify",
    !form.fullName.trim() && "a name",
    form.projects.length === 0 && "at least one project",
    (!form.startMonth || form.startMonth > maxMonth) && "a start month (not in the future)",
    !(hours >= MIN_HOURS && hours <= MAX_HOURS) && `hours per week (${MIN_HOURS}–${MAX_HOURS})`,
    form.requestReason.length > MAX_REASON && `a shorter reason (max ${MAX_REASON} characters)`,
  ].filter(Boolean);

  const changeFor = (id) => {
    setForId(id);
    setProjectQuery("");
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
      setProjectQuery("");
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

        <fieldset className="space-y-2">
          <legend className="text-xs text-white/70 mb-1.5">Projects</legend>
          <p className="text-[11px] text-white/45">
            {person.projects.length > 0
              ? "Current projects are ticked. Add earlier ones too, e.g. after switching teams."
              : `${person.id === member.id ? "You aren't" : `${person.fullName} isn't`} on a project right now - tick the ones ${person.id === member.id ? "you" : "they"} worked on.`}
          </p>
          {projectOptions.length >= SEARCH_FROM && (
            <>
              <label htmlFor="cert-project-search" className="sr-only">
                Search projects
              </label>
              <input
                id="cert-project-search"
                type="search"
                value={projectQuery}
                onChange={(e) => setProjectQuery(e.target.value)}
                placeholder="Search projects…"
                className="field-input"
              />
            </>
          )}
          <div className="max-h-64 overflow-y-auto rounded-lg border border-white/10 bg-canvas/30 p-1">
            {projectOptions.length === 0 ? (
              <p className="px-2 py-2 text-sm text-white/60">No projects found.</p>
            ) : shownProjects.length === 0 ? (
              <p className="px-2 py-2 text-sm text-white/60">No project matches “{projectQuery}”.</p>
            ) : (
              shownProjects.map((project) => (
                <label
                  key={project.name}
                  className="flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm text-white/80 cursor-pointer hover:bg-white/5 focus-within:bg-white/5"
                >
                  <input
                    type="checkbox"
                    checked={form.projects.includes(project.name)}
                    onChange={() => toggleProject(project.name)}
                    className="h-4 w-4 shrink-0 accent-accent focus-visible:ring-2 focus-visible:ring-accent"
                  />
                  <span className="min-w-0 flex-1 truncate">{project.name}</span>
                  {project.current && (
                    <span className="shrink-0 rounded-full border border-accent/40 bg-accent/10 px-1.5 text-[10px] text-blue-200">
                      current
                    </span>
                  )}
                  {project.status && project.status !== "active" && (
                    <span className="shrink-0 rounded-full border border-white/15 bg-white/5 px-1.5 text-[10px] text-white/55">
                      {formatEnumLabel(project.status)}
                    </span>
                  )}
                </label>
              ))
            )}
          </div>
          {chosenProjects.length > 0 && (
            <p className="text-[11px] text-white/50">
              {chosenProjects.length} selected: {chosenProjects.join(", ")}
            </p>
          )}
        </fieldset>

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
