// Open member requests on the dashboard. Board and full admins get all of
// them, project leads those for their projects (requests_inbox(), migration
// 0020); renders nothing for everyone else.
import { useState } from "react";
import { Link } from "react-router-dom";
import AdminBanner from "@components/admin/AdminBanner";
import { LINK_CLASS } from "@components/admin/profile/profileUi";
import { fetchRequestsInbox } from "@data";
import { useAsyncData } from "@hooks/useAsyncData";
import RequestList from "./RequestList";

export default function RequestsPanel() {
  const { data, error, reload } = useAsyncData(fetchRequestsInbox, [], {
    errorMessage: "Failed to load member requests.",
  });
  const [notice, setNotice] = useState({ message: "", tone: "success" });

  if (error && !data) return <AdminBanner message={error} />;
  if (!data) return null;

  return (
    <section aria-labelledby="dashboard-requests" className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2
          id="dashboard-requests"
          className="text-[11px] uppercase tracking-[0.14em] text-white/50"
        >
          Member requests
          {data.open.length > 0 && ` (${data.open.length})`}
        </h2>
        <Link to="/admin/requests?tab=open" className={`text-sm ${LINK_CLASS}`}>
          Filter and history
        </Link>
      </div>
      <div aria-live="polite">
        <AdminBanner message={notice.message} tone={notice.tone} />
      </div>
      <RequestList
        requests={data.open}
        onSaved={(message) => {
          setNotice({ message, tone: "success" });
          reload();
        }}
        onError={(message) => setNotice({ message, tone: "error" })}
      />
    </section>
  );
}
