// src/hooks/useMyIdentity.js
import { useEffect, useSyncExternalStore } from "react";
import { fetchMyProfile, getMyIdentity, subscribeToMyIdentity } from "@data";
import { logger } from "@utils/logger";

/**
 * Name and photo of the signed-in member for the admin navigation. Loaded once
 * and kept between pages; follows changes made on /admin/profile.
 * @param {string} email login email ("" while unknown)
 * @returns {{ fullName: string, avatarUrl: string } | null} null while loading
 *   and for logins without a member record
 */
export function useMyIdentity(email) {
  const identity = useSyncExternalStore(subscribeToMyIdentity, getMyIdentity);
  // Someone else may have signed in since it was loaded.
  const current =
    email && identity?.email.toLowerCase() === email.toLowerCase()
      ? identity
      : null;
  const missing = Boolean(email) && !current;

  useEffect(() => {
    if (!missing) return;
    fetchMyProfile().catch((err) =>
      logger.error("Error loading name and photo:", err),
    );
  }, [missing]);

  return current;
}
