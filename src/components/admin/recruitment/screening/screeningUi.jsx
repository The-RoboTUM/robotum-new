// Small helpers shared by the CV screening components.
import clsx from "clsx";
import { SKILL_LEVELS } from "@config/applicationForm";

/** Short, stable code instead of a name: "#A-1F3C". */
export const applicantCode = (id) =>
  `#A-${String(id ?? "").replace(/-/g, "").slice(0, 4).toUpperCase()}`;

/** ["CAD · a lot", "Python · some", …] from the form's skill levels. */
export function skillLevelTags(answers) {
  const levels = answers?.skillLevels ?? {};
  const order = { a_lot: 0, some: 1 };
  return Object.entries(levels)
    .filter(([, level]) => level && level !== "none")
    .sort(([, a], [, b]) => (order[a] ?? 9) - (order[b] ?? 9))
    .map(([tag, level]) => {
      const label = SKILL_LEVELS.find((l) => l.value === level)?.label ?? level;
      return `${tag} · ${label.toLowerCase()}`;
    });
}

/** True once every rubric criterion has a score. */
export const allScored = (rubric, scores) =>
  rubric.every((c) => [1, 2, 3].includes(scores?.[c.key]));

/** Pill-shaped on/off toggle, same look as the admin filter chips. */
export function ToggleChip({ active, onClick, children, disabled }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      className={clsx(
        "inline-flex items-center rounded-full border px-3 py-1 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-60",
        active
          ? "border-blue-300/40 bg-accent text-white"
          : "border-white/15 bg-white/5 text-white/70 hover:bg-white/10 hover:text-white",
      )}
    >
      {children}
    </button>
  );
}

/** Multi-select group of ToggleChips. */
export function ChipMultiSelect({ label, options, value, onChange, disabled }) {
  const selected = new Set(value ?? []);
  const toggle = (option) => {
    const next = new Set(selected);
    if (next.has(option)) next.delete(option);
    else next.add(option);
    onChange(options.filter((o) => next.has(o)));
  };

  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {options.map((option) => (
        <ToggleChip
          key={option}
          active={selected.has(option)}
          disabled={disabled}
          onClick={() => toggle(option)}
        >
          {option}
        </ToggleChip>
      ))}
    </div>
  );
}

/** Thin progress bar with an accessible label. */
export function ProgressBar({ done, total, label }) {
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  return (
    <div className="flex items-center gap-3">
      <span className="whitespace-nowrap text-sm text-white/70">
        {done} of {total} done
      </span>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={done}
        className="h-1.5 w-28 overflow-hidden rounded-full bg-white/10 sm:w-40"
      >
        <div className="h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export function SetupMissing() {
  return (
    <div className="card-inset p-6 text-sm text-white/70">
      CV screening isn&apos;t set up in the database yet. Run migration{" "}
      <code className="text-white">0011_cv_screening.sql</code> in the Supabase
      SQL editor, then reload this page.
    </div>
  );
}
