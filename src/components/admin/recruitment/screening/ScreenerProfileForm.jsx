// How many applications I can review and whether I take new ones. The skill
// areas are not chosen here: they come from the fields in the member profile
// (/admin/profile), which also updates them (SkillsCard).
import { useState } from "react";
import Button from "@components/ui/Button";
import { DEFAULT_SCREENER_CAPACITY } from "@config/screening";
import ProfileAreas from "./ProfileAreas";

export default function ScreenerProfileForm({
  profile,
  areas,
  onSave,
  saving,
  onCancel,
}) {
  const [capacity, setCapacity] = useState(
    profile?.capacity ?? DEFAULT_SCREENER_CAPACITY,
  );
  const [active, setActive] = useState(profile?.active ?? true);

  // New screeners need an area; existing ones may always change the rest.
  const valid =
    (Boolean(profile) || areas.length > 0) &&
    capacity !== "" &&
    Number(capacity) >= 0;

  return (
    <form
      className="card-surface flex max-w-2xl flex-col gap-5 p-6 sm:p-8"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) onSave({ skillAreas: areas, capacity: Number(capacity), active });
      }}
    >
      <div>
        <h2 className="text-lg font-semibold text-white">
          {profile ? "My availability" : "Become a screener"}
        </h2>
        <p className="mt-1 text-sm text-white/60">
          You get hard-skill reviews for applicants whose main or second skill
          area matches the fields in your profile.
        </p>
      </div>

      <p className="text-sm text-white/60">
        <ProfileAreas areas={areas} />
      </p>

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
          {profile ? "Save" : "Start screening"}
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
