// One applicant on the hard-skill review board: facts on the left, the skill
// stories in the middle, the rating on the right. "Save and next" moves on.
import { useState } from "react";
import clsx from "clsx";
import Button from "@components/ui/Button";
import LinkifiedText from "@components/ui/LinkifiedText";
import {
  PROJECT_TYPES,
  SKILL_FOLLOW_UP,
} from "@config/applicationForm";
import {
  BLIND_SCREENING,
  HARD_SKILL_RUBRIC,
  TECH_SKILL_AREAS,
} from "@config/screening";
import { adminGetApplicationCvUrl } from "@data";
import { logger } from "@utils/logger";
import {
  allScored,
  applicantCode,
  ChipMultiSelect,
  ProgressBar,
  skillLevelTags,
} from "./screeningUi";

const fromReview = (review) => ({
  scores: review?.scores ?? {},
  skillTags: review?.skill_tags ?? [],
  projectFits: review?.project_fits ?? [],
  hiddenGem: review?.hidden_gem ?? false,
  comment: review?.comment ?? "",
});

function FactCard({ title, children }) {
  return (
    <div className="card-inset p-4">
      <p className="text-[11px] uppercase tracking-[0.12em] text-white/50">{title}</p>
      <div className="mt-1.5 text-sm text-white">{children}</div>
    </div>
  );
}

function SkillStory({ heading, story }) {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm font-medium text-accent">{heading}</p>
      <p className="text-sm font-medium text-white">{SKILL_FOLLOW_UP}</p>
      <p className="whitespace-pre-line text-sm text-white/70">
        {story?.trim() || "Not answered."}
      </p>
    </div>
  );
}

function CriterionPicker({ criterion, value, onChange, disabled }) {
  const id = `criterion-${criterion.key}`;
  return (
    <div className="flex flex-col gap-1.5">
      <span id={id} className="text-sm font-medium text-white">
        {criterion.label}
      </span>
      <div role="radiogroup" aria-labelledby={id} className="flex gap-1.5">
        {[1, 2, 3].map((n) => {
          const active = value === n;
          return (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={active}
              disabled={disabled}
              onClick={() => onChange(active ? null : n)}
              className={clsx(
                "h-10 w-14 rounded-lg border text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-60",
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
      <p className="text-[11px] text-white/50">
        {criterion.levels.map((text, i) => `${i + 1} ${text}`).join(" · ")}
      </p>
    </div>
  );
}

export default function ReviewBoard({
  item,
  doneCount,
  total,
  projectNames,
  saving,
  hasPrevious,
  onPrevious,
  onSave,
  onShowTable,
  onError,
}) {
  const app = item.application;
  const answers = app.answers ?? {};
  const [draft, setDraft] = useState(() => fromReview(item.review));
  const [openingCv, setOpeningCv] = useState(false);

  const set = (patch) => setDraft((d) => ({ ...d, ...patch }));
  const scoredCount = HARD_SKILL_RUBRIC.filter((c) =>
    [1, 2, 3].includes(draft.scores[c.key]),
  ).length;
  const complete = allScored(HARD_SKILL_RUBRIC, draft.scores);
  const submitted = Boolean(item.review?.submitted_at);

  const projectType = PROJECT_TYPES.find((p) => p.value === answers.projectType);
  const roles = Array.isArray(answers.roles) ? answers.roles : [];
  const tags = skillLevelTags(answers);
  const areaLabel = item.matched_areas?.length
    ? item.matched_areas.join(", ")
    : app.main_skill_area;

  const openCv = async () => {
    const tab = window.open("", "_blank");
    setOpeningCv(true);
    try {
      const url = await adminGetApplicationCvUrl(app.cv_path);
      if (tab) tab.location.href = url;
      else window.location.href = url;
    } catch (err) {
      logger.error(err);
      tab?.close();
      onError("Couldn't open the CV. Please try again.");
    } finally {
      setOpeningCv(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Header */}
      <div className="card-surface flex flex-col gap-4 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <span className="chip">Hard skills · {areaLabel}</span>
            <h2 className="text-xl font-semibold text-white">
              {BLIND_SCREENING
                ? `Applicant ${applicantCode(app.id)}`
                : `${app.first_name} ${app.last_name}`}
            </h2>
            {BLIND_SCREENING && (
              <span className="text-sm text-white/50">Name hidden (blind screening)</span>
            )}
            {submitted && (
              <span className="rounded-full border border-emerald-400/40 bg-emerald-500/10 px-2 py-0.5 text-[11px] text-emerald-200">
                Reviewed
              </span>
            )}
          </div>
          <ProgressBar done={doneCount} total={total} label="My review progress" />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="secondary"
            onClick={openCv}
            loading={openingCv}
            disabled={!app.cv_path}
          >
            {app.cv_path ? "Open CV" : "No CV uploaded"}
          </Button>
          <Button size="sm" variant="secondary" onClick={onShowTable}>
            My reviews table
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,15rem)_minmax(0,1fr)_minmax(0,22rem)]">
        {/* Facts */}
        <div className="flex flex-col gap-3">
          <FactCard title="Degree and semester">
            {[app.degree, app.field_of_study].filter(Boolean).join(" · ") || "–"}
            {app.semester_of_study ? `, semester ${app.semester_of_study}` : ""}
          </FactCard>
          <FactCard title="Applicant's skill tags">
            {tags.length ? (
              <div className="flex flex-wrap gap-1.5">
                {tags.map((t) => (
                  <span key={t} className="chip">
                    {t}
                  </span>
                ))}
              </div>
            ) : (
              "–"
            )}
          </FactCard>
          <FactCard title="Roles of interest">{roles.join(", ") || "–"}</FactCard>
          <FactCard title="Project type">{projectType?.label ?? "–"}</FactCard>
          <FactCard title="Links">
            {answers.links?.trim() ? (
              <LinkifiedText text={answers.links} className="whitespace-pre-line break-words" />
            ) : (
              "–"
            )}
          </FactCard>
        </div>

        {/* Skill stories */}
        <div className="card-surface flex flex-col gap-6 self-start p-6 sm:p-8">
          <SkillStory
            heading={`Main skill area · ${answers.mainSkillArea || app.main_skill_area || "–"}`}
            story={answers.mainSkillStory}
          />
          <div className="border-t border-white/10" />
          <SkillStory
            heading={`Second skill area · ${answers.secondSkillArea || "none"} (optional)`}
            story={answers.secondSkillArea ? answers.secondSkillStory : ""}
          />
        </div>

        {/* Rating */}
        <form
          className="card-surface flex flex-col gap-5 self-start p-6"
          onSubmit={(e) => {
            e.preventDefault();
            if (complete) onSave(draft, { next: true });
          }}
        >
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="text-lg font-semibold text-white">Your rating</h3>
            <span className="text-xs text-white/50">
              {scoredCount} of {HARD_SKILL_RUBRIC.length} rated
            </span>
          </div>

          {HARD_SKILL_RUBRIC.map((c) => (
            <CriterionPicker
              key={c.key}
              criterion={c}
              value={draft.scores[c.key] ?? null}
              disabled={saving}
              onChange={(v) => {
                const scores = { ...draft.scores };
                if (v == null) delete scores[c.key];
                else scores[c.key] = v;
                set({ scores });
              }}
            />
          ))}

          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium text-white">Your skill tags</span>
            <ChipMultiSelect
              label="Your skill tags for this applicant"
              options={TECH_SKILL_AREAS}
              value={draft.skillTags}
              onChange={(skillTags) => set({ skillTags })}
              disabled={saving}
            />
          </div>

          {projectNames.length > 0 && (
            <div className="flex flex-col gap-2">
              <span className="text-sm font-medium text-white">Could fit project</span>
              <ChipMultiSelect
                label="Projects this applicant could fit"
                options={projectNames}
                value={draft.projectFits}
                onChange={(projectFits) => set({ projectFits })}
                disabled={saving}
              />
            </div>
          )}

          <label className="flex items-start gap-2 text-sm text-white/80">
            <input
              type="checkbox"
              checked={draft.hiddenGem}
              disabled={saving}
              onChange={(e) => set({ hiddenGem: e.target.checked })}
              className="mt-0.5 h-4 w-4 accent-blue-500"
            />
            Hidden gem: modest scores, but promising
          </label>

          <div className="flex flex-col gap-1">
            <label htmlFor="hard-skill-comment" className="text-sm font-medium text-white">
              Comment on hard skills
            </label>
            <textarea
              id="hard-skill-comment"
              rows={4}
              maxLength={4000}
              value={draft.comment}
              disabled={saving}
              onChange={(e) => set({ comment: e.target.value })}
              className="field-input resize-y"
              placeholder="Observable facts only, no character judgments"
            />
          </div>

          <div className="flex gap-2">
            <Button
              size="md"
              variant="secondary"
              onClick={onPrevious}
              disabled={!hasPrevious || saving}
            >
              Previous
            </Button>
            <Button
              type="submit"
              size="md"
              className="flex-1 justify-center"
              loading={saving}
              disabled={!complete}
            >
              Save and next
            </Button>
          </div>
          {!complete && (
            <p className="-mt-3 text-[11px] text-white/50">
              Score all {HARD_SKILL_RUBRIC.length} criteria to save.
            </p>
          )}
          <p className="text-[11px] text-white/45">
            Soft-skill answers, scores and comments stay hidden until both
            reviews are done.
          </p>
        </form>
      </div>
    </div>
  );
}
