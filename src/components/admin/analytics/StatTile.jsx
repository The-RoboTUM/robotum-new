// src/components/admin/analytics/StatTile.jsx
import { percentChange } from "@utils/analytics";

/** One headline number; `previous` (or null) adds the change to the period before. */
export default function StatTile({ label, value, previous = null, hint }) {
  const change = percentChange(value, previous);
  return (
    <div className="card-surface p-5">
      <p className="text-xs text-white/60">{label}</p>
      <p className="mt-1 text-2xl font-semibold text-white">
        {value.toLocaleString("en-GB")}
      </p>
      {change !== null && (
        <p className="mt-1 text-xs text-white/70">
          {change > 0 ? "▲ +" : change < 0 ? "▼ " : ""}
          {change}% vs. previous period
        </p>
      )}
      {hint && <p className="mt-1 text-xs text-white/50">{hint}</p>}
    </div>
  );
}
