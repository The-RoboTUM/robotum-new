// src/utils/analytics.js
// Pure helpers for the website analytics (tracking + /admin/analytics).

// Hosts / utm_source values that belong to one source, first match wins.
const SOURCE_NAMES = [
  [/(^|\.)google\./, "Google"],
  [/(^|\.)bing\./, "Bing"],
  [/(^|\.)duckduckgo\./, "DuckDuckGo"],
  [/(^|\.)ecosia\./, "Ecosia"],
  [/^(ig|instagram)$|(^|\.)instagram\./, "Instagram"],
  [/^linkedin$|(^|\.)linkedin\.|^lnkd\.in$/, "LinkedIn"],
  [/^facebook$|(^|\.)facebook\./, "Facebook"],
  [/^youtube$|(^|\.)youtube\.|^youtu\.be$/, "YouTube"],
  [/^whatsapp$|(^|\.)whatsapp\./, "WhatsApp"],
  [/(^|\.)tum\.de$/, "TUM"],
];

/** Readable name for a stored source; null means no referrer was sent. */
export function sourceName(source) {
  if (!source) return "Direct / unknown";
  return (
    SOURCE_NAMES.find(([pattern]) => pattern.test(source))?.[1] ??
    source.replace(/^www\./, "")
  );
}

/**
 * Where a visit came from: utm_source, else the referring host.
 * `internal` = the page was opened from our own site (reload, new tab).
 */
export function readVisitSource({ search, referrer, host }) {
  const campaign = new URLSearchParams(search).get("utm_source");
  if (campaign) return { source: campaign.trim(), internal: false };
  try {
    const from = new URL(referrer).hostname;
    const bare = (h) => h.replace(/^www\./, "");
    if (bare(from) === bare(host)) return { source: null, internal: true };
    return { source: from, internal: false };
  } catch {
    return { source: null, internal: false }; // empty referrer
  }
}

/** Change in percent, or null when there is nothing to compare with. */
export function percentChange(current, previous) {
  if (!previous) return null;
  return Math.round(((current - previous) / previous) * 100);
}

/** Groups days into weeks (7-day blocks ending today) for long periods. */
export function bucketDays(daily, size) {
  if (size <= 1) {
    return daily.map((d) => ({ ...d, from: d.day, to: d.day }));
  }
  const buckets = [];
  for (let end = daily.length; end > 0; end -= size) {
    const days = daily.slice(Math.max(0, end - size), end);
    buckets.unshift({
      from: days[0].day,
      to: days[days.length - 1].day,
      views: days.reduce((sum, d) => sum + d.views, 0),
      visitors: days.reduce((sum, d) => sum + d.visitors, 0),
    });
  }
  return buckets;
}

/** Round axis maximum (1, 2, 5 × 10ⁿ), at least 4 so ticks stay whole. */
export function niceMax(value) {
  if (value <= 4) return 4;
  const power = 10 ** Math.floor(Math.log10(value));
  return [1, 2, 5, 10].map((f) => f * power).find((max) => max >= value);
}
