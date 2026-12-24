// src/pages/admin/AdminRequests.jsx
// Requests overview, open to everyone who can log in: own requests and what
// can be requested. Board, full admins and project leads also get the open
// requests and the history. The active tab lives in ?tab=.
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import AdminLayout from "@components/admin/AdminLayout";
import AdminBanner from "@components/admin/AdminBanner";
import AdminTabs, { AdminTabPanel } from "@components/admin/AdminTabs";
import FilteredRequests from "@components/admin/requests/FilteredRequests";
import MyRequests from "@components/admin/requests/MyRequests";
import SectionLoader from "@components/sections/common-sections/SectionLoader";
import { fetchMyRequests, fetchRequestsInbox } from "@data";
import { useAsyncData } from "@hooks/useAsyncData";

const ID_PREFIX = "requests";

async function loadRequests() {
  const [mine, inbox] = await Promise.all([
    fetchMyRequests(),
    fetchRequestsInbox(),
  ]);
  return { mine: mine ?? [], inbox, setupMissing: mine === null };
}

export default function AdminRequests() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { data, loading, error, reload } = useAsyncData(loadRequests, [], {
    errorMessage: "Failed to load requests. Please try again.",
  });
  const [notice, setNotice] = useState({ message: "", tone: "success" });

  const inbox = data?.inbox;
  const tabs = [
    { id: "mine", label: "My requests" },
    ...(inbox
      ? [
          { id: "open", label: "To decide", count: inbox.open.length },
          { id: "history", label: "History" },
        ]
      : []),
  ];
  const requestedTab = searchParams.get("tab");
  const activeTab = tabs.some((t) => t.id === requestedTab)
    ? requestedTab
    : tabs[0].id;

  const actions = {
    onSaved: (message) => {
      setNotice({ message, tone: "success" });
      reload();
    },
    onError: (message) => setNotice({ message, tone: "error" }),
  };

  return (
    <AdminLayout
      title="Requests"
      description="What members can request, who decides, and where each request stands."
    >
      <AdminBanner message={error} />
      <div aria-live="polite">
        <AdminBanner message={notice.message} tone={notice.tone} />
      </div>

      {loading && !data ? (
        <SectionLoader />
      ) : data?.setupMissing ? (
        <AdminBanner message="Requests aren’t set up in the database yet. Run migration 0020_project_requests.sql in Supabase." />
      ) : (
        data && (
          <>
            {tabs.length > 1 && (
              <AdminTabs
                tabs={tabs}
                activeId={activeTab}
                onChange={(tab) => {
                  setNotice({ message: "", tone: "success" });
                  setSearchParams({ tab }, { replace: true });
                }}
                label="Request views"
                idPrefix={ID_PREFIX}
              />
            )}
            {activeTab === "mine" ? (
              tabs.length > 1 ? (
                <AdminTabPanel id="mine" idPrefix={ID_PREFIX}>
                  <MyRequests requests={data.mine} {...actions} />
                </AdminTabPanel>
              ) : (
                <MyRequests requests={data.mine} {...actions} />
              )
            ) : (
              <AdminTabPanel id={activeTab} idPrefix={ID_PREFIX}>
                <p className="mb-4 text-sm text-white/60">
                  {inbox.seesAll
                    ? "You see every request, including the ones project leads get. You can decide those too."
                    : "You see the requests for the projects you lead. Board and admins see them too."}
                  {activeTab === "history" && " The last 200 decisions."}
                </p>
                <FilteredRequests
                  key={activeTab}
                  requests={activeTab === "open" ? inbox.open : inbox.decided}
                  seesAll={inbox.seesAll}
                  emptyText={
                    activeTab === "open" ? "No open requests." : "Nothing decided yet."
                  }
                  {...actions}
                />
              </AdminTabPanel>
            )}
          </>
        )
      )}
    </AdminLayout>
  );
}
