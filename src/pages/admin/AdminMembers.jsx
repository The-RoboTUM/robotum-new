// src/pages/admin/AdminMembers.jsx
// Member registry: Teams / Memberships / Directory tabs, each with its own
// editor, plus CVs (Board + full admins). The active tab lives in ?tab= so reloads and links keep it.
import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import AdminLayout from "@components/admin/AdminLayout";
import AdminBanner from "@components/admin/AdminBanner";
import AdminTabs, { AdminTabPanel } from "@components/admin/AdminTabs";
import TeamsTab from "@components/admin/members/TeamsTab";
import MembershipsTab from "@components/admin/members/MembershipsTab";
import DirectoryTab from "@components/admin/members/DirectoryTab";
import CvsTab from "@components/admin/members/CvsTab";
import { useAsyncData } from "@hooks/useAsyncData";
import { useEnumOptions } from "@hooks/useEnumOptions";
import { useAdminAccess } from "@hooks/useAdminAccess";
import {
  adminFetchMemberCvs,
  adminFetchMembersRegistry,
  fetchCanSeeAllCvs,
  ENUM_TYPES,
  MEMBER_STATUS_ACTIVE,
  MEMBER_STATUS_DELETED,
} from "@data";

const TAB_IDS = ["teams", "memberships", "directory"];
// Team-scoped admins (technical-only, see src/config/memberAccess.js) only
// get the Teams tab.
const TEAM_SCOPE_TAB_IDS = ["teams"];
// Old links from before Status was merged into Directory.
const TAB_ALIASES = { status: "directory" };
const ID_PREFIX = "members";
const EMPTY_REGISTRY = { members: [], projects: [], departments: [] };

// { cvs: null } = this viewer doesn't get the CVs tab.
async function loadCvs() {
  return { cvs: (await fetchCanSeeAllCvs()) ? await adminFetchMemberCvs() : null };
}

export default function AdminMembers() {
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = TAB_ALIASES[searchParams.get("tab")] ?? searchParams.get("tab");

  const [successMsg, setSuccessMsg] = useState("");
  const [actionError, setActionError] = useState("");

  // Admin needs every membership type (the public allowlist hides some).
  const { options: membershipOptions } = useEnumOptions(
    ENUM_TYPES.MEMBERSHIP_TYPE,
    { includeAll: true },
  );
  const { options: statusOptions } = useEnumOptions(ENUM_TYPES.MEMBER_STATUS);

  const { isAdmin } = useAdminAccess();
  const { data, loading, error, reload } = useAsyncData(
    () => adminFetchMembersRegistry({ isAdmin }),
    [isAdmin],
    { errorMessage: "Failed to load members. Has the member_status migration been applied?" },
  );
  const {
    data: cvData,
    loading: cvLoading,
    error: cvError,
    reload: reloadCvs,
  } = useAsyncData(loadCvs, [], { errorMessage: "Failed to load CVs." });
  const cvs = cvData?.cvs ?? null;
  const registry = data ?? EMPTY_REGISTRY;
  const { members, access } = registry;
  const isTeamScope = access?.scope !== "full";
  const allowedTabIds = useMemo(
    () => [
      ...(isTeamScope ? TEAM_SCOPE_TAB_IDS : TAB_IDS),
      ...(cvs ? ["cvs"] : []),
    ],
    [isTeamScope, cvs],
  );
  const activeTab = allowedTabIds.includes(requestedTab)
    ? requestedTab
    : allowedTabIds[0];

  const tabs = useMemo(() => {
    const roster = members.filter((m) => m.status !== MEMBER_STATUS_DELETED);
    const all = [
      {
        id: "teams",
        label: "Teams",
        count: members.filter((m) => m.status === MEMBER_STATUS_ACTIVE).length,
      },
      {
        id: "memberships",
        label: "Memberships",
        count: roster.filter((m) => m.memberships.length > 0).length,
      },
      { id: "directory", label: "Directory", count: roster.length },
      { id: "cvs", label: "CVs", count: cvs?.length },
    ];
    return all.filter((tab) => allowedTabIds.includes(tab.id));
  }, [members, allowedTabIds, cvs]);

  const changeTab = (tabId) => {
    setSuccessMsg("");
    setActionError("");
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set("tab", tabId);
        return next;
      },
      { replace: true },
    );
  };

  const handleSaved = (message) => {
    setActionError("");
    setSuccessMsg(message);
    reload();
    reloadCvs();
  };

  const handleError = (message) => {
    setSuccessMsg("");
    setActionError(message);
  };

  const tabProps = {
    ...registry,
    membershipOptions,
    statusOptions,
    onSaved: handleSaved,
    onError: handleError,
  };

  return (
    <AdminLayout
      title="Members"
      description="Team rosters, club memberships and member status. Changes here are internal; only names, photos and memberships of non-deleted members appear on the public site."
    >
      <AdminBanner message={error || actionError || cvError} />
      <AdminBanner message={successMsg} tone="success" />
      {data && isTeamScope && (
        <p className="mb-4 text-sm text-white/60">
          {access.viewerMemberId
            ? "You're seeing your own team(s) and members without a team. Members of an operations team (e.g. TechOps, Finance & Legal, Visibility) see everyone."
            : "Your login email doesn't match any member's roboTUM email, so you only see members without a team. Ask an operations admin to check your member profile."}
        </p>
      )}

      <AdminTabs
        tabs={tabs}
        activeId={activeTab}
        onChange={changeTab}
        label="Member views"
        idPrefix={ID_PREFIX}
      />

      {/* Keep showing the previous data while a save-triggered reload runs. */}
      {/* Don't render a tab until we know which ones this admin may see. */}
      {(loading && !data) || (cvLoading && !cvData) ? (
        <p className="text-sm text-white/60">Loading…</p>
      ) : (
        <AdminTabPanel id={activeTab} idPrefix={ID_PREFIX}>
          {activeTab === "teams" && <TeamsTab {...tabProps} />}
          {activeTab === "memberships" && <MembershipsTab {...tabProps} />}
          {activeTab === "directory" && <DirectoryTab {...tabProps} />}
          {activeTab === "cvs" && (
            <CvsTab cvs={cvs} onSaved={handleSaved} onError={handleError} />
          )}
        </AdminTabPanel>
      )}
    </AdminLayout>
  );
}
