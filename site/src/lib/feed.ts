// Feed data model, plus loading it from a published Google Sheet (CSV).
//
// Every entry is plain text; nothing from the sheet is ever used as HTML.

export type Kind = "project" | "book" | "language";
export type Status = "in-progress" | "done" | "paused" | "learning" | "reading";

export interface FeedEntry {
  kind: Kind;
  title: string;
  /** author of a book, version of a language... */
  subtitle: string;
  /** ISO date, yyyy-mm-dd ("" if unknown) */
  date: string;
  /** what it belongs to, e.g. "Manage My Dungeon" ("" for none) */
  project: string;
  area: { id: string; label: string };
  status: Status;
  summary: string;
  /** shown when the card is expanded; one string per paragraph */
  details: string[];
  /** 0-100 */
  progress: number | null;
  progressLabel: string;
  checklist: { text: string; done: boolean }[];
  image: { src: string; alt: string } | null;
  link: { label: string; href: string } | null;
}

/** What an entry may look like before normalising (a sheet row, or the fallback data). */
export type RawEntry = { title: string } & Partial<
  Omit<FeedEntry, "area" | "progress" | "image" | "link"> & {
    area: string;
    progress: number | string;
    image: string;
    image_alt: string;
    link: string;
    link_label: string;
    kind: string;
    status: string;
  }
>;

// ── areas ───────────────────────────────────────────────────────────────────
const AREA_COLORS: Record<string, string> = {
  "game-dev": "#c4694f", // terracotta
  backend: "#4e8c84", // sea green
  "machine-learning": "#c29a3c", // ochre
  tools: "#5b7fa6", // slate blue
  web: "#8c6f9e", // heather
  reading: "#b0707d", // dusty rose
  programming: "#3d8cae", // harbour blue
};
const FALLBACK_COLORS = ["#7a9a65", "#b5776a", "#6f88a8", "#a59255", "#8a7aa5"];

export const slugify = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

export function areaColor(id: string): string {
  if (AREA_COLORS[id]) return AREA_COLORS[id];
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return FALLBACK_COLORS[h % FALLBACK_COLORS.length];
}

// ── normalising ─────────────────────────────────────────────────────────────
const STATUS_WORDS: Record<string, Status> = {
  "in progress": "in-progress",
  "in-progress": "in-progress",
  wip: "in-progress",
  active: "in-progress",
  reading: "in-progress",
  learning: "in-progress",
  doing: "in-progress",
  done: "done",
  shipped: "done",
  finished: "done",
  complete: "done",
  completed: "done",
  released: "done",
  paused: "paused",
  "on hold": "paused",
  hold: "paused",
  backlog: "paused",
};

const parseStatus = (s?: string): Status =>
  STATUS_WORDS[(s ?? "").trim().toLowerCase()] ?? "in-progress";

const parseKind = (s?: string): Kind => {
  const k = (s ?? "").trim().toLowerCase();
  return k === "book" || k === "language" ? k : "project";
};

const parseDate = (s?: string): string => {
  const t = (s ?? "").trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(t) ? t : "";
};

/** "55", "55%", or "142/280" (also fills in a label) */
function parseProgress(v: unknown): { progress: number | null; label: string } {
  if (v === undefined || v === null || v === "") return { progress: null, label: "" };
  const t = String(v).trim();
  const frac = /^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/.exec(t);
  if (frac && +frac[2] > 0) {
    const p = (+frac[1] / +frac[2]) * 100;
    return { progress: Math.max(0, Math.min(100, p)), label: `${frac[1]} / ${frac[2]}` };
  }
  const n = parseFloat(t.replace("%", ""));
  return Number.isFinite(n)
    ? { progress: Math.max(0, Math.min(100, n)), label: "" }
    : { progress: null, label: "" };
}

/** `[x] Done thing` / `[ ] Todo thing`, one per line or separated by | */
function parseChecklist(v: unknown): FeedEntry["checklist"] {
  if (Array.isArray(v)) return v;
  return String(v ?? "")
    .split(/\n|\|/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const m = /^\[\s*([xX✓✔]?)\s*\]\s*(.*)$/.exec(l);
      return m ? { done: m[1] !== "", text: m[2] } : { done: false, text: l };
    })
    .filter((i) => i.text);
}

// only plain web links; never javascript: or data: URLs from a sheet
const safeUrl = (u: string) => (/^(https?:\/\/|mailto:|\/(?!\/))/i.test(u.trim()) ? u.trim() : "");

export function normalize(raw: RawEntry): FeedEntry {
  const areaLabel = (typeof raw.area === "string" ? raw.area : "").trim() || "Other";
  const { progress, label } = parseProgress(raw.progress);
  const details = Array.isArray(raw.details)
    ? raw.details
    : String(raw.details ?? "")
        .split(/\n+/)
        .map((p) => p.trim())
        .filter(Boolean);
  const href = safeUrl(typeof raw.link === "string" ? raw.link : "");
  const src = safeUrl(typeof raw.image === "string" ? raw.image : "");

  return {
    kind: parseKind(raw.kind),
    title: raw.title.trim(),
    subtitle: (raw.subtitle ?? "").trim(),
    date: parseDate(raw.date),
    project: (raw.project ?? "").trim(),
    area: { id: slugify(areaLabel), label: areaLabel },
    status: parseStatus(raw.status),
    summary: (raw.summary ?? "").trim(),
    details,
    progress,
    progressLabel: (raw.progressLabel ?? "").trim() || label,
    checklist: parseChecklist(raw.checklist),
    image: src ? { src, alt: raw.image_alt ?? "" } : null,
    link: href ? { label: (raw.link_label ?? "").trim() || "Link", href } : null,
  };
}

/** newest first; entries with no date go last, in sheet order */
export const sortFeed = (entries: FeedEntry[]) =>
  entries
    .map((e, i) => [e, i] as const)
    .sort(([a, i], [b, j]) => (b.date || "").localeCompare(a.date || "") || i - j)
    .map(([e]) => e);

// ── CSV ─────────────────────────────────────────────────────────────────────
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

const TRUTHY = new Set(["true", "yes", "y", "1", "x", "✓"]);

/** Header row names the columns (case and spaces don't matter); rows without a title, or with `hidden` ticked, are skipped. */
export function rowsToEntries(rows: string[][]): FeedEntry[] {
  if (rows.length < 2) return [];
  const header = rows[0].map((h) => h.trim().toLowerCase().replace(/\s+/g, "_"));
  const out: FeedEntry[] = [];
  for (const r of rows.slice(1)) {
    const rec: Record<string, string> = {};
    header.forEach((h, i) => h && (rec[h] = r[i] ?? ""));
    if (!rec.title?.trim() || TRUTHY.has((rec.hidden ?? "").trim().toLowerCase())) continue;
    out.push(
      normalize({
        ...rec,
        title: rec.title,
        progressLabel: rec.progress_label,
      } as RawEntry),
    );
  }
  return out;
}

/** Fetch the published sheet. Throws on network/format trouble; the caller keeps its fallback. */
export async function loadSheet(url: string): Promise<FeedEntry[]> {
  const res = await fetch(url, { signal: AbortSignal.timeout(8000), cache: "no-cache" });
  if (!res.ok) throw new Error(`sheet responded ${res.status}`);
  const text = await res.text();
  if (/^\s*<(!doctype|html)/i.test(text)) throw new Error("sheet is not published as CSV");
  return rowsToEntries(parseCsv(text));
}

// ── what the tag filter needs ───────────────────────────────────────────────
export interface FeedMeta {
  areas: { id: string; label: string; color: string }[];
  projects: string[];
}

export function metaOf(entries: FeedEntry[]): FeedMeta {
  const areas = new Map<string, string>();
  const projects = new Set<string>();
  for (const e of entries) {
    if (!areas.has(e.area.id)) areas.set(e.area.id, e.area.label);
    if (e.project) projects.add(e.project);
  }
  return {
    areas: [...areas].map(([id, label]) => ({ id, label, color: areaColor(id) })),
    projects: [...projects],
  };
}
