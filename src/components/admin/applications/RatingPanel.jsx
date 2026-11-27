// CV screening: "Your rating" form + everyone's ratings for one application.
// Other people's ratings stay hidden until you've rated (so they don't
// influence you) - "Show anyway" reveals them.
//
// Later (permissions): only people allowed to rate see the form, only people
// allowed to see results see "All ratings".
import { useState } from "react";
import clsx from "clsx";
import Button from "@components/ui/Button";
import { RATING_SCALE } from "@data";
import { formatScore } from "@utils/applicationRatings";
import { formatDate } from "./applicationUi";

const SCORE_FIELDS = [
  {
    key: "softSkillScore",
    column: "soft_skill_score",
    label: "Soft skills",
    hint: "“How you work” answers",
  },
  {
    key: "hardSkillScore",
    column: "hard_skill_score",
    label: "Hard skills",
    hint: "“Skills & experience” + CV",
  },
];

const fromRow = (row) => ({
  softSkillScore: row?.soft_skill_score ?? null,
  hardSkillScore: row?.hard_skill_score ?? null,
  comment: row?.comment ?? "",
});

function ScorePicker({ id, label, hint, value, onChange, disabled }) {
  return (
    <div className="flex flex-col gap-1.5">
      <div id={`${id}-label`} className="flex items-baseline justify-between gap-2">
        <span className="text-sm font-medium text-white">{label}</span>
        <span className="text-[11px] text-white/45">{hint}</span>
      </div>
      <div role="radiogroup" aria-labelledby={`${id}-label`} className="flex gap-1.5">
        {RATING_SCALE.map((n) => {
          const active = value === n;
          return (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={active}
              disabled={disabled}
              // Click the chosen score again to clear it.
              onClick={() => onChange(active ? null : n)}
              className={clsx(
                "h-9 flex-1 rounded-lg border text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-60",
                active
                  ? "border-blue-300/40 bg-accent text-white"
                  : "border-white/15 bg-white/5 text-white/70 hover:bg-white/10 hover:text-white",
              )}
            >
              {n}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Scores({ soft, hard }) {
  return (
    <span className="whitespace-nowrap text-sm text-white">
      Soft <strong>{formatScore(soft) || "–"}</strong>
      <span className="text-white/35"> · </span>
      Hard <strong>{formatScore(hard) || "–"}</strong>
    </span>
  );
}

export default function RatingPanel({
  summary,
  onSave,
  onDelete,
  saving,
  hasNext,
  ratingsUnavailable,
}) {
  const mine = summary.mine;
  const [draft, setDraft] = useState(() => fromRow(mine));
  const [revealOthers, setRevealOthers] = useState(false);

  const others = summary.all.filter((r) => r.id !== mine?.id);
  const hasScore = draft.softSkillScore != null || draft.hardSkillScore != null;
  const saved = fromRow(mine);
  const dirty =
    draft.softSkillScore !== saved.softSkillScore ||
    draft.hardSkillScore !== saved.hardSkillScore ||
    draft.comment.trim() !== saved.comment.trim();
  const showOthers = Boolean(mine) || revealOthers;

  if (ratingsUnavailable) {
    return (
      <div className="card-inset p-4 text-sm text-white/60">
        Ratings aren&apos;t available yet. Run migration 0009 in Supabase to
        turn on CV screening.
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Your rating */}
      <form
        className="card-inset flex flex-col gap-4 p-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (hasScore && dirty) onSave(draft, { next: false });
        }}
      >
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-white">Your rating</h3>
          {mine && (
            <span className="text-[11px] text-white/45">
              Saved {formatDate(mine.updated_at)}
            </span>
          )}
        </div>

        {SCORE_FIELDS.map((f) => (
          <ScorePicker
            key={f.key}
            id={`rating-${f.key}`}
            label={f.label}
            hint={f.hint}
            value={draft[f.key]}
            disabled={saving}
            onChange={(v) => setDraft((d) => ({ ...d, [f.key]: v }))}
          />
        ))}
        <p className="-mt-2 text-[11px] text-white/45">
          1 = weak · 3 = solid · 5 = outstanding
        </p>

        <div className="flex flex-col gap-1">
          <label htmlFor="rating-comment" className="text-xs text-white/70">
            Comment (optional)
          </label>
          <textarea
            id="rating-comment"
            rows={3}
            maxLength={4000}
            value={draft.comment}
            disabled={saving}
            onChange={(e) => setDraft((d) => ({ ...d, comment: e.target.value }))}
            className="field-input resize-y"
            placeholder="What stood out? Anything to ask in the interview?"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="submit"
            size="sm"
            variant="primary"
            loading={saving}
            disabled={!hasScore || !dirty}
          >
            {mine ? "Update rating" : "Save rating"}
          </Button>
          {hasNext && (
            <Button
              size="sm"
              variant="secondary"
              disabled={saving || (dirty && !hasScore)}
              onClick={() =>
                dirty ? onSave(draft, { next: true }) : onSave(null, { next: true })
              }
            >
              {dirty ? "Save & next →" : "Next →"}
            </Button>
          )}
          {mine && (
            <button
              type="button"
              disabled={saving}
              onClick={() => {
                if (window.confirm("Delete your rating for this application?")) {
                  onDelete(mine.id);
                }
              }}
              className="ml-auto rounded-sm text-xs text-white/50 hover:text-red-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              Delete
            </button>
          )}
        </div>
        {!hasScore && (
          <p className="text-[11px] text-white/45">
            Pick at least one score to save.
          </p>
        )}
      </form>

      {/* Everyone's ratings */}
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-white">
            All ratings <span className="chip ml-1">{summary.count}</span>
          </h3>
          {showOthers && summary.count > 0 && (
            <Scores soft={summary.avgSoft} hard={summary.avgHard} />
          )}
        </div>

        {summary.count === 0 ? (
          <p className="text-xs text-white/50">Nobody has rated this yet.</p>
        ) : !showOthers ? (
          <div className="card-inset flex flex-col items-start gap-2 p-4 text-xs text-white/60">
            <p>
              {others.length} other rating{others.length === 1 ? "" : "s"}{" "}
              hidden until you&apos;ve rated, so they don&apos;t influence you.
            </p>
            <button
              type="button"
              onClick={() => setRevealOthers(true)}
              className="rounded-sm text-accent underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              Show anyway
            </button>
          </div>
        ) : (
          <ul className="flex flex-col gap-2">
            {summary.all.map((r) => (
              <li key={r.id} className="card-inset flex flex-col gap-1 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-white/80">
                    {r.reviewer_name || "Unknown reviewer"}
                    {r.id === mine?.id && (
                      <span className="text-white/45"> (you)</span>
                    )}
                  </span>
                  <Scores soft={r.soft_skill_score} hard={r.hard_skill_score} />
                </div>
                {r.comment && (
                  <p className="whitespace-pre-line text-xs leading-relaxed text-white/65">
                    {r.comment}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
