// Members' CVs, filterable by the skills and job interests from their
// profiles. Only Board and full admins get this tab (can_see_all_cvs).
import { useState } from "react";
import Button from "@components/ui/Button";
import { MemberTag } from "@components/admin/members/memberUi";
import { Field, openProfileFile } from "@components/admin/profile/profileUi";
import { SKILL_GROUPS } from "@config/memberSkills";
import { deleteMemberCv, MEMBER_CVS_BUCKET } from "@data";
import { logger } from "@utils/logger";
import { formatShortDate, toDate } from "@utils/relativeTime";

/** Tags that occur in the CV list, sorted, with how many people have them. */
function tagOptions(cvs, key) {
  const counts = new Map();
  for (const cv of cvs) {
    for (const tag of cv[key]) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  }
  return [...counts].sort(([a], [b]) => a.localeCompare(b));
}

export default function CvsTab({ cvs, onSaved, onError }) {
  const [query, setQuery] = useState("");
  const [busyId, setBusyId] = useState(null);
  const [filters, setFilters] = useState({}); // { [group key]: tag }
  const visible = cvs.filter(
    (cv) =>
      cv.memberName.toLowerCase().includes(query.trim().toLowerCase()) &&
      SKILL_GROUPS.every(({ key }) => !filters[key] || cv[key].includes(filters[key])),
  );
  const filtering = Boolean(query) || Object.values(filters).some(Boolean);

  const run = async (cv, action, successMessage) => {
    setBusyId(cv.memberId);
    try {
      await action();
      if (successMessage) onSaved(successMessage);
    } catch (err) {
      logger.error("CV action failed:", err);
      onError(err.message || "Something went wrong with this CV.");
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = (cv) => {
    if (!window.confirm(`Delete the CV of ${cv.memberName}? This can’t be undone.`)) return;
    run(cv, () => deleteMemberCv(cv), `Deleted the CV of ${cv.memberName}.`);
  };

  return (
    <>
      <label htmlFor="cv-search" className="sr-only">
        Search CVs by name
      </label>
      <input
        id="cv-search"
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        className="field-input mb-4"
        placeholder="Search by name…"
      />
      <div className="mb-5 grid gap-3 sm:grid-cols-3">
        {SKILL_GROUPS.map(({ key, label }) => (
          <Field
            key={key}
            htmlFor={`cv-filter-${key}`}
            label={key === "roles" ? "Interested in" : label}
          >
            <select
              id={`cv-filter-${key}`}
              value={filters[key] ?? ""}
              onChange={(e) =>
                setFilters((prev) => ({ ...prev, [key]: e.target.value }))
              }
              className="field-input"
            >
              <option value="">All</option>
              {tagOptions(cvs, key).map(([tag, count]) => (
                <option key={tag} value={tag}>
                  {tag} ({count})
                </option>
              ))}
            </select>
          </Field>
        ))}
      </div>
      {visible.length === 0 ? (
        <p className="text-sm text-white/60">
          {filtering ? "No CV matches your search." : "No CVs uploaded yet."}
        </p>
      ) : (
        <ul className="space-y-3">
          {visible.map((cv) => {
            const updatedAt = toDate(cv.updatedAt);
            return (
              <li
                key={cv.memberId}
                className="card-surface flex flex-wrap items-center justify-between gap-3 px-4 py-3"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-white">{cv.memberName}</p>
                  <p className="mt-0.5 break-words text-xs text-white/50">
                    {cv.fileName}
                    {updatedAt && ` · ${formatShortDate(updatedAt)}`}
                  </p>
                  <TagLine label="Skills" tags={[...cv.skillAreas, ...cv.skills]} />
                  <TagLine label="Interested in" tags={cv.roles} />
                  {cv.needsCheck && <MemberTag>May be outdated</MemberTag>}
                </div>
                <div className="flex gap-2">
                  <Button
                    size="xs"
                    variant="secondary"
                    disabled={busyId !== null}
                    onClick={() => run(cv, () => openProfileFile(MEMBER_CVS_BUCKET, cv.filePath))}
                  >
                    View
                  </Button>
                  <Button
                    size="xs"
                    variant="danger"
                    disabled={busyId !== null}
                    onClick={() => handleDelete(cv)}
                  >
                    Delete
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

function TagLine({ label, tags }) {
  if (tags.length === 0) return null;
  return (
    <p className="mt-1 break-words text-xs text-white/70">
      <span className="text-white/50">{label}: </span>
      {[...new Set(tags)].join(", ")}
    </p>
  );
}
