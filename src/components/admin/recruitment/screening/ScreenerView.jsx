// Screener mode: my availability, my review board and my reviews table.
import { useMemo, useState } from "react";
import AdminBanner from "@components/admin/AdminBanner";
import Button from "@components/ui/Button";
import { useAsyncData } from "@hooks/useAsyncData";
import {
  adminFetchProjects,
  fetchMyHardSkillQueue,
  fetchMyScreenerProfile,
  fetchMyOwnSkills,
  isScreeningSetupMissing,
  saveMyHardSkillReview,
  saveMyScreenerProfile,
  updateMyScreenerAreas,
} from "@data";
import { TECH_SKILL_AREAS } from "@config/screening";
import { logger } from "@utils/logger";
import MyReviewsTable from "./MyReviewsTable";
import ProfileAreas from "./ProfileAreas";
import ReviewBoard from "./ReviewBoard";
import ScreenerProfileForm from "./ScreenerProfileForm";
import { SetupMissing } from "./screeningUi";

async function loadScreener() {
  try {
    const [profile, queue, profileAreas] = await Promise.all([
      fetchMyScreenerProfile(),
      fetchMyHardSkillQueue(),
      loadProfileAreas(),
    ]);
    return {
      profile: await withProfileAreas(profile, profileAreas),
      queue,
      profileAreas: profileAreas ?? [],
      setupMissing: false,
    };
  } catch (err) {
    if (isScreeningSetupMissing(err)) {
      return { profile: null, queue: [], setupMissing: true };
    }
    throw err;
  }
}

/**
 * Technical fields from the member profile; null if the member hasn't filled
 * in skills there yet (or they can't be loaded).
 */
async function loadProfileAreas() {
  try {
    const skills = await fetchMyOwnSkills();
    if (!skills || !Object.values(skills).some((list) => list.length > 0)) {
      return null;
    }
    return TECH_SKILL_AREAS.filter((area) => skills.skillAreas.includes(area));
  } catch (err) {
    logger.warn("Couldn't load skill areas from the profile:", err);
    return null;
  }
}

/**
 * The member profile decides the areas. Screener profiles from before it had
 * skills may still differ: bring them in line, since the distribution of
 * applications reads the screener's copy.
 */
async function withProfileAreas(screener, areas) {
  const same =
    !screener ||
    !areas ||
    (areas.length === screener.skill_areas.length &&
      areas.every((area) => screener.skill_areas.includes(area)));
  if (same) return screener;
  try {
    await updateMyScreenerAreas(areas);
    return { ...screener, skill_areas: areas };
  } catch (err) {
    logger.warn("Couldn't update the screener's areas:", err);
    return screener;
  }
}

async function loadProjectNames() {
  const projects = await adminFetchProjects();
  return [...new Set(projects.map((p) => p.name).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b),
  );
}

const isDone = (item) => Boolean(item?.review?.submitted_at);

export default function ScreenerView() {
  const { data, loading, error, reload } = useAsyncData(loadScreener, [], {
    errorMessage: "Couldn't load your screening queue. Please reload the page.",
  });
  const { data: projectNames } = useAsyncData(loadProjectNames, [], {
    errorMessage: "Couldn't load the project list.",
    initialData: [],
  });

  // Local copies so saving doesn't need a full reload.
  const [profileOverride, setProfileOverride] = useState(null);
  const [reviewOverrides, setReviewOverrides] = useState({});
  const [view, setView] = useState("board"); // board | table | profile
  const [index, setIndex] = useState(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState({ text: "", tone: "error" });

  const profile = profileOverride ?? data?.profile ?? null;
  const areas = profile?.skill_areas ?? data?.profileAreas ?? [];
  const queue = useMemo(
    () =>
      (data?.queue ?? []).map((item) =>
        reviewOverrides[item.id] ? { ...item, review: reviewOverrides[item.id] } : item,
      ),
    [data, reviewOverrides],
  );
  const doneCount = queue.filter(isDone).length;
  const firstOpen = queue.findIndex((item) => !isDone(item));
  const current = index ?? (firstOpen === -1 ? queue.length : firstOpen);

  if (loading) return <p className="text-sm text-white/60">Loading your queue…</p>;
  if (error) return <AdminBanner message={error} />;
  if (data?.setupMissing) return <SetupMissing />;

  const saveProfile = async (values) => {
    setSaving(true);
    setMessage({ text: "", tone: "error" });
    try {
      setProfileOverride(await saveMyScreenerProfile(values));
      setMessage({ text: "Saved.", tone: "success" });
      setView("board");
    } catch (err) {
      logger.error(err);
      setMessage({ text: "Couldn't save. Please try again.", tone: "error" });
    } finally {
      setSaving(false);
    }
  };

  const saveReview = async (draft) => {
    const item = queue[current];
    setSaving(true);
    setMessage({ text: "", tone: "error" });
    try {
      const review = await saveMyHardSkillReview(item.id, { ...draft, submit: true });
      setReviewOverrides((o) => ({ ...o, [item.id]: review }));
      // Next open one after this, else the next one in order.
      const nextOpen = queue.findIndex((q, i) => i > current && !isDone(q));
      setIndex(nextOpen !== -1 ? nextOpen : current + 1);
      window.scrollTo({ top: 0 });
    } catch (err) {
      logger.error(err);
      setMessage({ text: "Couldn't save your review. Please try again.", tone: "error" });
    } finally {
      setSaving(false);
    }
  };

  if (!profile || view === "profile") {
    return (
      <>
        <AdminBanner message={message.text} tone={message.tone} />
        <ScreenerProfileForm
          profile={profile}
          areas={areas}
          saving={saving}
          onSave={saveProfile}
          onCancel={profile ? () => setView("board") : undefined}
        />
      </>
    );
  }

  const toolbar = (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm text-white/60">
        <ProfileAreas areas={areas} />
        {" · "}capacity {profile.capacity}
        {!profile.active && " · not taking new reviews"}
      </p>
      <div className="flex flex-wrap gap-2">
        {view === "table" && queue.length > 0 && (
          <Button size="sm" variant="secondary" onClick={() => setView("board")}>
            Back to board
          </Button>
        )}
        <Button size="sm" variant="secondary" onClick={() => setView("profile")}>
          Edit availability
        </Button>
        <Button size="sm" variant="secondary" onClick={reload}>
          Refresh
        </Button>
      </div>
    </div>
  );

  const allDone = queue.length > 0 && current >= queue.length;

  return (
    <>
      <AdminBanner message={message.text} tone={message.tone} />
      {toolbar}

      {view === "table" || queue.length === 0 ? (
        <MyReviewsTable
          queue={queue}
          onOpen={(i) => {
            setIndex(i);
            setView("board");
          }}
        />
      ) : allDone ? (
        <div className="card-surface flex flex-col items-start gap-3 p-6 sm:p-8">
          <h2 className="text-lg font-semibold text-white">All done 🎉</h2>
          <p className="text-sm text-white/70">
            You&apos;ve reviewed all {queue.length} applications assigned to you.
          </p>
          <Button size="sm" variant="secondary" onClick={() => setView("table")}>
            My reviews table
          </Button>
        </div>
      ) : (
        <ReviewBoard
          key={queue[current].id}
          item={queue[current]}
          doneCount={doneCount}
          total={queue.length}
          projectNames={projectNames ?? []}
          saving={saving}
          hasPrevious={current > 0}
          onPrevious={() => setIndex(current - 1)}
          onSave={saveReview}
          onShowTable={() => setView("table")}
          onError={(text) => setMessage({ text, tone: "error" })}
        />
      )}
    </>
  );
}
