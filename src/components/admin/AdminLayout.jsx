import { useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import Button from "@components/ui/Button";
import { getSessionEmail, onAuthEmailChange, signOutAdmin } from "@data";
import * as assets from "@assets";
import { useAdminAccess } from "@hooks/useAdminAccess";
import {
  ADMIN_AREAS,
  ADMIN_ONLY_PAGES,
  NAV_GROUPS,
} from "@config/adminAreas";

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

  const truncatedEmail = useMemo(() => {
    if (!adminEmail) return "No email available";
    return adminEmail.length > 26
      ? `${adminEmail.slice(0, 23)}...`
      : adminEmail;
  }, [adminEmail]);

  const handleLogout = async () => {
    await signOutAdmin();
    window.location.href = "/admin/login";
  };

  // Only the pages this account may open: areas it may at least read, plus
  // admin-only pages for admins.
  const { canReadArea, isAdmin } = useAdminAccess();
  const visiblePages = [
    ...ADMIN_AREAS.filter((a) => canReadArea(a.area)),
    ...(isAdmin ? ADMIN_ONLY_PAGES : []),
  ];
  const dashboardItem = { path: "/admin", label: "Dashboard" };
  const navGroups = NAV_GROUPS.map((group) => ({
    ...group,
    items: visiblePages.filter((p) => p.group === group.id),
  })).filter((group) => group.items.length > 0);
  const topGroups = navGroups.filter((g) => !g.pinBottom);
  const bottomGroups = navGroups.filter((g) => g.pinBottom);
  // Mobile has no room for headings: one scrolling row in group order.
  const navItems = [dashboardItem, ...navGroups.flatMap((g) => g.items)];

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
            <SidebarLink
              item={dashboardItem}
              active={isActive(dashboardItem.path)}
              className={navLinkClass}
            />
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

            <div className="mb-3 card-surface px-3 py-2.5">
              <p className="text-[11px] uppercase tracking-[0.12em] text-white/50">
                Signed in as
              </p>
              <p
                className="mt-1 text-sm font-medium text-white truncate"
                title={adminEmail || "No email available"}
              >
                {truncatedEmail}
              </p>
            </div>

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
              <span className="text-sm font-semibold">roboTUM Admin</span>
            </Link>
            <div className="min-w-0 flex items-center gap-2">
              <p
                className="max-w-[120px] truncate text-xs text-white/70"
                title={adminEmail || "No email available"}
              >
                {truncatedEmail}
              </p>
              <Button variant="secondary" size="xs" onClick={handleLogout}>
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
