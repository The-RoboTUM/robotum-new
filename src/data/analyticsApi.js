// src/data/analyticsApi.js
// Cookie-free website analytics (migrations 0021 + 0022).
// Counting and reading go through RPCs; the tables themselves are closed.
import { supabase } from "@lib/supabaseClient";
import { logger } from "@utils/logger";
import { sourceName } from "@utils/analytics";

/** Counts one page view. Never throws: analytics must not affect the site. */
export async function trackPageView({ path, isEntry = false, source = null }) {
  try {
    const { error } = await supabase.rpc("track_page_view", {
      p_path: path,
      p_is_entry: isEntry,
      p_source: source,
    });
    if (error) logger.warn("Page view not counted:", error);
  } catch (err) {
    logger.warn("Page view not counted:", err);
  }
}

// l.instagram.com, instagram.com and utm_source=instagram are one source.
function mergeSources(rows) {
  const visits = new Map();
  for (const row of rows ?? []) {
    const name = sourceName(row.source);
    visits.set(name, (visits.get(name) ?? 0) + (row.visits ?? 0));
  }
  return [...visits]
    .map(([name, count]) => ({ name, visits: count }))
    .sort((a, b) => b.visits - a.visits);
}

/** Admin: numbers of the last `days` days (needs read on 'analytics'). */
export async function adminFetchAnalytics(days) {
  const { data, error } = await supabase.rpc("analytics_summary", {
    p_days: days,
  });
  if (error) {
    logger.error("Error loading analytics:", error);
    throw error;
  }

  const since = data?.tracking_since ?? null;
  // Only compare when the whole previous period was already being counted.
  const hasPrevious = Boolean(since && since <= data.previous_from);
  return {
    trackingSince: since,
    views: data?.views ?? 0,
    visitors: data?.visitors ?? 0,
    previousViews: hasPrevious ? data.previous_views : null,
    previousVisitors: hasPrevious ? data.previous_visitors : null,
    daily: data?.daily ?? [],
    pages: data?.pages ?? [],
    sources: mergeSources(data?.sources),
    devices: data?.devices ?? [],
  };
}
