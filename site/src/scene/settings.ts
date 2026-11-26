// The knobs of the bay: how busy the sea is, the clouds, the fisherman's day,
// the fish and the villagers. Change things here; the code that draws them is
// in scene3d.ts, and the schedules that use them in world.ts and people.ts.
//
// Times are hours of the viewer's own day (15.5 = 15:30). Preview any time
// with ?at=HH:MM in the URL.

// ── sea ──────────────────────────────────────────────────────────────────────
export const waves = {
  /** share of the sea's patches that have a wave at any moment (0-1) */
  share: 0.2,
  /** a wave rises, rolls and fades away over this many seconds (min, max) */
  life: [7, 17] as [number, number],
};

// ── sky ──────────────────────────────────────────────────────────────────────
/**
 * A few clouds, not a full sky. type 2 is a soft puff, type 0 a long streak.
 * d: how far off (bigger is further, so smaller and lower), alt: how high,
 * W: how wide, aspect: width / height. Sizes are real, so perspective does the
 * rest.
 */
export const clouds = [
  { type: 2, d: 1250, alt: 34, W: 230, aspect: 2.5 },
  { type: 2, d: 980, alt: 20, W: 150, aspect: 3.1 },
  { type: 0, d: 640, alt: 125, W: 340, aspect: 9 },
  { type: 0, d: 1050, alt: 92, W: 420, aspect: 11 },
  { type: 2, d: 560, alt: 100, W: 90, aspect: 2.6 },
  { type: 2, d: 1400, alt: 58, W: 120, aspect: 3.4 },
];

/** the gulls circling over the bay: where (x, y height, z distance) and how fast */
export const gulls = [
  { x: 15.8, y: 5.6, z: -90, speed: 0.5 },
  { x: 19.4, y: 6.6, z: -95, speed: 0.42 },
  { x: -8, y: 4.9, z: -100, speed: 0.55 },
];

// ── the fisherman ────────────────────────────────────────────────────────────
/**
 * He goes out twice a day. at: when he leaves, drift: how much that varies
 * from day to day (hours, either side), hours: how long he fishes (min, max).
 */
export const fishingTrips = [
  { at: 5.0, drift: 0.8, hours: [3.5, 4.5] as [number, number] }, // dawn
  { at: 15.3, drift: 0.8, hours: [3.0, 4.0] as [number, number] }, // afternoon, into the evening
];
/** seconds he takes to climb in or out of the boat */
export const boardSecs = 20;

// ── fish ─────────────────────────────────────────────────────────────────────
export const fish = {
  /** the day is cut into slots this many seconds long; at most one school per slot */
  slotSecs: 40,
  /** the most fish in a school */
  max: 26,
  /** how likely a slot at this hour is to have a school (0-1): most at dawn and dusk */
  activity(hour: number) {
    const bump = (c: number, w: number) => Math.exp(-(((hour - c) / w) ** 2));
    const night = hour < 4 || hour > 22 ? 0.4 : 1;
    return Math.min(0.9, (0.28 + 0.38 * bump(6.5, 1.8) + 0.34 * bump(17.5, 1.8)) * night);
  },
};

// ── the villagers ────────────────────────────────────────────────────────────
/** walking pace, in world units per second: slow enough to watch */
export const walkSpeed = 0.09;

/** shirt colours; each villager's `tint` picks one */
export const shirts = [
  "#c4694f", "#4e8c84", "#c29a3c", "#5b7fa6", "#8c6f9e", "#b0707d", "#3d8cae", "#7a9a65", "#b5776a", "#6f88a8",
  "#a59255", "#8a7aa5", "#d08a5a", "#6a9a9a", "#b8a05a", "#7a8fb5", "#9a7aa5", "#c27a85", "#5a9a82", "#9aab65",
];

export type Role = "fisherman" | "wife" | "commuter" | "elder" | "kid" | "stroller" | "sitter" | "vendor" | "buyer" | "farmer";
export interface Person {
  id: number;
  role: Role;
  /** which house they live in (0-21) */
  home: number;
  tint: number;
  /** always a little to one side, so two who walk together are not on top of each other */
  dx?: number;
  /** hours: when a commuter leaves… */
  out?: number;
  /** …and gets back */
  back?: number;
  /** which market stall a vendor keeps (0-2) */
  stall?: number;
  /** which field a farmer works (0-2) */
  field?: number;
}

/**
 * Who lives in the village. What each role does through the day is in
 * people.ts (planFor). The fisherman must stay first: the boat follows him.
 */
export const people: Person[] = [
  { id: 0, role: "fisherman", home: 15, tint: 0 },
  { id: 1, role: "wife", home: 15, tint: 1, dx: 0.05 },
  { id: 2, role: "commuter", home: 13, tint: 2, out: 6.67, back: 17.3 },
  { id: 3, role: "commuter", home: 9, tint: 3, out: 7.17, back: 17.8 },
  { id: 4, role: "commuter", home: 2, tint: 4, out: 6.25, back: 16.8 },
  { id: 5, role: "elder", home: 17, tint: 5 },
  { id: 6, role: "kid", home: 10, tint: 6 },
  { id: 7, role: "kid", home: 11, tint: 7 },
  { id: 8, role: "kid", home: 7, tint: 8 },
  { id: 9, role: "stroller", home: 19, tint: 9 },
  { id: 10, role: "stroller", home: 19, tint: 10, dx: 0.06 },
  { id: 11, role: "sitter", home: 20, tint: 11 },
  { id: 12, role: "vendor", home: 12, tint: 12, stall: 1 },
  { id: 13, role: "vendor", home: 16, tint: 13, stall: 2 },
  { id: 14, role: "buyer", home: 18, tint: 14 },
  { id: 15, role: "buyer", home: 14, tint: 15 },
  { id: 16, role: "buyer", home: 8, tint: 16 },
  { id: 17, role: "farmer", home: 5, tint: 17, field: 1 },
  { id: 18, role: "farmer", home: 4, tint: 18, field: 0 },
  { id: 19, role: "farmer", home: 3, tint: 19, field: 2 },
];
