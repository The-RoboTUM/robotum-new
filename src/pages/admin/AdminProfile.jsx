import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import AdminLayout from "@components/admin/AdminLayout";
import AdminBanner from "@components/admin/AdminBanner";
import SectionLoader from "@components/sections/common-sections/SectionLoader";
import { StatusBadge as CertificateStatusBadge } from "@components/admin/certificates/certificateUi";
import ProfileHeader from "@components/admin/profile/ProfileHeader";
import PersonalDataCard from "@components/admin/profile/PersonalDataCard";
import CvCard from "@components/admin/profile/CvCard";
import SkillsCard from "@components/admin/profile/SkillsCard";
import MembershipCard from "@components/admin/profile/MembershipCard";
import { isPending } from "@components/admin/profile/requestUtils";
import ProjectsCard from "@components/admin/profile/ProjectsCard";
import { Card, LINK_CLASS, Muted } from "@components/admin/profile/profileUi";
import {
  fetchMyCertificateRequests,
  fetchMyProfile,
  fetchMyCv,
  fetchMyRequests,
  fetchMyScreenerProfile,
  fetchMySkills,
} from "@data";
import { ADMIN_AREAS } from "@config/adminAreas";
import { useAdminAccess } from "@hooks/useAdminAccess";
import { useAsyncData } from "@hooks/useAsyncData";
import { logger } from "@utils/logger";
import {
  daysFromNow,
  formatRelativeDays,
  formatShortDate,
  toDate,
} from "@utils/relativeTime";

// Only needed to keep the fields in step with CV screening.
async function loadScreenerAreas() {
  try {
    return (await fetchMyScreenerProfile())?.skill_areas ?? null;
  } catch (err) {
    logger.warn("Could not load the screener profile:", err);
    return null;
  }
}

async function loadProfile() {
  const { profile, setupMissing } = await fetchMyProfile();
  if (!profile) return { profile, setupMissing, editing: null };
  const [{ cv, setupMissing: cvMissing }, requests, skills, screenerAreas] =
    await Promise.all([
    fetchMyCv(profile.id),
    fetchMyRequests(),
    fetchMySkills(profile.id),
    loadScreenerAreas(),
  ]);
  return {
    profile,
    setupMissing,
    editing: {
      cv,
      skills,
      screenerAreas,
      requests: requests ?? [],
      setupMissing: cvMissing || !requests,
    },
  };
}

export default function AdminProfile() {
  const { data, loading, error, reload } = useAsyncData(loadProfile, [], {
    errorMessage: "Failed to load your profile. Please try again.",
  });
  const [notice, setNotice] = useState({ message: "", tone: "success" });

  const profile = data?.profile;
  const editing = data?.editing;
  const canEdit = Boolean(editing && !editing.setupMissing);

  // Links like /admin/profile#profile-projects: the cards only exist once the
  // data is there, too late for ScrollToHashElement.
  const { hash } = useLocation();
  const loaded = Boolean(profile);
  useEffect(() => {
    if (loaded && hash) document.getElementById(hash.slice(1))?.scrollIntoView();
  }, [loaded, hash]);

  const openRequests = (editing?.requests ?? []).filter(isPending).length;

  const cardProps = {
    profile,
    canEdit,
    requests: editing?.requests ?? [],
    onSaved: (message) => {
      setNotice({ message, tone: "success" });
      reload();
    },
    onError: (message) => setNotice({ message, tone: "error" }),
  };

  return (
    <AdminLayout
      title="My profile"
      description="What roboTUM has on file about you. Some details you can change yourself, others are sent as a request."
    >
      <AdminBanner message={error} />
      <div aria-live="polite">
        <AdminBanner message={notice.message} tone={notice.tone} />
      </div>
      {data?.setupMissing && (
        <AdminBanner message="Profiles aren’t set up in the database yet. Run migration 0017_my_profile.sql in Supabase." />
      )}
      {editing?.setupMissing && (
        <AdminBanner message="Editing isn’t set up in the database yet. Run migrations 0018_profile_editing.sql, 0019_membership_cancellation.sql and 0020_project_requests.sql in Supabase." />
      )}

      {canEdit && !editing.skills && (
        <AdminBanner message="Skills aren’t set up in the database yet. Run migration 0021_member_skills.sql in Supabase." />
      )}

      {/* Keep showing the previous data while a save-triggered reload runs. */}
      {loading && !data ? (
        <SectionLoader />
      ) : (
        <div className="space-y-6">
          {profile ? (
            <>
              {canEdit && (
                <p className="text-sm text-white/60">
                  <Link to="/admin/requests" className={LINK_CLASS}>
                    My requests
                  </Link>
                  {openRequests > 0 && ` (${openRequests} open)`}: what you can
                  request, who decides, and where yours stand.
                </p>
              )}
              <ProfileHeader {...cardProps} />
              <div className="grid items-start gap-6 lg:grid-cols-2">
                <div className="min-w-0 space-y-6">
                  <PersonalDataCard {...cardProps} />
                  <MembershipCard {...cardProps} />
                </div>
                <div className="min-w-0 space-y-6">
                  {canEdit && <CvCard {...cardProps} cv={editing.cv} />}
                  {canEdit && editing.skills && (
                    <SkillsCard
                      {...cardProps}
                      skills={editing.skills}
                      screenerAreas={editing.screenerAreas}
                    />
                  )}
                  <ProjectsCard {...cardProps} />
                  <Certificates memberId={profile.id} />
                  <Loans loans={profile.loans} />
                </div>
              </div>
            </>
          ) : (
            data &&
            !data.setupMissing && (
              <p className="card-surface p-6 text-sm text-white/70">
                Your login isn’t linked to a member record, so there is no
                personal data to show. The roboTUM email in the member
                directory has to match the email you sign in with.
              </p>
            )
          )}
          <Access />
        </div>
      )}
    </AdminLayout>
  );
}

function Certificates({ memberId }) {
  const { canReadArea } = useAdminAccess();
  const { data, loading, error } = useAsyncData(
    // The list also holds requests made for others; keep the ones about me.
    async () =>
      (await fetchMyCertificateRequests(memberId)).filter(
        (r) => r.memberId === memberId,
      ),
    [memberId],
    { errorMessage: "Failed to load your certificates.", initialData: [] },
  );

  return (
    <Card id="profile-certificates" title="Membership certificates">
      {loading ? (
        <Muted>Loading…</Muted>
      ) : error ? (
        <AdminBanner message={error} />
      ) : data.length === 0 ? (
        <Muted>No certificates yet.</Muted>
      ) : (
        <ul className="divide-y divide-white/10">
          {data.map((r) => {
            const date = toDate(r.signedOn ?? r.createdAt);
            return (
              <li
                key={r.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm text-white"
              >
                <span>
                  {r.signedOn ? "Signed" : "Requested"}
                  {date && ` ${formatShortDate(date)}`}
                </span>
                <CertificateStatusBadge status={r.status} />
              </li>
            );
          })}
        </ul>
      )}
      {canReadArea("certificates") && (
        <p className="mt-4 text-sm">
          <Link to="/admin/membership-certification" className={LINK_CLASS}>
            Request or download a certificate
          </Link>
        </p>
      )}
    </Card>
  );
}

function Loans({ loans }) {
  return (
    <Card id="profile-loans" title="Borrowed equipment">
      {loans.length === 0 ? (
        <Muted>You have nothing borrowed right now.</Muted>
      ) : (
        <ul className="divide-y divide-white/10">
          {loans.map((loan) => {
            const due = toDate(loan.dueAt);
            const overdue = due && daysFromNow(due) < 0;
            return (
              <li key={loan.id} className="py-2.5 text-sm">
                <p className="text-white">
                  {loan.itemName}{" "}
                  <span className="text-white/50">{loan.inventoryNumber}</span>
                </p>
                {due && (
                  <p
                    className={`mt-0.5 text-xs ${overdue ? "text-red-200" : "text-white/60"}`}
                  >
                    {overdue ? "Overdue, was due" : "Due"}{" "}
                    {formatShortDate(due)} ({formatRelativeDays(due)})
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function Access() {
  const { isAdmin, canReadArea, canWriteArea } = useAdminAccess();
  const areas = ADMIN_AREAS.filter((a) => canReadArea(a.area));

  return (
    <Card id="profile-access" title="My admin access">
      {isAdmin && (
        <p className="mb-4 text-sm text-white/70">
          You are a full admin and can edit every area.
        </p>
      )}
      <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {areas.map((a) => (
          <li
            key={a.area}
            className="card-inset flex items-center justify-between gap-3 px-4 py-3 text-sm"
          >
            <Link to={a.path} className={LINK_CLASS}>
              {a.label}
            </Link>
            <span className="text-xs text-white/60">
              {canWriteArea(a.area) ? "Can edit" : "Can view"}
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
