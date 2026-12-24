import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import Button from "@components/ui/Button";
import MemberAvatar from "@components/admin/MemberAvatar";
import { getSessionEmail, onAuthEmailChange, signOutAdmin } from "@data";
import * as assets from "@assets";
import { useAdminAccess } from "@hooks/useAdminAccess";
import { useIsRequestDecider } from "@hooks/useIsRequestDecider";
import { useMyIdentity } from "@hooks/useMyIdentity";
import {
  ADMIN_AREAS,
  ADMIN_ONLY_PAGES,
  NAV_GROUPS,
  REQUESTS_PAGE,
} from "@config/adminAreas";

const PROFILE_PATH = "/admin/profile";

export default function AdminLayout({ children, title, description }) {
  const location = useLocation();
  const [adminEmail, setAdminEmail] = useState("");

  useEffect(() => {
    let mounted = true;

    const loadSessionEmail = async () => {
      const email = await getSessionEmail();
      if (mounted) setAdminEmail(email);
    };

    loadSessionEmail();

    const subscription = onAuthEmailChange((email) => {
      setAdminEmail(email);
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  const identity = useMyIdentity(adminEmail);
  // Logins without a member record have no name.
  const displayName = identity?.fullName || adminEmail || "My profile";

  const handleLogout = async () => {
    await signOutAdmin();
    window.location.href = "/admin/login";
  };

  // Only the pages this account may open: areas it may at least read, requests
  // for those who decide them, plus
  // admin-only pages for admins.
  const { canReadArea, isAdmin } = useAdminAccess();
  const isRequestDecider = useIsRequestDecider(adminEmail);
  const visiblePages = [
    ...ADMIN_AREAS.filter((a) => canReadArea(a.area)),
    ...(isRequestDecider ? [REQUESTS_PAGE] : []),
    ...(isAdmin ? ADMIN_ONLY_PAGES : []),
  ];
  // Open to everyone who may enter /admin, so not part of the access areas.
  // "My profile" is the name + photo at the bottom (mobile: in the top bar).
  const personalItems = [
    { path: "/admin", label: "Dashboard" },
  ];
  const navGroups = NAV_GROUPS.map((group) => ({
    ...group,
    items: visiblePages.filter((p) => p.group === group.id),
  })).filter((group) => group.items.length > 0);
  const topGroups = navGroups.filter((g) => !g.pinBottom);
  const bottomGroups = navGroups.filter((g) => g.pinBottom);
  // Mobile has no room for headings: one scrolling row in group order.
  const navItems = [...personalItems, ...navGroups.flatMap((g) => g.items)];

  const isActive = (path) =>
    path === "/admin"
      ? location.pathname === path
      : location.pathname === path || location.pathname.startsWith(`${path}/`);

  const navLinkClass = (active) =>
    `rounded-lg border text-sm transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
      active
        ? "bg-accent/90 border-blue-300/30 text-white shadow-[0_0_20px_rgba(59,130,246,.35)]"
        : "border-transparent text-white/70 hover:text-white hover:bg-white/10 hover:border-white/10"
    }`;

  return (
    <div className="min-h-screen bg-canvas text-white md:flex">
      {/* Sidebar (desktop) */}
      <aside className="hidden md:flex w-64 shrink-0 h-screen sticky top-0 flex-col border-r border-white/10 bg-elevated-1/60 backdrop-blur-xl">
        <div className="px-5 py-4 border-b border-white/10 flex items-center gap-3">
          <img src={assets.navLogo} alt="roboTUM" className="h-9 w-auto" />
          <div>
            <p className="text-sm font-semibold">roboTUM Admin</p>
            <p className="text-[11px] text-white/60">Internal dashboard</p>
          </div>
        </div>
        <div className="flex-1 min-h-0 flex flex-col">
          <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
            <div className="space-y-1">
              {personalItems.map((item) => (
                <SidebarLink
                  key={item.path}
                  item={item}
                  active={isActive(item.path)}
                  className={navLinkClass}
                />
              ))}
            </div>
            {topGroups.map((group) => (
              <SidebarGroup
                key={group.id}
                group={group}
                isActive={isActive}
                className={navLinkClass}
              />
            ))}
          </nav>

          <div className="px-4 py-4 border-t border-white/10 bg-canvas/40">
            {bottomGroups.length > 0 && (
              <nav aria-label="Admin settings" className="mb-3 space-y-4">
                {bottomGroups.map((group) => (
                  <SidebarGroup
                    key={group.id}
                    group={group}
                    isActive={isActive}
                    className={navLinkClass}
                  />
                ))}
              </nav>
            )}

            <Link
              to={PROFILE_PATH}
              aria-current={isActive(PROFILE_PATH) ? "page" : undefined}
              aria-label={`My profile: ${displayName}`}
              title={adminEmail}
              className={`mb-3 flex items-center gap-3 px-3 py-2.5 ${navLinkClass(isActive(PROFILE_PATH))}`}
            >
              <MemberAvatar
                name={displayName}
                url={identity?.avatarUrl}
                className="h-9 w-9 text-xs"
              />
              <span className="min-w-0 truncate font-medium text-white">
                {displayName}
              </span>
            </Link>

            <Button
              variant="secondary"
              size="sm"
              className="w-full justify-center"
              onClick={handleLogout}
            >
              Log out
            </Button>
          </div>
        </div>
      </aside>

      {/* Main */}
      <main className="flex-1 min-h-screen">
        {/* Top bar + nav (mobile) */}
        <header className="md:hidden sticky top-0 z-20 border-b border-white/10 bg-elevated-1/80 backdrop-blur-xl">
          <div className="flex items-center justify-between gap-3 px-4 py-3">
            <Link to="/admin" className="flex items-center gap-2 shrink-0">
              <img src={assets.navLogo} alt="roboTUM" className="h-7 w-auto" />
              <span className="text-sm font-semibold max-[379px]:hidden">
                roboTUM Admin
              </span>
            </Link>
            <div className="min-w-0 flex items-center gap-2">
              <Link
                to={PROFILE_PATH}
                aria-current={isActive(PROFILE_PATH) ? "page" : undefined}
                aria-label={`My profile: ${displayName}`}
                className={`shrink-0 rounded-full border-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                  isActive(PROFILE_PATH)
                    ? "border-accent"
                    : "border-transparent hover:border-white/30"
                }`}
              >
                <MemberAvatar
                  name={displayName}
                  url={identity?.avatarUrl}
                  className="h-8 w-8 text-xs"
                />
              </Link>
              <Button
                variant="secondary"
                size="xs"
                className="shrink-0 whitespace-nowrap"
                onClick={handleLogout}
              >
                Log out
              </Button>
            </div>
          </div>

          {/* Without this, mobile admins had no way to move between sections. */}
          <nav className="flex gap-1.5 overflow-x-auto px-4 pb-2.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {navItems.map((item) => {
              const active = isActive(item.path);
              return (
                <Link
                  key={item.path}
                  to={item.path}
                  aria-current={active ? "page" : undefined}
                  className={`shrink-0 px-3 py-1.5 ${navLinkClass(active)}`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </header>

        <div className="px-4 md:px-8 py-6 md:py-8 max-w-7xl mx-auto">
          {title && (
            <div className="mb-6 pb-5 border-b border-white/10">
              <h1 className="heading heading-h2">{title}</h1>
              {description && (
                <p className="text-sm text-white/70 mt-2 max-w-2xl">
                  {description}
                </p>
              )}
            </div>
          )}

          {children}
        </div>
      </main>
    </div>
  );
}

function SidebarLink({ item, active, className }) {
  return (
    <Link
      to={item.path}
      aria-current={active ? "page" : undefined}
      className={`block px-3 py-2 ${className(active)}`}
    >
      {item.label}
    </Link>
  );
}

function SidebarGroup({ group, isActive, className }) {
  return (
    <div role="group" aria-labelledby={`nav-${group.id}`}>
      <p
        id={`nav-${group.id}`}
        className="px-3 pb-2 text-[11px] uppercase tracking-[0.14em] text-white/40"
      >
        {group.label}
      </p>
      <div className="space-y-1">
        {group.items.map((item) => (
          <SidebarLink
            key={item.path}
            item={item}
            active={isActive(item.path)}
            className={className}
          />
        ))}
      </div>
    </div>
  );
}
