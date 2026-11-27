// Per-application rating summary for /admin/applications (table, detail, CSV).

const average = (values) => {
  const nums = values.filter((v) => typeof v === "number");
  if (!nums.length) return null;
  return nums.reduce((sum, v) => sum + v, 0) / nums.length;
};

/** 3.666 → "3.7", null → "" */
export const formatScore = (value) =>
  typeof value === "number" ? value.toFixed(1).replace(/\.0$/, "") : "";

/**
 * @param {Array<object>} ratings  rows from adminFetchApplicationRatings
 * @param {string} myUserId
 * @returns {Record<string, { count: number, avgSoft: number|null,
 *   avgHard: number|null, avgOverall: number|null, mine: object|null,
 *   all: Array<object> }>}  keyed by application id
 */
export function summariseRatings(ratings, myUserId) {
  const byApp = {};
  for (const r of ratings ?? []) {
    (byApp[r.application_id] ??= []).push(r);
  }
  return Object.fromEntries(
    Object.entries(byApp).map(([appId, all]) => {
      const avgSoft = average(all.map((r) => r.soft_skill_score));
      const avgHard = average(all.map((r) => r.hard_skill_score));
      return [
        appId,
        {
          count: all.length,
          avgSoft,
          avgHard,
          avgOverall: average([avgSoft, avgHard]),
          mine: all.find((r) => r.reviewer_id === myUserId) ?? null,
          all,
        },
      ];
    }),
  );
}

export const EMPTY_RATING_SUMMARY = Object.freeze({
  count: 0,
  avgSoft: null,
  avgHard: null,
  avgOverall: null,
  mine: null,
  all: [],
});
