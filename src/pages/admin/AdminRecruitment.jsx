// src/pages/admin/AdminRecruitment.jsx
// Recruitment console: Applications / CV screening / Interviews tabs.
// The active tab lives in ?tab= so reloads and links keep it.
import { useSearchParams } from "react-router-dom";
import AdminLayout from "@components/admin/AdminLayout";
import AdminTabs, { AdminTabPanel } from "@components/admin/AdminTabs";
import ApplicationsTab from "@components/admin/recruitment/ApplicationsTab";
import ScreeningTab from "@components/admin/recruitment/ScreeningTab";
import InterviewsTab from "@components/admin/recruitment/InterviewsTab";

const TABS = [
  { id: "applications", label: "Applications", Panel: ApplicationsTab },
  { id: "screening", label: "CV screening", Panel: ScreeningTab },
  { id: "interviews", label: "Interviews", Panel: InterviewsTab },
];
const ID_PREFIX = "recruitment";

export default function AdminRecruitment() {
  const [searchParams, setSearchParams] = useSearchParams();
  const active = TABS.find((t) => t.id === searchParams.get("tab")) ?? TABS[0];

  // Switching tabs drops tab-specific params (e.g. the open application ?id=).
  const changeTab = (tabId) =>
    setSearchParams({ tab: tabId }, { replace: true });

  const { Panel } = active;

  return (
    <AdminLayout title="Recruitment">
      <AdminTabs
        tabs={TABS}
        activeId={active.id}
        onChange={changeTab}
        label="Recruitment sections"
        idPrefix={ID_PREFIX}
      />
      <AdminTabPanel id={active.id} idPrefix={ID_PREFIX}>
        <Panel />
      </AdminTabPanel>
    </AdminLayout>
  );
}
