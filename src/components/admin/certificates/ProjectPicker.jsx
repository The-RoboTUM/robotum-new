// Project checklist for the certificate forms (request + Board issue): every
// project, the person's current ones first and ticked, with a search for
// long lists.
import { useState } from "react";
import { formatEnumLabel } from "@utils/formatCategory";

const SEARCH_FROM = 8; // show the project search when the list is this long
const STATUS_ORDER = { active: 0, paused: 1, completed: 2 };

/**
 * Every project, the person's current ones first; the rest active before
 * paused before completed, then by name.
 */
export function orderProjects(allProjects, current) {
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

/**
 * @param {object} props
 * @param {string} props.idPrefix      unique prefix for input ids
 * @param {object[]} props.options     result of orderProjects()
 * @param {string[]} props.selected    chosen project names
 * @param {(name: string) => void} props.onToggle
 * @param {string} props.hint          line under the legend
 */
export default function ProjectPicker({ idPrefix, options, selected, onToggle, hint }) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const shown = q ? options.filter((p) => p.name.toLowerCase().includes(q)) : options;
  // Chosen projects in list order (not click order).
  const chosen = options.filter((p) => selected.includes(p.name)).map((p) => p.name);

  return (
    <fieldset className="space-y-2">
      <legend className="text-xs text-white/70 mb-1.5">Projects</legend>
      {hint && <p className="text-[11px] text-white/45">{hint}</p>}
      {options.length >= SEARCH_FROM && (
        <>
          <label htmlFor={`${idPrefix}-project-search`} className="sr-only">
            Search projects
          </label>
          <input
            id={`${idPrefix}-project-search`}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search projects…"
            className="field-input"
          />
        </>
      )}
      <div className="max-h-64 overflow-y-auto rounded-lg border border-white/10 bg-canvas/30 p-1">
        {options.length === 0 ? (
          <p className="px-2 py-2 text-sm text-white/60">No projects found.</p>
        ) : shown.length === 0 ? (
          <p className="px-2 py-2 text-sm text-white/60">No project matches “{query}”.</p>
        ) : (
          shown.map((project) => (
            <label
              key={project.name}
              className="flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm text-white/80 cursor-pointer hover:bg-white/5 focus-within:bg-white/5"
            >
              <input
                type="checkbox"
                checked={selected.includes(project.name)}
                onChange={() => onToggle(project.name)}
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
      {chosen.length > 0 && (
        <p className="text-[11px] text-white/50">
          {chosen.length} selected: {chosen.join(", ")}
        </p>
      )}
    </fieldset>
  );
}
