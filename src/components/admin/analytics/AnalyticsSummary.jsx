// src/components/admin/analytics/AnalyticsSummary.jsx
// Visits of the last 30 days on the /admin dashboard.
import { Link } from "react-router-dom";
import { adminFetchAnalytics } from "@data";
import { useAsyncData } from "@hooks/useAsyncData";
import StatTile from "./StatTile";

export default function AnalyticsSummary() {
  const { data } = useAsyncData(() => adminFetchAnalytics(30), []);
  // An extra on the dashboard: errors are shown on /admin/analytics itself.
  if (!data) return null;

  const topPage = data.pages[0];
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
      <StatTile
        label="Page views, last 30 days"
        value={data.views}
        previous={data.previousViews}
      />
      <StatTile
        label="Visitors, last 30 days"
        value={data.visitors}
        previous={data.previousVisitors}
      />
      <div className="card-surface p-5">
        <p className="text-xs text-white/60">Most opened page</p>
        <p className="mt-1 truncate text-2xl font-semibold text-white">
          {topPage ? (topPage.path === "/" ? "Home" : topPage.path) : "-"}
        </p>
        <Link
          to="/admin/analytics"
          className="mt-1 inline-block rounded text-xs text-blue-300 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          All analytics
        </Link>
      </div>
    </div>
  );
}
