import { describe, expect, it } from "vitest";
import { buildHistoryTimeline } from "./historyTimeline";

const CHAPTERS = [
  { id: "beginnings", from: "2024-10", title: "Beginnings" },
  { id: "building-up", from: "2025-01", title: "Building up" },
  { id: "european", from: "2026-01", title: "Going European" },
];

const NOW = new Date("2026-12-14T12:00:00Z");

const build = (input) =>
  buildHistoryTimeline({ chapters: CHAPTERS, now: NOW, ...input });

const titlesByChapter = (chapters) =>
  Object.fromEntries(chapters.map((c) => [c.id, c.items.map((i) => i.title)]));

describe("buildHistoryTimeline", () => {
  it("puts milestones in the chapter that started on/before their date", () => {
    const result = build({
      milestones: [
        { id: "a", date: "2024-10", title: "Founded" },
        { id: "b", date: "2025-06", title: "Hackathon" },
        { id: "c", date: "2026-03", title: "ESRA" },
        { id: "early", date: "2024-01", title: "Before chapters" },
      ],
    });
    expect(titlesByChapter(result)).toEqual({
      beginnings: ["Before chapters", "Founded"],
      "building-up": ["Hackathon"],
      european: ["ESRA"],
    });
  });

  it("dates non-active projects at their start and marks them completed, skips active", () => {
    const result = build({
      projects: [
        { slug: "p", name: "Paused", status: "paused", created_at: "2024-11-10T00:00:00Z" },
        { slug: "c", name: "Completed", status: "completed", created_at: "2024-11-10T00:00:00Z" },
        { slug: "a", name: "Active", status: "active", created_at: "2024-11-10T00:00:00Z" },
        { slug: "n", name: "No status", status: null, created_at: "2024-11-10T00:00:00Z" },
        { slug: "x", name: "Archived", status: "archived", created_at: "2024-11-10T00:00:00Z" },
      ],
    });
    expect(titlesByChapter(result)).toEqual({
      beginnings: ["Paused", "Completed", "Archived"],
    });
    expect(result[0].items[1].to).toBe("/projects/c");
    expect(result[0].items.every((i) => i.completed)).toBe(true);
  });

  it("uses a configured project date over created_at", () => {
    const result = build({
      projects: [
        { slug: "g", name: "GenR", status: "completed", created_at: "2024-11-10T00:00:00Z" },
      ],
      projectDates: { g: "2026-03" },
    });
    expect(titlesByChapter(result)).toEqual({ european: ["GenR"] });
    expect(result[0].items[0].dateLabel).toBe("Mar 2026");
  });

  it("keeps only featured events that already ended, minus ones a milestone claims", () => {
    const result = build({
      milestones: [{ id: "ee", date: "2026-06-22", title: "Europe Embodied", eventSlug: "europe-embodied" }],
      events: [
        { slug: "old", title: "Old featured", is_featured: true, start_at: "2025-05-01T10:00:00Z", end_at: "2025-05-01T18:00:00Z" },
        { slug: "plain", title: "Not featured", is_featured: false, start_at: "2025-05-01T10:00:00Z" },
        { slug: "future", title: "Upcoming", is_featured: true, start_at: "2027-01-01T10:00:00Z" },
        { slug: "europe-embodied", title: "EE event row", is_featured: true, start_at: "2026-06-22T10:00:00Z", end_at: "2026-06-26T18:00:00Z" },
      ],
    });
    expect(titlesByChapter(result)).toEqual({
      "building-up": ["Old featured"],
      european: ["Europe Embodied"],
    });
    expect(result[1].items[0].to).toBe("/events/europe-embodied");
  });

  it("sorts oldest first within a chapter and drops empty chapters", () => {
    const result = build({
      milestones: [
        { id: "late", date: "2025-11", title: "Late" },
        { id: "early", date: "2025-02", title: "Early" },
      ],
    });
    expect(result.map((c) => c.id)).toEqual(["building-up"]);
    expect(result[0].items.map((i) => i.title)).toEqual(["Early", "Late"]);
  });
});
