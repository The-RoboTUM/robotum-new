import { useState } from "react";
import clsx from "clsx";
import AdminLayout from "@components/admin/AdminLayout";
import AdminBanner from "@components/admin/AdminBanner";
import StatTile from "@components/admin/analytics/StatTile";
import TrafficChart from "@components/admin/analytics/TrafficChart";
import RankedList from "@components/admin/analytics/RankedList";
import { adminFetchAnalytics } from "@data";
import { useAsyncData } from "@hooks/useAsyncData";
import { ANALYTICS_PERIODS } from "@config/analytics";

const METRICS = [
  { id: "views", label: "Page views" },
  { id: "visitors", label: "Visitors" },
];

const DEVICE_LABELS = { mobile: "Mobile", desktop: "Desktop" };

function Choice({ label, options, value, onChange }) {
  return (
    <div
      role="group"
      aria-label={label}
      className="flex w-fit gap-1 rounded-xl border border-white/10 bg-white/5 p-1"
    >
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          aria-pressed={option.id === value}
          onClick={() => onChange(option.id)}
          className={clsx(
            "rounded-lg px-3 py-1.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
            option.id === value
              ? "bg-accent/90 text-white"
              : "text-white/70 hover:bg-white/10 hover:text-white",
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export default function AdminAnalytics() {
  const [periodId, setPeriodId] = useState("30");
  const [metricId, setMetricId] = useState("views");
  const period = ANALYTICS_PERIODS.find((p) => p.id === periodId);
  const metric = METRICS.find((m) => m.id === metricId);

  const { data, loading, error } = useAsyncData(
    () => adminFetchAnalytics(period.days),
    [period.days],
    { errorMessage: "Failed to load analytics. Please try again." },
  );

  const deviceTotal = (data?.devices ?? []).reduce((sum, d) => sum + d.visitors, 0);

  return (
    <AdminLayout
      title="Analytics"
      description="How many people visit the public website and which pages they open."
    >
      <div className="space-y-6">
        <Choice
          label="Period"
          options={ANALYTICS_PERIODS}
          value={periodId}
          onChange={setPeriodId}
        />

        {error && <AdminBanner message={error} />}
        {loading && !data && <p className="text-sm text-white/50">Loading…</p>}

        {data && !error && (
          <div
            aria-busy={loading}
            className={clsx("space-y-6 transition-opacity", loading && "opacity-60")}
          >
            {!data.trackingSince && (
              <div className="card-surface p-6 text-sm text-white/70">
                No visits counted yet. Counting starts once this version is live
                on robotum.info.
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <StatTile
                label="Page views"
                value={data.views}
                previous={data.previousViews}
              />
              <StatTile
                label="Visitors"
                value={data.visitors}
                previous={data.previousVisitors}
                hint="Estimate, counted per day"
              />
            </div>

            <section className="card-surface p-6 sm:p-8">
              <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-lg font-semibold text-white">
                  {metric.label} over time
                </h2>
                <Choice
                  label="Shown number"
                  options={METRICS}
                  value={metricId}
                  onChange={setMetricId}
                />
              </div>
              <TrafficChart
                daily={data.daily}
                metric={metric.id}
                label={metric.label}
              />
            </section>

            <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
              <RankedList
                title="Most opened pages"
                valueLabel="Page views"
                emptyText="No page views in this period."
                items={data.pages.map((p) => ({
                  key: p.path,
                  label: p.path === "/" ? "Home" : p.path,
                  value: p.views,
                }))}
              />
              <div className="min-w-0 space-y-6">
                <RankedList
                  title="Where visits come from"
                  valueLabel="Visits"
                  emptyText="No visits in this period."
                  items={data.sources.map((s) => ({
                    key: s.name,
                    label: s.name,
                    value: s.visits,
                  }))}
                />
                <RankedList
                  title="Devices"
                  valueLabel="Visitors"
                  emptyText="No visits in this period."
                  items={data.devices.map((d) => ({
                    key: d.device,
                    label: DEVICE_LABELS[d.device] ?? d.device,
                    value: d.visitors,
                    detail: `${Math.round((d.visitors / deviceTotal) * 100)}%`,
                  }))}
                />
              </div>
            </div>

            <div className="space-y-1 text-xs text-white/50">
              <p>
                Counted without cookies. Someone who comes back on another day
                counts as a new visitor. Signed-in accounts, admin pages and
                known bots are not counted.
              </p>
              <p>
                To measure a link you share, add for example{" "}
                <code className="text-white/70">?utm_source=instagram</code> to it.
              </p>
            </div>
          </div>
        )}
      </div>
    </AdminLayout>
  );
}
