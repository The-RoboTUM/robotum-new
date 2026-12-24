// src/config/adminAreas.js
// The admin pages and the access area (public.access_area, migration 0006)
// each one belongs to. `area` must match an access_area enum value: the
// database decides who may read/write it (access_grants + RLS, migration 0009);
// this list only maps pages onto those areas for navigation and UI gating.
// A new admin page = add the enum value in SQL, then add a row here.
// `group` places the page under a heading in the admin sidebar (NAV_GROUPS).
export const ADMIN_AREAS = [
  {
    area: "faqs",
    path: "/admin/faqs",
    group: "website",
    label: "FAQs",
    description: "Manage FAQ entries shown on the public site.",
  },
  {
    area: "partners",
    path: "/admin/partners",
    group: "website",
    label: "Partners",
    description: "Manage partner logos and links shown on the site.",
  },
  {
    area: "projects",
    path: "/admin/projects",
    group: "website",
    label: "Projects",
    description: "Manage project entries shown on the site.",
  },
  {
    area: "events",
    path: "/admin/events",
    group: "website",
    label: "Events",
    description: "Manage event entries shown on the site.",
  },
  {
    area: "inventory",
    path: "/admin/inventory",
    group: "resources",
    label: "Inventory",
    description: "Manage roboTUM inventory and equipment.",
  },
  {
    area: "members",
    path: "/admin/members",
    group: "hr",
    label: "Members",
    description: "Manage teams, club memberships and member status.",
  },
  {
    // access_area value since migration 0012; RLS in 0013. A 'read' grant =
    // screener (only assigned applications), 'write' = manages recruitment.
    // "All areas" grants do not count here; today: admins + operational.
    area: "recruitment",
    path: "/admin/recruitment",
    group: "hr",
    label: "Recruitment",
    description: "Applications, CV screening and interviews.",
  },
  {
    // access_area value since migration 0014. Read = may request certificates
    // (0015 grants it to Juniors + Seniors). Signing is not a grant level:
    // only members with a Board membership may sign (is_board_member()).
    area: "certificates",
    path: "/admin/membership-certification",
    group: "hr",
    label: "Membership Certification",
    description: "Request certificates of membership; board members sign them.",
  },
];

/**
 * Admin pages outside the access-grant system: only profiles.is_admin may open
 * them (nav hides them, AdminRoute blocks them, RLS enforces it).
 */
export const ADMIN_ONLY_PAGES = [
  {
    path: "/admin/access",
    group: "admin",
    label: "Access",
    description: "Who may read or edit which admin area.",
  },
];

/**
 * In the navigation for people who decide requests (Board, full admins,
 * project leads). The page itself is open to everyone: members get to their
 * own requests from /admin/profile.
 */
export const REQUESTS_PAGE = {
  path: "/admin/requests",
  group: "admin",
  label: "Requests",
};

/**
 * Sidebar headings, in display order. Within a group, pages keep their order
 * from ADMIN_AREAS, followed by ADMIN_ONLY_PAGES. `pinBottom` groups sit at
 * the bottom of the sidebar, right above the account card.
 */
export const NAV_GROUPS = [
  { id: "website", label: "Website" },
  { id: "hr", label: "HR" },
  { id: "resources", label: "Resources" },
  { id: "admin", label: "Admin", pinBottom: true },
];

/** The ADMIN_ONLY_PAGES entry for a pathname (also sub-paths), or null. */
export function adminOnlyPageForPath(pathname) {
  return (
    ADMIN_ONLY_PAGES.find(
      (p) => pathname === p.path || pathname.startsWith(`${p.path}/`),
    ) ?? null
  );
}

/** The ADMIN_AREAS entry for a pathname (also matches sub-paths), or null. */
export function adminAreaForPath(pathname) {
  return (
    ADMIN_AREAS.find(
      (a) => pathname === a.path || pathname.startsWith(`${a.path}/`),
    ) ?? null
  );
}
