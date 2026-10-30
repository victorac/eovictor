import { normalize, sortFeed, type RawEntry } from "../lib/feed";

/**
 * Published-to-web CSV link of the Google Sheet that holds the feed
 * (Sheets: File > Share > Publish to web > pick the sheet tab > CSV > Publish).
 * Leave empty to use only the entries below. The page shows these first and
 * swaps in the sheet's rows as soon as they load; if the sheet can't be reached
 * these stay on screen.
 *
 * The column layout is in site/feed-sheet-template.csv.
 */
export const SHEET_URL = "https://docs.google.com/spreadsheets/d/e/2PACX-1vSjTm515cZeiu8blSKPxI7ICsul5cTiyZhC665nN-WeQnjclhOxiLf399YruL_vgnnzBUcC9S3is-3E/pub?gid=1797861150&single=true&output=csv";

// Fallback entries. Keep them in step with the sheet if you like; they only show
// before the sheet loads, or when it is unreachable.
const entries: RawEntry[] = [
  {
    kind: "project",
    title: "This site: a feed of what I'm working on",
    date: "2026-10-29",
    project: "eovictor.com",
    area: "Web",
    status: "in-progress",
    summary: "A board of short cards, loaded live from a Google Sheet so I can update it from my phone.",
    details: [
      "Cards flow in fixed-height columns over a map of São Paulo; extra cards go on further pages.",
      "Three card types: projects, books and languages I'm learning.",
    ],
  },
  {
    kind: "project",
    title: "Level mode",
    date: "2026-10-12",
    project: "Manage My Dungeon",
    area: "Game dev",
    status: "in-progress",
    summary: "Moving from a single vertical slice to a sequence of levels.",
    details: [
      "Battles now have knockback and floating damage numbers, and the camera focuses on dying enemies.",
      "Next up: a level select screen and persisting progress between runs.",
    ],
  },
  {
    kind: "project",
    title: "Forest Fire",
    date: "2026-10-20",
    project: "Forest Fire",
    area: "Game dev",
    status: "in-progress",
    summary: "A simple platformer: a frog climbs up the trees to escape a spreading fire.",
  },
  {
    kind: "project",
    title: "Japanese novel translator",
    date: "2026-10-22",
    project: "Novel translator",
    area: "Machine learning",
    status: "in-progress",
    summary: "An app that translates Japanese novels to English with a local LLM, nothing leaves my machine.",
  },
  {
    kind: "book",
    title: "Freakonomics",
    subtitle: "Steven D. Levitt & Stephen J. Dubner",
    date: "2026-10-26",
    area: "Reading",
    status: "reading",
    progress: 30,
    summary: "Applying economics' toolkit to odd questions: cheating, crime, naming babies.",
  },
  {
    kind: "language",
    title: "Rust",
    subtitle: "learning the language",
    date: "2026-10-27",
    area: "Programming",
    status: "learning",
    summary: "Picking up Rust properly, one concept at a time.",
    checklist: [
      { text: "Ownership & borrowing", done: true },
      { text: "Structs & enums", done: true },
      { text: "Error handling", done: false },
      { text: "Traits & generics", done: false },
      { text: "Lifetimes", done: false },
      { text: "Concurrency", done: false },
    ],
  },
];

export const fallbackFeed = sortFeed(entries.map(normalize));
