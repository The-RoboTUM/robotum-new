// About page "Our History": a chaptered vertical timeline.
// - Milestones + chapters: src/config/history.js (edit + redeploy)
// - Founders (Founders membership), non-active projects, featured past
//   events come from Supabase.
// Merge/date rules live in src/utils/historyTimeline.js.
import { useEffect, useMemo } from "react";
import { Link, useLocation } from "react-router-dom";
import * as assets from "@assets";
import Button from "@components/ui/Button";
import ImageFrame from "@components/ui/ImageFrame";
import { fetchEvents, fetchFounders, fetchProjects } from "@data";
import { useAsyncData } from "@hooks/useAsyncData";
import {
  HISTORY_CHAPTERS,
  HISTORY_MILESTONES,
  HISTORY_PROJECT_DATES,
} from "@config/history";
import { buildHistoryTimeline } from "@utils/historyTimeline";

// Same dot colours as the WhatIsRobotum pillars.
const KIND_STYLES = {
  milestone: { dot: "bg-accent", label: "Milestone" },
  event: { dot: "bg-[#7C3AED]", label: "Event" },
  project: { dot: "bg-[#22D3EE]", label: "Project" },
};

const CARD_BASE =
  "card-surface block p-5 sm:p-6 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/70";

function initials(name) {
  return (name ?? "")
    .split(" ")
    .map((n) => n[0])
    .slice(0, 2)
    .join("");
}

function FoundersStrip({ founders }) {
  if (!founders.length) return null;
  return (
    <div className="mt-5 border-t border-white/10 pt-4">
      <p className="mb-3 text-[11px] uppercase tracking-[0.12em] text-white/50">
        Founding team
      </p>
      <ul className="flex flex-wrap gap-x-5 gap-y-4">
        {founders.map((f) => (
          <li key={f.id} className="flex items-center gap-3">
            <div className="h-11 w-11 shrink-0 overflow-hidden rounded-full border border-white/10 bg-white/10">
              {f.photo ? (
                <img
                  src={f.photo}
                  alt=""
                  loading="lazy"
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center bg-linear-to-br from-accent/30 to-[#7C3AED]/30 text-xs font-semibold text-white/90">
                  {initials(f.name)}
                </div>
              )}
            </div>
            <div className="min-w-0">
              <p className="text-sm font-medium text-white">{f.name}</p>
              {f.title && <p className="text-[11px] text-accent">{f.title}</p>}
            </div>
            {f.linkedin && (
              <a
                href={f.linkedin}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`${f.name} on LinkedIn`}
                className="rounded-md p-1 opacity-80 transition-opacity hover:opacity-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
              >
                <img src={assets.linkedinIcon} alt="" className="h-4 w-4" />
              </a>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function CardBody({ item, founders, external }) {
  const kind = KIND_STYLES[item.kind];

  return (
    <>
      <div className="flex gap-4 sm:gap-5">
        <div className="min-w-0 flex-1">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <time
              dateTime={item.date.toISOString().slice(0, 10)}
              className="text-xs font-medium text-white/60"
            >
              {item.dateLabel}
            </time>
            <span className="chip">{kind.label}</span>
            {item.completed && (
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
                <svg
                  aria-hidden
                  viewBox="0 0 16 16"
                  className="h-3 w-3"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M3 8.5l3.2 3L13 4.5" />
                </svg>
                Completed
              </span>
            )}
          </div>
          <h4 className="flex items-center gap-3 text-base font-semibold leading-snug text-white">
            {item.logo && (
              <img
                src={item.logo}
                alt={item.logoAlt ?? ""}
                className="h-6 w-auto shrink-0 brightness-0 invert"
              />
            )}
            <span>
              {item.title}
              {external && (
                <span aria-hidden className="ml-1 text-white/50">
                  ↗
                </span>
              )}
            </span>
          </h4>
          {item.summary && (
            <p className="mt-1.5 line-clamp-3 text-sm leading-relaxed text-white/70">
              {item.summary}
            </p>
          )}
        </div>
        {item.image && (
          <div className="w-20 shrink-0 sm:w-28">
            <ImageFrame
              src={item.image}
              alt=""
              aspect="4/3"
              fit="cover"
              variant="soft"
              rounded="lg"
            />
          </div>
        )}
      </div>
      {item.showFounders && <FoundersStrip founders={founders} />}
    </>
  );
}

function TimelineCard({ item, founders }) {
  // The founders strip holds its own links, so that card is never a link itself.
  if (item.to && !item.showFounders) {
    return (
      <Link to={item.to} className={`${CARD_BASE} card-surface-hover`}>
        <CardBody item={item} founders={founders} />
      </Link>
    );
  }
  if (item.href && !item.showFounders) {
    return (
      <a
        href={item.href}
        target="_blank"
        rel="noopener noreferrer"
        className={`${CARD_BASE} card-surface-hover`}
      >
        <CardBody item={item} founders={founders} external />
      </a>
    );
  }
  return (
    <div className={CARD_BASE}>
      <CardBody item={item} founders={founders} />
    </div>
  );
}

function yearRange(items, isLast) {
  const first = items[0].date.getFullYear();
  const last = items[items.length - 1].date.getFullYear();
  if (isLast) return `${first} – today`;
  return first === last ? `${first}` : `${first} – ${last}`;
}

export default function HistorySection() {
  const { hash } = useLocation();

  // Each source loads on its own, so one failure never blanks the timeline;
  // the config milestones always render.
  const projects = useAsyncData(fetchProjects, [], { initialData: [] });
  const events = useAsyncData(fetchEvents, [], { initialData: [] });
  const founders = useAsyncData(fetchFounders, [], { initialData: [] });
  const chapters = useMemo(
    () =>
      buildHistoryTimeline({
        chapters: HISTORY_CHAPTERS,
        milestones: HISTORY_MILESTONES,
        projects: projects.data ?? [],
        events: events.data ?? [],
        projectDates: HISTORY_PROJECT_DATES,
      }),
    [projects.data, events.data],
  );

  const loadingDb = projects.loading || events.loading;
  const loadFailed = projects.error || events.error || founders.error;

  // The About sections are lazy and the page scrolls to the top on mount, so
  // the global hash scroll can't reach #history: scroll here once the
  // timeline data (and with it the final layout) has loaded.
  // Sections above (e.g. the team grid) may still grow after that, so keep
  // re-aligning for a short while unless the user starts scrolling.
  useEffect(() => {
    if (hash !== "#history" || loadingDb) return undefined;
    const align = () =>
      document
        .getElementById("history")
        ?.scrollIntoView({ behavior: "auto", block: "start" });
    const observer = new ResizeObserver(align);
    const stop = () => observer.disconnect();
    const userEvents = ["wheel", "touchstart", "keydown", "mousedown"];
    userEvents.forEach((e) =>
      window.addEventListener(e, stop, { once: true, passive: true }),
    );
    align();
    observer.observe(document.body);
    const timer = setTimeout(stop, 2000);
    return () => {
      clearTimeout(timer);
      stop();
      userEvents.forEach((e) => window.removeEventListener(e, stop));
    };
  }, [hash, loadingDb]);

  return (
    <section
      id="history"
      className="section-container scroll-mt-16 font-sans text-white section-dark-secondary surface-pattern"
      aria-labelledby="history-heading"
    >
      <div>
        <header className="mb-10 max-w-2xl">
          <p className="mb-2 text-xs uppercase tracking-widest text-white/60">
            Since 2024
          </p>
          <h2
            id="history-heading"
            className="heading heading-h1 leading-tight text-balance"
          >
            Our <span className="text-gradient">History</span>
          </h2>
          <p className="mt-4 text-text1 leading-relaxed text-white/75">
            From a handful of students in Garching to a Europe-wide network: the
            people, projects and moments that shaped roboTUM.
          </p>
          {loadFailed && (
            <p className="mt-3 text-sm text-white/50">
              Some projects or events couldn&apos;t be loaded right now.
            </p>
          )}
        </header>

        <div className="space-y-12">
          {chapters.map((chapter, index) => (
            <section key={chapter.id} aria-labelledby={`history-${chapter.id}`}>
              <div className="mb-5">
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-accent">
                  {yearRange(chapter.items, index === chapters.length - 1)}
                </p>
                <h3
                  id={`history-${chapter.id}`}
                  className="heading heading-h2 mt-1"
                >
                  {chapter.title}
                </h3>
                {chapter.intro && (
                  <p className="mt-2 max-w-2xl text-text2 text-white/65">
                    {chapter.intro}
                  </p>
                )}
              </div>

              {/* Mobile: one column, rail on the left. lg+: rail in the middle,
                cards alternate sides; each spans two grid rows so the
                columns are offset by half a card (zigzag). */}
              <ol className="relative ml-1.5 flex flex-col gap-4 border-l border-white/10 sm:ml-2 lg:ml-0 lg:grid lg:grid-cols-2 lg:gap-x-16 lg:gap-y-3 lg:border-l-0">
                <span
                  aria-hidden
                  className="pointer-events-none absolute inset-y-0 left-1/2 hidden w-px -translate-x-1/2 bg-white/10 lg:block"
                />
                {chapter.items.map((item, i) => {
                  const right = i % 2 === 1;
                  return (
                    <li
                      key={item.key}
                      style={{ gridRow: `${i + 1} / span 2` }}
                      className={`relative pl-6 animate-fadeIn sm:pl-8 lg:pl-0 ${
                        right ? "lg:col-start-2" : "lg:col-start-1"
                      }`}
                    >
                      <span
                        aria-hidden
                        className={`absolute -left-[6px] top-7 h-[11px] w-[11px] rounded-full ring-4 ring-canvas ${
                          KIND_STYLES[item.kind].dot
                        } ${
                          right
                            ? "lg:-left-[calc(2rem+5.5px)]"
                            : "lg:left-auto lg:-right-[calc(2rem+5.5px)]"
                        }`}
                      />
                      <TimelineCard
                        item={item}
                        founders={founders.data ?? []}
                      />
                    </li>
                  );
                })}
              </ol>
            </section>
          ))}

          {loadingDb && (
            <p className="text-sm text-white/50">
              Loading projects and events…
            </p>
          )}

          {/* Today */}
          <div className="card-surface flex flex-col gap-4 p-6 sm:flex-row sm:items-center sm:justify-between sm:p-8">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-accent">
                Today
              </p>
              <p className="mt-1 text-text1 text-white/85">
                The story continues - see what we&apos;re building right now.
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Button as={Link} to="/projects" variant="primary">
                Explore current projects
              </Button>
              <Button as={Link} to="/join" variant="secondary">
                Join us
              </Button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
