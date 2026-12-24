// src/components/PublicPageTracking.jsx
// Layout route around the public pages: counts each opened page (no cookies,
// see migration 0022). Admin pages and the 404 page sit outside of it.
import { useEffect } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { trackPageView } from "@data";
import { TRACKED_HOSTS } from "@config/analytics";
import { readVisitSource } from "@utils/analytics";

// True until the first page after loading the site has been handled.
let isFirstPage = true;

const mayTrack = () =>
  TRACKED_HOSTS.includes(window.location.hostname) &&
  !navigator.webdriver &&
  // Visitors who tell every site not to track them are not counted.
  !navigator.globalPrivacyControl &&
  navigator.doNotTrack !== "1";

export default function PublicPageTracking() {
  const { pathname } = useLocation();

  useEffect(() => {
    const firstPage = isFirstPage;
    isFirstPage = false;
    if (!mayTrack()) return;

    const { source, internal } = readVisitSource({
      search: window.location.search,
      referrer: document.referrer,
      host: window.location.hostname,
    });
    const isEntry = firstPage && !internal;
    trackPageView({ path: pathname, isEntry, source: isEntry ? source : null });
  }, [pathname]);

  return <Outlet />;
}
