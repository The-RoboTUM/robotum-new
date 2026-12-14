// Pure builder behind the About page "Our History" timeline (kept here so
// it's testable). Content config: src/config/history.js.
import { formatEventDateRange } from "@utils/date-range";
import { isCurrentProject } from "@utils/projectFilters";

const MONTH_FMT = { month: "short", year: "numeric" };

/** "2024-10" / "2024-10-05" / ISO timestamp -> Date (null if invalid). */
export function parseHistoryDate(value) {
  if (!value) return null;
  const text = String(value);
  const date = /^\d{4}-\d{2}$/.test(text)
    ? new Date(`${text}-01T00:00:00`)
    : new Date(text);
  return Number.isNaN(date.getTime()) ? null : date;
}

function monthLabel(date) {
  return date.toLocaleDateString("en-US", MONTH_FMT);
}

function milestoneItems(milestones) {
  return milestones
    .map((m) => {
      const date = parseHistoryDate(m.date);
      if (!date) return null;
      return {
        ...m,
        kind: "milestone",
        key: `milestone-${m.id}`,
        date,
        dateLabel: m.dateLabel ?? monthLabel(date),
        to:
          m.to ??
          (m.eventSlug && !m.href ? `/events/${m.eventSlug}` : undefined),
      };
    })
    .filter(Boolean);
}

function projectItems(projects, projectDates) {
  return (projects ?? [])
    .map((p) => {
      // Only past projects (any status but active); active/status-less
      // ones are still on /projects.
      if (isCurrentProject(p)) return null;
      // Config override first, else the start date (created_at).
      const date = parseHistoryDate(projectDates[p.slug] ?? p.created_at);
      if (!date) return null;
      return {
        kind: "project",
        key: `project-${p.slug ?? p.id}`,
        date,
        dateLabel: monthLabel(date),
        title: p.name,
        summary: p.summary,
        image: p.cover_url,
        to: p.slug ? `/projects/${p.slug}` : undefined,
        completed: true,
      };
    })
    .filter(Boolean);
}

function eventItems(events, claimedSlugs, now) {
  return (events ?? [])
    .map((e) => {
      if (!e.is_featured || claimedSlugs.has(e.slug)) return null;
      const start = parseHistoryDate(e.start_at);
      const end = parseHistoryDate(e.end_at) ?? start;
      if (!start || !end || end >= now) return null; // upcoming/ongoing
      return {
        kind: "event",
        key: `event-${e.slug ?? e.id}`,
        date: start,
        dateLabel: formatEventDateRange(e.start_at, e.end_at),
        title: e.title,
        summary: e.summary,
        image: e.cover_url,
        to: e.slug ? `/events/${e.slug}` : undefined,
      };
    })
    .filter(Boolean);
}

/**
 * Merge config milestones with DB projects/events into chapters.
 * - non-active projects (paused, completed, ...): dated at their start
 *   (created_at, or `projectDates[slug]` if set), marked `completed`;
 *   active/status-less ones are skipped.
 * - events: featured and already ended; skipped if a milestone claims the slug.
 * - each item goes to the last chapter starting on/before its date (earlier
 *   items go to the first chapter). Oldest first; empty chapters are dropped.
 */
export function buildHistoryTimeline({
  chapters,
  milestones = [],
  projects = [],
  events = [],
  projectDates = {},
  now = new Date(),
}) {
  const claimedSlugs = new Set(
    milestones.map((m) => m.eventSlug).filter(Boolean),
  );
  const items = [
    ...milestoneItems(milestones),
    ...projectItems(projects, projectDates),
    ...eventItems(events, claimedSlugs, now),
  ].sort((a, b) => a.date - b.date);

  const starts = chapters.map((c) => parseHistoryDate(c.from));
  const buckets = chapters.map((c) => ({ ...c, items: [] }));
  if (buckets.length === 0) return [];

  for (const item of items) {
    let index = 0;
    starts.forEach((start, i) => {
      if (start && start <= item.date) index = i;
    });
    buckets[index].items.push(item);
  }

  return buckets.filter((c) => c.items.length > 0);
}
