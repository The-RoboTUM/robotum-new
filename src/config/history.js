// About page "Our History" timeline: chapters + hand-written milestones.
// Founders, paused/completed projects, featured past events and the Robocast
// date are loaded from Supabase and merged in by buildHistoryTimeline
// (src/utils/historyTimeline.js). Edit this file and redeploy to change the copy.
//
// Dates are "YYYY-MM" or "YYYY-MM-DD". `dateLabel` overrides how a date is
// printed. Milestone fields:
//   href          external link (opens in a new tab) | to: internal route
//   eventSlug     milestone stands in for that event row (no duplicate card,
//                 links to /events/:slug unless href/to is set)
//   showFounders  render the Founders membership under this card
//   logo          imported image shown next to the title
//   robocast      date + episode count come from the published episodes
import { esraLogo } from "@assets";

/** Each item lands in the last chapter whose `from` is <= its date. */
export const HISTORY_CHAPTERS = [
  {
    id: "beginnings",
    from: "2024-10",
    title: "Beginnings",
    intro:
      "A handful of TUM students with one goal: build real robots together and make Munich a home for student robotics.",
  },
  {
    id: "building-up",
    from: "2025-01",
    title: "Building up",
    intro:
      "More members, more projects and our first big events - from hackathons to our own podcast.",
  },
  {
    id: "going-european",
    from: "2026-01",
    title: "Going European",
    intro:
      "What started inside roboTUM grew into a Europe-wide student robotics network.",
  },
];

export const HISTORY_MILESTONES = [
  {
    id: "founded",
    date: "2024-10",
    dateLabel: "Oct 2024",
    title: "roboTUM is founded",
    summary:
      "roboTUM officially starts in the winter semester 2024/25 as a student robotics initiative at the Technical University of Munich.",
    showFounders: true,
  },
  {
    // https://www.mirmi.tum.de/en/mirmi/news/article/autonomous-systems-hub-schon-drei-start-ups-und-eine-studierendeninitiative-vor-ort/ (02.12.2024)
    id: "autonomous-systems-hub",
    date: "2024-12",
    dateLabel: "Dec 2024",
    title: "A home in the Autonomous Systems Hub",
    summary:
      "Over 60 students now work together in MIRMI's Autonomous Systems Hub in Garching - among other things on a humanoid robot designed to run faster than 15 km/h.",
    href: "https://www.mirmi.tum.de/en/mirmi/news/article/autonomous-systems-hub-schon-drei-start-ups-und-eine-studierendeninitiative-vor-ort/",
  },
  {
    id: "robocast",
    // Fallback only: the real date is the first published episode. TODO confirm
    date: "2025-03",
    title: "Robocast goes live",
    summary:
      "Our podcast about robotics, research and the people building it.",
    to: "/robocast",
    robocast: true,
  },
  {
    id: "lerobot-hackathon",
    date: "2025-06-13",
    dateLabel: "13–15 Jun 2025",
    title: "LeRobot Worldwide Hackathon - Munich edition",
    summary:
      "We co-organise the Munich edition of Hugging Face's worldwide LeRobot hackathon, building robot-learning projects on low-cost arms.",
    eventSlug: "le-robot-worldwide-hackathon",
  },
  {
    id: "generation-robotics",
    date: "2025-09", // TODO confirm month
    dateLabel: "2025",
    title: "Generation Robotics is born",
    summary:
      "roboTUM members start Generation Robotics (GenR), an initiative to bring student robotics clubs across Europe together.",
  },
  {
    // https://x.com/lukas_m_ziegler/status/2013575028701360303
    id: "genr-warsaw-hackathon",
    date: "2026-01-23",
    dateLabel: "23–25 Jan 2026",
    title: "GenR Winter Robotics Hackathon, Warsaw",
    summary:
      "GenR and Lute host a hackathon with no simulation, only real-world deployment: a LeRobot arms track and an exoskeleton track with MAB Robotics, with students from across Europe.",
  },
  {
    // https://updates.prototypecap.com/p/the-kids-are-building (25 Mar 2026)
    id: "esra",
    date: "2026-03",
    dateLabel: "Mar 2026",
    title: "From GenR to ESRA",
    summary:
      "Generation Robotics becomes the European Student Robotics Association: 13 clubs in 8 countries and 2,500+ students, with roboTUM as a founding member. Its founders are still roboTUM members and alumni.",
    href: "https://esrarobotics.eu/",
    logo: esraLogo,
    logoAlt: "ESRA logo",
  },
  {
    id: "rome-open",
    date: "2026-04", // TODO confirm month
    dateLabel: "2026",
    title: "FC Isar Robotics at RoboCup Rome Open",
    summary:
      "Our humanoid football team, FC Isar Robotics, competes at the RoboCup Rome Open 2026.",
    href: "https://isarrobotics.de/en/about",
  },
  {
    // https://europe-embodied.com/about
    id: "europe-embodied",
    date: "2026-06-22",
    dateLabel: "22–26 Jun 2026",
    title: "Europe Embodied, Munich",
    summary:
      "ESRA's Generation Robotics week, run together with START Munich and with roboTUM members helping out: a city-wide week of robotics events, a 48-hour hackathon and a closing summit.",
    href: "https://europe-embodied.com/",
    // Replaces the DB event card (the separate hackathon event still shows).
    eventSlug: "europe-embodied-2026",
  },
];
