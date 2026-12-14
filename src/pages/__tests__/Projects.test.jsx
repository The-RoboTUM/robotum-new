// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, useNavigate } from "react-router-dom";
import Projects from "@pages/Projects";

const PROJECTS = [
  { slug: "hestia", name: "Hestia", category: "technical", status: "active", tags: [] },
  { slug: "puma", name: "Reply Puma Collab", category: "technical", status: "completed", tags: [] },
  { slug: "recruitment", name: "Recruitment", category: "operations", status: "active", tags: [] },
  { slug: "old-pitch", name: "Old Pitch", category: "innovation", status: "completed", tags: [] },
];

vi.mock("@data", () => ({
  ENUM_TYPES: { PROJECT_CATEGORY: "project_category" },
  fetchProjects: vi.fn(async () => PROJECTS),
}));
vi.mock("@hooks/useEnumOptions", () => ({
  useEnumOptions: () => ({
    options: [
      { value: "technical", label: "Technical" },
      { value: "operations", label: "Operations" },
      { value: "innovation", label: "Innovation" },
    ],
    loading: false,
  }),
}));
vi.mock("@components/sections/common-sections/Navbar", () => ({ default: () => null }));
vi.mock("@components/sections/common-sections/FooterSection", () => ({ default: () => null }));
vi.mock("@components/sections/common-sections/PageLoader", () => ({ default: () => null }));
vi.mock("@hooks/usePageTitle", () => ({ usePageTitle: () => {} }));

let navigate;
function NavCapture() {
  navigate = useNavigate();
  return null;
}

async function renderAt(url) {
  render(
    <MemoryRouter initialEntries={[url]}>
      <NavCapture />
      <Projects />
    </MemoryRouter>,
  );
  await screen.findAllByRole("heading", { level: 3 });
}

const cardTitles = () =>
  screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent);

afterEach(cleanup);

describe("Projects page", () => {
  it("switches category when the Navbar navigates to another ?type= (the reported bug)", async () => {
    await renderAt("/projects?type=operations");
    expect(cardTitles()).toEqual(["Recruitment"]);

    // What the Navbar projects dropdown does: navigate(`/projects?type=technical`)
    await act(async () => navigate("/projects?type=technical"));

    expect(cardTitles()).toContain("Hestia");
    expect(cardTitles()).not.toContain("Recruitment");
  });

  it("hides category tabs that have no current project", async () => {
    await renderAt("/projects");
    const tabLabels = screen
      .getAllByRole("button")
      .map((b) => b.textContent)
      .filter((t) => ["Technical", "Operations", "Innovation"].includes(t));
    expect(tabLabels).toEqual(["Technical", "Operations"]);
  });

  it("falls back to the first tab when ?type= points at an empty category", async () => {
    await renderAt("/projects?type=innovation");
    expect(cardTitles()).toEqual(["Hestia"]);
  });

  it("lists only current projects (paused/completed live in the About history)", async () => {
    await renderAt("/projects?type=technical");
    expect(cardTitles()).toEqual(["Hestia"]);
    expect(screen.queryByRole("region", { name: "Project history" })).toBeNull();
  });
});
