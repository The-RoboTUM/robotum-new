// src/config/analytics.js
// Page views are only counted on these hosts, so local dev and Vercel preview
// deployments don't end up in the numbers. Add a host here if the site moves.
export const TRACKED_HOSTS = ["robotum.info", "www.robotum.info"];

/** Periods offered on /admin/analytics (364 = 52 full weeks; the RPC allows up to 366). */
export const ANALYTICS_PERIODS = [
  { id: "7", label: "7 days", days: 7 },
  { id: "30", label: "30 days", days: 30 },
  { id: "90", label: "90 days", days: 90 },
  { id: "365", label: "12 months", days: 364 },
];
