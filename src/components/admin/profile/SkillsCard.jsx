// Fields, skills and jobs of interest as tags. Pick from the suggestions
// (src/config/memberSkills.js) or add your own. For screeners, the fields are
// also saved as their CV screening areas; this is the only place to change them.
import { useState } from "react";
import Button from "@components/ui/Button";
import { MemberTag } from "@components/admin/members/memberUi";
import { ChipMultiSelect } from "@components/admin/recruitment/screening/screeningUi";
import { SKILL_GROUPS } from "@config/memberSkills";
import { TECH_SKILL_AREAS } from "@config/screening";
import { saveMySkills, updateMyScreenerAreas } from "@data";
import { logger } from "@utils/logger";
import { Card, Field, Muted } from "./profileUi";

const EMPTY = { skillAreas: [], skills: [], roles: [] };
const sameTag = (a, b) => a.toLowerCase() === b.toLowerCase();

/** Add what was typed; "python" picks the suggestion "Python". */
function withTyped(tags, typed, suggestions) {
  const text = typed.trim();
  if (!text || tags.some((t) => sameTag(t, text))) return tags;
  return [...tags, suggestions.find((s) => sameTag(s, text)) ?? text];
}

// `screenerAreas` = areas in CV screening, null for people who don't screen.
export default function SkillsCard({ skills, screenerAreas, onSaved, onError }) {
  const saved = skills ?? EMPTY;
  const [form, setForm] = useState(null); // null = not editing
  const [typed, setTyped] = useState({});
  const [saving, setSaving] = useState(false);

  const addTyped = ({ key, suggestions }) => {
    setForm((prev) => ({
      ...prev,
      [key]: withTyped(prev[key], typed[key] ?? "", suggestions),
    }));
    setTyped((prev) => ({ ...prev, [key]: "" }));
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      // Include text that was typed but not added yet.
      const next = Object.fromEntries(
        SKILL_GROUPS.map(({ key, suggestions }) => [
          key,
          withTyped(form[key], typed[key] ?? "", suggestions),
        ]),
      );
      await saveMySkills(next);
      if (screenerAreas) {
        await updateMyScreenerAreas(
          TECH_SKILL_AREAS.filter((area) => next.skillAreas.includes(area)),
        );
      }
      setForm(null);
      onSaved("Skills and interests saved.");
    } catch (err) {
      logger.error("Error saving skills:", err);
      onError(err.message || "Could not save your skills.");
    } finally {
      setSaving(false);
    }
  };

  const isEmpty = SKILL_GROUPS.every(({ key }) => saved[key].length === 0);

  return (
    <Card
      id="profile-skills"
      title="Skills and interests"
      action={
        !form && (
          <Button
            size="xs"
            variant="secondary"
            onClick={() => {
              setTyped({});
              // First time here: start with the areas from CV screening.
              setForm(isEmpty ? { ...saved, skillAreas: screenerAreas ?? [] } : saved);
            }}
          >
            {isEmpty ? "Add" : "Edit"}
          </Button>
        )
      }
    >
      {form ? (
        <form className="space-y-6" onSubmit={handleSubmit}>
          {SKILL_GROUPS.map((group) => {
            const { key, label, hint, suggestions, custom } = group;
            const own = form[key].filter((t) => !suggestions.includes(t));
            return (
              <div key={key} className="space-y-2">
                <p className="text-sm font-medium text-white">{label}</p>
                {hint && <p className="text-xs text-white/50">{hint}</p>}
                <ChipMultiSelect
                  label={label}
                  options={[...suggestions, ...own]}
                  value={form[key]}
                  onChange={(value) => setForm((prev) => ({ ...prev, [key]: value }))}
                  disabled={saving}
                />
                {custom && (
                  <Field htmlFor={`skills-${key}`} label={custom}>
                    <div className="flex items-center gap-2">
                      <input
                        id={`skills-${key}`}
                        type="text"
                        maxLength={50}
                        value={typed[key] ?? ""}
                        disabled={saving}
                        onChange={(e) =>
                          setTyped((prev) => ({ ...prev, [key]: e.target.value }))
                        }
                        onKeyDown={(e) => {
                          if (e.key !== "Enter") return;
                          e.preventDefault();
                          addTyped(group);
                        }}
                        className="field-input min-w-0"
                      />
                      <Button
                        size="xs"
                        variant="secondary"
                        className="shrink-0"
                        disabled={saving || !typed[key]?.trim()}
                        onClick={() => addTyped(group)}
                      >
                        Add
                      </Button>
                    </div>
                  </Field>
                )}
              </div>
            );
          })}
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
              Save
            </Button>
          </div>
        </form>
      ) : isEmpty ? (
        <Muted>Add what you’re good at and which jobs interest you.</Muted>
      ) : (
        <dl className="space-y-4">
          {SKILL_GROUPS.filter(({ key }) => saved[key].length > 0).map(
            ({ key, label }) => (
              <div key={key}>
                <dt className="mb-1.5 text-xs text-white/50">{label}</dt>
                <dd className="flex flex-wrap gap-1.5">
                  {saved[key].map((tag) => (
                    <MemberTag key={tag}>{tag}</MemberTag>
                  ))}
                </dd>
              </div>
            ),
          )}
        </dl>
      )}
      <p className="mt-4 text-xs text-white/50">
        Only you, the Board and admins can see this. It isn’t shared with
        companies.
      </p>
    </Card>
  );
}
