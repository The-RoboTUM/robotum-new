// Board: issue a certificate directly - pick a member, fill in the details and
// sign it right away with the saved signature. No request from the member is
// needed. The server re-checks everything (issue_certificate, migration 0016).
import { useMemo, useState } from "react";
import { CheckCircleIcon } from "@heroicons/react/24/outline";
import Button from "@components/ui/Button";
import { issueCertificate } from "@data";
import { formatEnumLabel } from "@utils/formatCategory";
import { buildCertificatePdf, downloadBlob } from "@utils/certificatePdf";
import { certificateFileName, currentMonthValue, todayIsoDate } from "@utils/certificateText";
import CertificatePreview from "./CertificatePreview";
import ProjectPicker, { orderProjects } from "./ProjectPicker";
import { MAX_HOURS, MAX_ROLE, MIN_HOURS, errorText } from "./certificateUi";

// Option groups of the member picker, in this order; other statuses after.
const STATUS_GROUPS = ["active", "inactive", "alumni"];

function initialForm(person) {
  return {
    fullName: person?.fullName ?? "",
    projects: person?.projects ?? [],
    roleTitle: person?.title ?? "",
    startMonth: "",
    hoursPerWeek: "",
  };
}

function groupMembers(members) {
  const groups = new Map();
  for (const m of members) {
    const key = m.status || "other";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(m);
  }
  const rank = (key) => {
    const i = STATUS_GROUPS.indexOf(key);
    return i === -1 ? STATUS_GROUPS.length : i;
  };
  return [...groups.entries()].sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b));
}

/**
 * @param {object} props
 * @param {object} props.signer         the signed-in Board member { id, fullName }
 * @param {object[]} props.members      fetchCertificateIssueMembers()
 * @param {boolean} props.membersLoading
 * @param {object[]} props.allProjects  { name, status }[]
 * @param {object|null} props.signature fetchMySignature()
 * @param {string} props.signatureUrl   object URL of the signature image
 */
export default function IssueForm({
  signer,
  members,
  membersLoading,
  allProjects,
  signature,
  signatureUrl,
  onIssued,
  onError,
  goToSignature,
}) {
  const [forId, setForId] = useState("");
  const person = members.find((m) => m.id === forId) ?? null;
  const [form, setForm] = useState(() => initialForm(null));
  const [saving, setSaving] = useState(false);
  // Set after issuing: shows the confirmation (with the PDF) instead of the form.
  const [issued, setIssued] = useState(null);
  const signedOn = todayIsoDate();

  const grouped = useMemo(() => groupMembers(members), [members]);
  const projectOptions = useMemo(
    () => orderProjects(allProjects ?? [], person?.projects ?? []),
    [allProjects, person],
  );
  const chosenProjects = projectOptions
    .filter((p) => form.projects.includes(p.name))
    .map((p) => p.name);

  const maxMonth = currentMonthValue();
  const hours = Number(form.hoursPerWeek);
  const problems = [
    !person && "a member",
    !form.fullName.trim() && "a name",
    form.projects.length === 0 && !form.roleTitle.trim() && "at least one project or a role",
    (!form.startMonth || form.startMonth > maxMonth) && "a start month (not in the future)",
    !(hours >= MIN_HOURS && hours <= MAX_HOURS) && `hours per week (${MIN_HOURS}–${MAX_HOURS})`,
    !signature && "your saved signature",
  ].filter(Boolean);

  const changeFor = (id) => {
    setForId(id);
    setForm(initialForm(members.find((m) => m.id === id)));
  };

  const toggleProject = (name) =>
    setForm((f) => ({
      ...f,
      projects: f.projects.includes(name)
        ? f.projects.filter((p) => p !== name)
        : [...f.projects, name],
    }));

  const previewRequest = {
    fullName: form.fullName,
    projects: chosenProjects,
    roleTitle: form.roleTitle,
    startMonth: form.startMonth,
    hoursPerWeek: form.hoursPerWeek,
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (problems.length > 0) return;
    setSaving(true);
    try {
      const fullName = form.fullName.trim();
      const pdfBytes = await buildCertificatePdf({
        request: { ...previewRequest, fullName },
        signerName: signer.fullName,
        signedOn,
        signature: signature.blob,
      });
      await issueCertificate({
        memberId: person.id,
        fullName,
        projects: chosenProjects,
        roleTitle: form.roleTitle,
        startMonth: form.startMonth,
        hoursPerWeek: hours,
        signedOn,
        pdfBytes,
      });
      setIssued({ fullName, pdf: new Blob([pdfBytes], { type: "application/pdf" }) });
      setForId("");
      setForm(initialForm(null));
      onIssued();
    } catch (err) {
      onError(errorText(err, "Could not issue the certificate. Please try again."));
    } finally {
      setSaving(false);
    }
  };

  if (issued) {
    return (
      <div className="card-surface p-6 sm:p-8" role="status">
        <div className="flex items-start gap-4">
          <CheckCircleIcon className="h-8 w-8 shrink-0 text-emerald-300" aria-hidden="true" />
          <div className="space-y-3">
            <h2 className="text-base font-semibold text-white">
              Certificate for {issued.fullName} issued and signed
            </h2>
            <ul className="space-y-2 text-sm text-white/75">
              <li>
                {issued.fullName} gets an email and can download it under “My
                requests”.
              </li>
              <li>It is listed under “Signed” for the whole board.</li>
            </ul>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                onClick={() => downloadBlob(issued.pdf, certificateFileName(issued.fullName))}
              >
                Download PDF
              </Button>
              <Button size="sm" variant="secondary" onClick={() => setIssued(null)}>
                Issue another certificate
              </Button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] items-start">
      <form onSubmit={handleSubmit} className="card-surface p-6 sm:p-8 space-y-5" noValidate>
        <div>
          <h2 className="text-base font-semibold text-white">Issue a certificate</h2>
          <p className="mt-1 text-sm text-white/60">
            Fill in the details for a member and sign right away - no request
            needed. The member is emailed and can download the PDF.
          </p>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="issue-for" className="text-xs text-white/70">
            Member
          </label>
          <select
            id="issue-for"
            value={forId}
            onChange={(e) => changeFor(e.target.value)}
            className="field-input"
            disabled={membersLoading && members.length === 0}
            required
          >
            <option value="">
              {membersLoading && members.length === 0 ? "Loading members…" : "Choose a member…"}
            </option>
            {grouped.map(([status, list]) => (
              <optgroup key={status} label={formatEnumLabel(status)}>
                {list.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.fullName}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          <p className="text-[11px] text-white/45">
            You can’t issue a certificate for yourself - use “For myself” above
            to request yours from another board member.
          </p>
        </div>

        {person && (
          <>
            <div className="space-y-1.5">
              <label htmlFor="issue-name" className="text-xs text-white/70">
                Name on the certificate
              </label>
              <input
                id="issue-name"
                type="text"
                value={form.fullName}
                onChange={(e) => setForm((f) => ({ ...f, fullName: e.target.value }))}
                className="field-input"
                required
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="issue-role" className="text-xs text-white/70">
                Role / title <span className="text-white/40">(optional if projects are ticked)</span>
              </label>
              <input
                id="issue-role"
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
              idPrefix="issue"
              options={projectOptions}
              selected={form.projects}
              onToggle={toggleProject}
              hint={
                person.projects.length > 0
                  ? "Current projects are ticked. Add earlier ones too, e.g. after switching teams."
                  : `${person.fullName} isn't on a project right now - tick the ones they worked on, or just give a role.`
              }
            />

            <div className="grid gap-5 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor="issue-start" className="text-xs text-white/70">
                  Member since
                </label>
                <input
                  id="issue-start"
                  type="month"
                  max={maxMonth}
                  value={form.startMonth}
                  onChange={(e) => setForm((f) => ({ ...f, startMonth: e.target.value }))}
                  className="field-input [color-scheme:dark]"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="issue-hours" className="text-xs text-white/70">
                  Average hours per week
                </label>
                <input
                  id="issue-hours"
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
          </>
        )}

        {!signature && (
          <div className="space-y-2 rounded-lg border border-amber-400/30 bg-amber-500/10 p-3 text-sm">
            <p className="text-amber-200">Add your signature before issuing certificates.</p>
            <Button type="button" size="sm" variant="secondary" onClick={goToSignature}>
              Go to My signature
            </Button>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <Button type="submit" size="sm" loading={saving} disabled={problems.length > 0 || saving}>
            Sign &amp; issue certificate
          </Button>
          {problems.length > 0 && (
            <p className="text-xs text-white/50">Still needed: {problems.join(", ")}.</p>
          )}
        </div>
      </form>

      <div className="space-y-2 lg:sticky lg:top-6">
        <p className="text-[11px] uppercase tracking-[0.12em] text-white/50">Preview</p>
        <CertificatePreview
          request={previewRequest}
          highlight
          signedOn={signedOn}
          signerName={signer.fullName}
          signatureUrl={signatureUrl}
        />
        <p className="text-[11px] text-white/45">
          Signed with today’s date, your name and your saved signature.
        </p>
      </div>
    </div>
  );
}
