// src/components/admin/analytics/TrafficChart.jsx
// Bars per day (per week for long periods) for one metric, with a tooltip on
// hover/tap and the same numbers as a table below.
import { useState } from "react";
import clsx from "clsx";
import { bucketDays, niceMax } from "@utils/analytics";

const WEEKLY_FROM_DAYS = 91;

const formatDay = (day, withYear = false) =>
  new Date(`${day}T00:00:00`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    ...(withYear && { year: "numeric" }),
  });

const formatRange = ({ from, to }) =>
  from === to
    ? formatDay(from, true)
    : `${formatDay(from)} – ${formatDay(to, true)}`;

export default function TrafficChart({ daily, metric, label }) {
  const [active, setActive] = useState(null);
  if (daily.length === 0) return null;

  const weekly = daily.length >= WEEKLY_FROM_DAYS;
  const buckets = bucketDays(daily, weekly ? 7 : 1);
  const max = niceMax(Math.max(...buckets.map((b) => b[metric])));
  const middle = buckets[Math.floor((buckets.length - 1) / 2)];
  const current = buckets[active] ?? null;
  // Keeps the tooltip inside the chart at both ends.
  const position = active === null ? 0 : ((active + 0.5) / buckets.length) * 100;

  return (
    <div>
      <div className="flex gap-3">
        <div
          aria-hidden="true"
          className="flex h-56 flex-col justify-between text-right text-[11px] leading-none tabular-nums text-white/50"
        >
          {[max, max / 2, 0].map((tick) => (
            <span key={tick}>{tick.toLocaleString("en-GB")}</span>
          ))}
        </div>

        <div className="min-w-0 flex-1">
          <div
            className="relative h-56"
            aria-hidden="true"
            onPointerLeave={() => setActive(null)}
          >
            {["top-0", "top-1/2", "bottom-0"].map((line) => (
              <div
                key={line}
                className={clsx("absolute inset-x-0 border-t border-white/10", line)}
              />
            ))}
            <div className="absolute inset-0 flex">
              {buckets.map((bucket, index) => (
                <div
                  key={bucket.from}
                  onPointerEnter={() => setActive(index)}
                  onPointerDown={() => setActive(index)}
                  className="flex h-full min-w-0 flex-1 items-end justify-center px-px"
                >
                  <div
                    className={clsx(
                      "w-full max-w-6 rounded-t",
                      index === active ? "bg-blue-300" : "bg-blue-500",
                    )}
                    style={{ height: `${(bucket[metric] / max) * 100}%` }}
                  />
                </div>
              ))}
            </div>
            {current && (
              <div
                className="pointer-events-none absolute top-0 z-10 whitespace-nowrap rounded-lg border border-white/15 bg-elevated-2 px-3 py-2 text-xs shadow-card"
                style={{
                  left: `${position}%`,
                  transform: `translateX(-${position}%)`,
                }}
              >
                <p className="text-sm font-semibold text-white">
                  {current[metric].toLocaleString("en-GB")} {label.toLowerCase()}
                </p>
                <p className="text-white/70">{formatRange(current)}</p>
              </div>
            )}
          </div>
          <div
            aria-hidden="true"
            className="mt-2 flex justify-between text-[11px] text-white/50"
          >
            <span>{formatDay(buckets[0].from)}</span>
            <span>{formatDay(middle.from)}</span>
            <span>{formatDay(buckets[buckets.length - 1].to)}</span>
          </div>
        </div>
      </div>

      <details className="mt-4 text-sm">
        <summary className="w-fit cursor-pointer rounded text-white/70 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
          Show as table
        </summary>
        <div className="mt-3 max-h-72 overflow-auto">
          <table className="w-full text-left tabular-nums">
            <thead className="text-xs text-white/50">
              <tr>
                <th className="py-1.5 pr-4 font-medium">{weekly ? "Week" : "Day"}</th>
                <th className="py-1.5 pr-4 text-right font-medium">Page views</th>
                <th className="py-1.5 text-right font-medium">Visitors</th>
              </tr>
            </thead>
            <tbody className="text-white/70">
              {[...buckets].reverse().map((bucket) => (
                <tr key={bucket.from} className="border-t border-white/10">
                  <td className="py-1.5 pr-4">{formatRange(bucket)}</td>
                  <td className="py-1.5 pr-4 text-right">{bucket.views}</td>
                  <td className="py-1.5 text-right">{bucket.visitors}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
