// Pure builder behind the About page "Our History" timeline (kept here so
// it's testable). Content config: src/config/history.js.
import { formatEventDateRange } from "@utils/date-range";
import {
  PROJECT_STATUS_COMPLETED,
  PROJECT_STATUS_PAUSED,
} from "@utils/projectFilters";

/** Projects run about one semester: completed ones are dated this much later. */
export const COMPLETED_PROJECT_OFFSET_MONTHS = 6;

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

function addMonths(date, months) {
  const next = new Date(date);
  next.setMonth(next.getMonth() + months);
  return next;
}

function monthLabel(date) {
  return date.toLocaleDateString("en-US", MONTH_FMT);
}

function milestoneItems(milestones, robocast) {
  return milestones
    .map((m) => {
      let date = parseHistoryDate(m.date);
      let { dateLabel, summary } = m;
      if (m.robocast && robocast?.firstPublishedAt) {
        const first = parseHistoryDate(robocast.firstPublishedAt);
        if (first) {
          date = first;
          dateLabel = monthLabel(first);
        }
      }
      if (m.robocast && robocast?.count > 0) {
        const episodes = `${robocast.count} episode${robocast.count === 1 ? "" : "s"} so far.`;
        summary = summary ? `${summary} ${episodes}` : episodes;
      }
      if (!date) return null;
      return {
        ...m,
        kind: "milestone",
        key: `milestone-${m.id}`,
        date,
        dateLabel: dateLabel ?? monthLabel(date),
        summary,
        to: m.to ?? (m.eventSlug && !m.href ? `/events/${m.eventSlug}` : undefined),
      };
    })
    .filter(Boolean);
}

function projectItems(projects) {
  return (projects ?? [])
    .map((p) => {
      const created = parseHistoryDate(p.created_at);
      if (!created) return null;
      let date;
      if (p.status === PROJECT_STATUS_PAUSED) date = created;
      else if (p.status === PROJECT_STATUS_COMPLETED) {
        date = addMonths(created, COMPLETED_PROJECT_OFFSET_MONTHS);
      } else return null; // active / status-less: still on /projects
      return {
        kind: "project",
        key: `project-${p.slug ?? p.id}`,
        date,
        dateLabel: monthLabel(date),
        title: p.name,
        summary: p.summary,
        image: p.cover_url,
        status: p.status,
        to: p.slug ? `/projects/${p.slug}` : undefined,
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
 * - paused project: dated at created_at; completed: created_at + 6 months;
 *   active/status-less projects are skipped.
 * - events: featured and already ended; skipped if a milestone claims the slug.
 * - each item goes to the last chapter starting on/before its date (earlier
 *   items go to the first chapter). Oldest first; empty chapters are dropped.
 */
export function buildHistoryTimeline({
  chapters,
  milestones = [],
  projects = [],
  events = [],
  robocast = null,
  now = new Date(),
}) {
  const claimedSlugs = new Set(
    milestones.map((m) => m.eventSlug).filter(Boolean),
  );
  const items = [
    ...milestoneItems(milestones, robocast),
    ...projectItems(projects),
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
