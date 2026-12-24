// src/hooks/useIsRequestDecider.js
import { useEffect, useState } from "react";
import { fetchRequestsInbox } from "@data";
import { logger } from "@utils/logger";

// Kept between pages, per login.
let known = { email: "", isDecider: false };

/**
 * Does this user decide member requests (Board, full admin or project lead)?
 * Only for showing the navigation item; the database enforces the rights.
 * @param {string} email login email ("" while unknown)
 */
export function useIsRequestDecider(email) {
  const [, rerender] = useState(0);
  const loaded = Boolean(email) && known.email === email;

  useEffect(() => {
    if (!email || loaded) return undefined;
    let cancelled = false;
    fetchRequestsInbox()
      .then((inbox) => {
        known = { email, isDecider: inbox !== null };
        if (!cancelled) rerender((n) => n + 1);
      })
      .catch((err) => logger.error("Error checking request rights:", err));
    return () => {
      cancelled = true;
    };
  }, [email, loaded]);

  return loaded && known.isDecider;
}
