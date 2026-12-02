// "My reviews table": every application assigned to me, click one to open it
// on the review board.
import { HARD_SKILL_RUBRIC } from "@config/screening";
import { applicantCode } from "./screeningUi";

const total = (scores) =>
  HARD_SKILL_RUBRIC.reduce((sum, c) => sum + (Number(scores?.[c.key]) || 0), 0);

export default function MyReviewsTable({ queue, onOpen }) {
  if (queue.length === 0) {
    return (
      <div className="card-inset p-6 text-sm text-white/60">
        No applications assigned to you yet. Once someone distributes the CVs,
        yours show up here.
      </div>
    );
  }

  return (
    <div className="overflow-x-auto rounded-xl border border-white/10">
      <table className="w-full min-w-[36rem] text-left text-sm">
        <thead className="bg-white/5 text-xs text-white/60">
          <tr>
            <th scope="col" className="px-4 py-2.5 font-medium">Applicant</th>
            <th scope="col" className="px-4 py-2.5 font-medium">Skill area</th>
            <th scope="col" className="px-4 py-2.5 font-medium">Status</th>
            <th scope="col" className="px-4 py-2.5 font-medium">
              Score (max {HARD_SKILL_RUBRIC.length * 3})
            </th>
            <th scope="col" className="px-4 py-2.5 font-medium">Hidden gem</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-white/10">
          {queue.map((item, index) => {
            const done = Boolean(item.review?.submitted_at);
            return (
              <tr key={item.id} className="hover:bg-white/5">
                <td className="px-4 py-2.5">
                  <button
                    type="button"
                    onClick={() => onOpen(index)}
                    className="rounded-sm font-medium text-white underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    {applicantCode(item.application.id)}
                  </button>
                </td>
                <td className="px-4 py-2.5 text-white/70">
                  {item.matched_areas?.join(", ") || item.application.main_skill_area}
                </td>
                <td className="px-4 py-2.5">
                  <span className={done ? "text-emerald-300" : "text-white/50"}>
                    {done ? "Reviewed" : "Open"}
                  </span>
                </td>
                <td className="px-4 py-2.5 tabular-nums text-white/70">
                  {done ? total(item.review.scores) : "–"}
                </td>
                <td className="px-4 py-2.5 text-white/70">
                  {item.review?.hidden_gem ? "Yes" : ""}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
