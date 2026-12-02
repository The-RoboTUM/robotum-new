// "My screener profile": which tech skill areas I review and how many.
import { useState } from "react";
import Button from "@components/ui/Button";
import { DEFAULT_SCREENER_CAPACITY, TECH_SKILL_AREAS } from "@config/screening";
import { ChipMultiSelect } from "./screeningUi";

export default function ScreenerProfileForm({ profile, onSave, saving, onCancel }) {
  const [skillAreas, setSkillAreas] = useState(profile?.skill_areas ?? []);
  const [capacity, setCapacity] = useState(
    profile?.capacity ?? DEFAULT_SCREENER_CAPACITY,
  );
  const [active, setActive] = useState(profile?.active ?? true);

  const valid = skillAreas.length > 0 && Number(capacity) >= 0;

  return (
    <form
      className="card-surface flex max-w-2xl flex-col gap-5 p-6 sm:p-8"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) onSave({ skillAreas, capacity: Number(capacity), active });
      }}
    >
      <div>
        <h2 className="text-lg font-semibold text-white">
          {profile ? "My screener profile" : "Become a screener"}
        </h2>
        <p className="mt-1 text-sm text-white/60">
          You get hard-skill reviews for applicants whose main or second skill
          area matches yours.
        </p>
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-sm font-medium text-white">My skill areas</span>
        <ChipMultiSelect
          label="My skill areas"
          options={TECH_SKILL_AREAS}
          value={skillAreas}
          onChange={setSkillAreas}
          disabled={saving}
        />
        {skillAreas.length === 0 && (
          <p className="text-xs text-white/50">Pick at least one.</p>
        )}
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor="screener-capacity" className="text-sm font-medium text-white">
          How many applications can you review?
        </label>
        <input
          id="screener-capacity"
          type="number"
          min={0}
          max={500}
          value={capacity}
          disabled={saving}
          onChange={(e) => setCapacity(e.target.value)}
          className="field-input w-32"
        />
      </div>

      <label className="flex items-center gap-2 text-sm text-white/80">
        <input
          type="checkbox"
          checked={active}
          disabled={saving}
          onChange={(e) => setActive(e.target.checked)}
          className="h-4 w-4 accent-blue-500"
        />
        Available for new reviews
      </label>

      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" loading={saving} disabled={!valid}>
          Save profile
        </Button>
        {onCancel && (
          <Button size="sm" variant="secondary" onClick={onCancel} disabled={saving}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}
