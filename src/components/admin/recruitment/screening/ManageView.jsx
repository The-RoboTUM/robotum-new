// Manage mode: distribute hard-skill reviews for a round and see who has how
// many, plus the applications nobody could be matched with.
import { useMemo, useState } from "react";
import AdminBanner from "@components/admin/AdminBanner";
import Button from "@components/ui/Button";
import { applications as applicationsConfig } from "@config/applications";
import { useAsyncData } from "@hooks/useAsyncData";
import {
  adminAutoAssignHardSkill,
  adminFetchApplicationRounds,
  adminFetchScreeningOverview,
  isScreeningSetupMissing,
} from "@data";
import { logger } from "@utils/logger";
import { SetupMissing } from "./screeningUi";

const SKIPPED_STATUSES = ["rejected", "withdrawn"];

async function loadOverview(round) {
  if (!round) return null;
  try {
    return { ...(await adminFetchScreeningOverview(round)), setupMissing: false };
  } catch (err) {
    if (isScreeningSetupMissing(err)) return { setupMissing: true };
    throw err;
  }
}

function Stat({ label, value }) {
  return (
    <div className="card-inset p-4">
      <p className="text-[11px] uppercase tracking-[0.12em] text-white/50">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums text-white">{value}</p>
    </div>
  );
}

export default function ManageView() {
  const { data: rounds } = useAsyncData(adminFetchApplicationRounds, [], {
    errorMessage: "Couldn't load the application rounds.",
    initialData: [],
  });
  const [pickedRound, setPickedRound] = useState("");
  const roundOptions = rounds?.length ? rounds : [applicationsConfig.semester];
  const round = roundOptions.includes(pickedRound) ? pickedRound : roundOptions[0];

  const { data, loading, error, reload } = useAsyncData(
    () => loadOverview(round),
    [round],
    { errorMessage: "Couldn't load the screening overview." },
  );
  const [assigning, setAssigning] = useState(false);
  const [message, setMessage] = useState({ text: "", tone: "error" });

  const summary = useMemo(() => {
    if (!data || data.setupMissing) return null;
    const assignedIds = new Set(data.assignments.map((a) => a.application_id));
    const inPlay = data.applications.filter((a) => !SKIPPED_STATUSES.includes(a.status));
    const byReviewer = new Map();
    for (const a of data.assignments) {
      const entry = byReviewer.get(a.reviewer_id) ?? { load: 0, done: 0 };
      entry.load += 1;
      if (a.review?.submitted_at) entry.done += 1;
      byReviewer.set(a.reviewer_id, entry);
    }
    return {
      inPlay: inPlay.length,
      assigned: data.assignments.length,
      done: data.assignments.filter((a) => a.review?.submitted_at).length,
      unassigned: inPlay.filter((a) => !assignedIds.has(a.id)),
      screeners: [...data.screeners]
        .map((s) => ({ ...s, ...(byReviewer.get(s.user_id) ?? { load: 0, done: 0 }) }))
        .sort((a, b) => (a.display_name ?? "").localeCompare(b.display_name ?? "")),
    };
  }, [data]);

  const distribute = async () => {
    if (!window.confirm(`Hand out hard-skill reviews for ${round}? Existing assignments stay as they are.`)) {
      return;
    }
    setAssigning(true);
    setMessage({ text: "", tone: "error" });
    try {
      const { assigned, unmatched } = await adminAutoAssignHardSkill(round);
      setMessage({
        text: `Assigned ${assigned} application${assigned === 1 ? "" : "s"}. ${unmatched} couldn't be matched.`,
        tone: "success",
      });
      reload();
    } catch (err) {
      logger.error(err);
      setMessage({ text: "Couldn't distribute the CVs. Please try again.", tone: "error" });
    } finally {
      setAssigning(false);
    }
  };

  if (data?.setupMissing) return <SetupMissing />;

  return (
    <div className="flex flex-col gap-5">
      <AdminBanner message={error || message.text} tone={error ? "error" : message.tone} />

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <label htmlFor="screening-round" className="text-xs text-white/60">
            Round
          </label>
          <select
            id="screening-round"
            value={round}
            onChange={(e) => setPickedRound(e.target.value)}
            className="field-input"
          >
            {roundOptions.map((r) => (
              <option key={r} value={r} className="bg-primary">
                {r}
              </option>
            ))}
          </select>
        </div>
        <Button onClick={distribute} loading={assigning} disabled={loading || !summary}>
          Distribute CVs
        </Button>
      </div>

      {loading || !summary ? (
        <p className="text-sm text-white/60">Loading…</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Applications" value={summary.inPlay} />
            <Stat label="Assigned" value={summary.assigned} />
            <Stat label="Reviewed" value={summary.done} />
            <Stat label="Not assigned" value={summary.unassigned.length} />
          </div>

          <section className="flex flex-col gap-3">
            <h2 className="text-lg font-semibold text-white">
              Screeners <span className="text-white/50">({summary.screeners.length})</span>
            </h2>
            {summary.screeners.length === 0 ? (
              <div className="card-inset p-5 text-sm text-white/60">
                No screeners yet. Switch to Screener mode and fill in your profile.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-white/10">
                <table className="w-full min-w-[36rem] text-left text-sm">
                  <thead className="bg-white/5 text-xs text-white/60">
                    <tr>
                      <th scope="col" className="px-4 py-2.5 font-medium">Screener</th>
                      <th scope="col" className="px-4 py-2.5 font-medium">Skill areas</th>
                      <th scope="col" className="px-4 py-2.5 font-medium">Assigned / capacity</th>
                      <th scope="col" className="px-4 py-2.5 font-medium">Reviewed</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/10">
                    {summary.screeners.map((s) => (
                      <tr key={s.user_id}>
                        <td className="px-4 py-2.5 text-white">
                          {s.display_name || "Unnamed"}
                          {!s.active && <span className="ml-2 text-xs text-white/45">(paused)</span>}
                        </td>
                        <td className="px-4 py-2.5 text-white/70">{s.skill_areas.join(", ")}</td>
                        <td className="px-4 py-2.5 tabular-nums text-white/70">
                          {s.load} / {s.capacity}
                        </td>
                        <td className="px-4 py-2.5 tabular-nums text-white/70">{s.done}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="text-xs text-white/50">
              Assigned counts this round only. Applications go to the matching
              screener with the lowest assigned / capacity.
            </p>
          </section>

          <section className="flex flex-col gap-3">
            <h2 className="text-lg font-semibold text-white">
              Not assigned <span className="text-white/50">({summary.unassigned.length})</span>
            </h2>
            <p className="text-sm text-white/60">
              Not handed out yet, or no screener matches their skill areas (or
              everyone matching is full). Ops handles these.
            </p>
            {summary.unassigned.length > 0 && (
              <ul className="divide-y divide-white/10 rounded-xl border border-white/10">
                {summary.unassigned.map((a) => (
                  <li key={a.id} className="flex flex-wrap justify-between gap-2 px-4 py-2.5 text-sm">
                    <span className="text-white">
                      {a.first_name} {a.last_name}
                    </span>
                    <span className="text-white/60">
                      {[a.main_skill_area, a.answers?.secondSkillArea].filter(Boolean).join(" · ") || "No skill area"}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}
