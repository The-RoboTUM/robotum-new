// Pure helpers behind the /projects page filters (kept here so they're testable).

/**
 * Which category tab is active. Trusts `?type=` while the enum is still
 * loading (it may be a DB-only value); afterwards an unknown value falls back
 * to the first tab.
 */
export function resolveActiveTab(typeParam, tabs, tabsLoading) {
  if (typeParam && (tabsLoading || tabs.some((t) => t.value === typeParam))) {
    return typeParam;
  }
  return tabs[0]?.value || "";
}

/** Projects in `category` matching the search text and curated tag. */
export function filterProjects(projects, { category, query = "", tag = "" }) {
  const q = query.toLowerCase();
  return projects.filter((p) => {
    if (p.category !== category) return false;

    const content = [p.name, p.summary, ...(p.tags || [])]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    if (q && !content.includes(q)) return false;

    return tag ? (p.tags || []).includes(tag) : true;
  });
}

// project_status values the code reasons about (full list: the DB enum).
export const PROJECT_STATUS_ACTIVE = "active";
export const PROJECT_STATUS_PAUSED = "paused";
export const PROJECT_STATUS_COMPLETED = "completed";

/** Is this project current (active or status-less), i.e. listed on /projects? */
export function isCurrentProject(project) {
  return !project.status || project.status === PROJECT_STATUS_ACTIVE;
}

/**
 * Category tabs that have at least one current project. `categories` is the
 * list of category values with current projects; null (unknown yet / failed
 * to load) keeps every tab, so the UI never ends up without tabs.
 */
export function tabsWithCurrentProjects(tabs, categories) {
  if (!categories) return tabs;
  const present = new Set(categories);
  return tabs.filter((t) => present.has(t.value ?? t.key));
}

/**
 * Active (or status-less) projects are current and listed on /projects;
 * paused/completed ones live on the About page history timeline.
 */
export function splitByStatus(projects) {
  const current = [];
  const past = [];
  for (const p of projects) {
    (isCurrentProject(p) ? current : past).push(p);
  }
  return { current, past };
}
