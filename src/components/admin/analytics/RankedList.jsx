// src/components/admin/analytics/RankedList.jsx
// Ranked rows with a bar behind each value, e.g. the most opened pages.
import { useState } from "react";
import Button from "@components/ui/Button";

const COLLAPSED_COUNT = 10;

/** @param {{ items: { key: string, label: string, value: number, detail?: string }[] }} props */
export default function RankedList({ title, valueLabel, items, emptyText }) {
  const [showAll, setShowAll] = useState(false);
  const max = Math.max(1, ...items.map((item) => item.value));
  const visible = showAll ? items : items.slice(0, COLLAPSED_COUNT);

  return (
    <section className="card-surface min-w-0 p-6 sm:p-8">
      <div className="mb-4 flex items-baseline justify-between gap-4">
        <h2 className="text-lg font-semibold text-white">{title}</h2>
        <span className="text-xs text-white/50">{valueLabel}</span>
      </div>
      {items.length === 0 ? (
        <p className="text-sm text-white/50">{emptyText}</p>
      ) : (
        <ol className="space-y-3">
          {visible.map((item) => (
            <li key={item.key}>
              <div className="flex items-baseline justify-between gap-4 text-sm">
                <span className="min-w-0 truncate text-white" title={item.label}>
                  {item.label}
                </span>
                <span className="shrink-0 tabular-nums text-white">
                  {item.value.toLocaleString("en-GB")}
                  {item.detail && (
                    <span className="ml-2 text-xs text-white/50">{item.detail}</span>
                  )}
                </span>
              </div>
              <div className="mt-1.5 h-1.5 rounded-full bg-white/5">
                <div
                  className="h-full rounded-full bg-blue-500"
                  style={{ width: `${(item.value / max) * 100}%` }}
                />
              </div>
            </li>
          ))}
        </ol>
      )}
      {items.length > COLLAPSED_COUNT && (
        <Button
          variant="secondary"
          size="sm"
          className="mt-5"
          onClick={() => setShowAll((open) => !open)}
        >
          {showAll ? "Show less" : `Show all ${items.length}`}
        </Button>
      )}
    </section>
  );
}
