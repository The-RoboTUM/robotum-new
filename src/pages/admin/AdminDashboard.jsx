import { useEffect, useState } from "react";
import { logger } from "@utils/logger";
import { Link } from "react-router-dom";
import AdminLayout from "@components/admin/AdminLayout";
import AdminBanner from "@components/admin/AdminBanner";
import AnalyticsSummary from "@components/admin/analytics/AnalyticsSummary";
import {
  adminFetchEvents,
  adminFetchFaqs,
  adminFetchPartners,
  adminFetchProjects,
} from "@data";
import { useAdminAccess } from "@hooks/useAdminAccess";
import {
  ADMIN_AREAS,
  ADMIN_ONLY_PAGES,
  NAV_GROUPS,
} from "@config/adminAreas";

// Count shown on the dashboard per area (areas without one only get a card).
const STAT_LOADERS = {
  faqs: { label: "Total FAQs", load: adminFetchFaqs },
  partners: { label: "Total Partners", load: adminFetchPartners },
  projects: { label: "Total Projects", load: adminFetchProjects },
  events: { label: "Total Events", load: adminFetchEvents },
};

export default function AdminDashboard() {
  const { canReadArea, isAdmin } = useAdminAccess();
  // Only areas this account may read: no cards, links or counts for the rest.
  const visibleAreas = ADMIN_AREAS.filter((a) => canReadArea(a.area));
  const statAreas = visibleAreas
    .map((a) => a.area)
    .filter((area) => STAT_LOADERS[area]);
  const statKey = statAreas.join("|");

  const [counts, setCounts] = useState({});
  const [loadingCounts, setLoadingCounts] = useState(true);
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    let mounted = true;
    const areas = statKey ? statKey.split("|") : [];

    const loadDashboardCounts = async () => {
      setLoadingCounts(true);
      setErrorMsg("");

      try {
        const results = await Promise.all(
          areas.map((area) => STAT_LOADERS[area].load()),
        );

        if (!mounted) return;

        setCounts(
          Object.fromEntries(
            areas.map((area, i) => [area, results[i]?.length ?? null]),
          ),
        );
      } catch (err) {
        logger.error("Error loading admin dashboard counts:", err);
        if (!mounted) return;

        setCounts({});
        setErrorMsg("Failed to load dashboard stats. Please try again.");
      } finally {
        if (mounted) {
          setLoadingCounts(false);
        }
      }
    };

    loadDashboardCounts();

    return () => {
      mounted = false;
    };
  }, [statKey]);

  const statCards = statAreas.map((area) => ({
    label: STAT_LOADERS[area].label,
    value: counts[area],
  }));

  // Same groups and order as the sidebar; empty groups are hidden.
  const visiblePages = [...visibleAreas, ...(isAdmin ? ADMIN_ONLY_PAGES : [])];
  const groups = NAV_GROUPS.map((group) => ({
    ...group,
    items: visiblePages.filter((p) => p.group === group.id),
  })).filter((group) => group.items.length > 0);

  return (
    <AdminLayout
      title="Admin Dashboard"
      description="Manage roboTUM content and internal data."
    >
      <div className="space-y-10">
        {errorMsg && <AdminBanner message={errorMsg} />}

        {groups.map((group) => (
          <section
            key={group.id}
            aria-labelledby={`dashboard-${group.id}`}
            className="space-y-4"
          >
            <h2
              id={`dashboard-${group.id}`}
              className="text-[11px] uppercase tracking-[0.14em] text-white/50"
            >
              {group.label}
            </h2>

            {group.id === "website" && canReadArea("analytics") && (
              <AnalyticsSummary />
            )}

            {/* The counts are all website content. */}
            {group.id === "website" && statCards.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {statCards.map((item) => (
                  <div key={item.label} className="card-surface p-5">
                    <p className="text-xs text-white/60">{item.label}</p>
                    <p
                      className={`text-2xl font-semibold text-white mt-1 ${
                        loadingCounts ? "animate-pulse" : ""
                      }`}
                    >
                      {loadingCounts ? "..." : item.value ?? "-"}
                    </p>
                  </div>
                ))}
              </div>
            )}

            <div className="grid gap-6 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
              {group.items.map((item) => (
                <Link
                  key={item.path}
                  to={item.path}
                  className="card-surface card-surface-hover px-6 py-8 transition-all backdrop-blur-md block"
                >
                  <h3 className="text-lg font-semibold text-white mb-2">
                    {item.label}
                  </h3>
                  <p className="text-white/70 text-sm">{item.description}</p>
                </Link>
              ))}
            </div>
          </section>
        ))}
      </div>
    </AdminLayout>
  );
}
