// The bay's goings-on, as pure functions of the viewer's local time.
//
// Like the sun and moon, what happens here follows the clock on the viewer's own
// wall: someone in Tokyo and someone in São Paulo each see their own morning.
// There is no stored state and no Math.random(): every question ("where is the
// fisherman? is a school passing?") is answered from the local time alone, with
// any variety coming from random generators seeded by the local date and time
// slot. So a reload picks up where the world is, and the same local moment looks
// the same. The testing parameters are `?at=HH:MM` (jump to that time of day,
// then carry on) and `?t=<seconds>` (shift the clock).

// shared with art/build_town.py and scene3d.ts
export const F = 1714; // focal length, in drawing pixels
export const EYE = 0.75; // camera height above the water
export const VB_W = 2400;
export const VB_H = 300;
export const HORIZON = 172; // the drawing's horizon row

// ── the clock ─────────────────────────────────────────────────────────────────
/** seconds to add to the real clock (from ?at= and ?t=, for testing) */
export const OFFSET = (() => {
  try {
    const q = new URLSearchParams(location.search);
    let off = Number(q.get("t")) || 0;
    const at = /^(\d{1,2}):(\d{2})$/.exec(q.get("at") ?? "");
    if (at) {
      const d = new Date();
      const now = d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds();
      off += Number(at[1]) * 3600 + Number(at[2]) * 60 - now;
    }
    return off;
  } catch {
    return 0;
  }
})();

/** the viewer's local time: seconds into the day, and which day it is */
export interface Now {
  L: number;
  day: number; // e.g. 20261104
  dow: number; // 0 = Sunday
}
export function localNow(): Now {
  const d = new Date(Date.now() + OFFSET * 1000);
  return {
    L: d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds() + d.getMilliseconds() / 1000,
    day: d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(),
    dow: d.getDay(),
  };
}
/** seconds since the epoch, for things that just drift (clouds, gulls) */
export const epochNow = () => Date.now() / 1000 + OFFSET;
/** a number that differs between timezones, so the clouds over Tokyo are not the clouds over São Paulo */
export const TZ_SEED = (() => {
  try {
    return new Date().getTimezoneOffset() / 60;
  } catch {
    return 0;
  }
})();

/** a small seeded random generator (mulberry32): same seed, same sequence */
export function rng(seed: number) {
  let a = (seed | 0) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const smooth = (u: number) => u * u * (3 - 2 * u);
const wrapPi = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const lerpAngle = (a: number, b: number, t: number) => a + wrapPi(b - a) * t;

// ── where things are ──────────────────────────────────────────────────────────
// where the shore is on the drawing
const WL: [number, number][] = [
  [0, 214], [120, 216], [260, 211], [380, 215], [520, 210], [640, 214], [760, 208], [860, 212],
  [960, 204], [1040, 203], [1100, 195], [1160, 199], [1240, 188], [1300, 190], [1370, 179], [1440, 172],
];
export function shoreRow(x: number) {
  let y = WL[WL.length - 1][1];
  if (x <= WL[0][0]) y = WL[0][1];
  else {
    for (let i = 0; i < WL.length - 1; i++) {
      const [x0, y0] = WL[i];
      const [x1, y1] = WL[i + 1];
      if (x <= x1) {
        y = y0 + (y1 - y0) * ((1 - Math.cos((Math.PI * (x - x0)) / (x1 - x0))) / 2);
        break;
      }
    }
  }
  return y + 1.4 * Math.sin(x * 0.045 + 1) + 0.9 * Math.sin(x * 0.13 + 2);
}

// where the canoe sits in the model (its fishing line), and where it is moored,
// just off the beach in front of the village
export const CANOE_X = ((1330 - 1200) * ((F * EYE) / (252 - HORIZON))) / F;
export const CANOE_Z = -(F * EYE) / (252 - HORIZON);
/** how wide the sand is at drawing column x (as in the model) */
export const sandAt = (x: number) =>
  1.6 + 1.8 * (0.5 + 0.5 * Math.sin(x * 0.021 + 0.5)) * (0.6 + 0.4 * Math.sin(x * 0.07));
export const DOCK_X = 720; // the drawing column of the landing in front of the village
export const MOOR = (() => {
  const row = shoreRow(DOCK_X) + sandAt(DOCK_X) + 1.5; // just beyond the water's edge
  const d = (F * EYE) / (row - HORIZON);
  return { x: ((DOCK_X - 1200) * d) / F, z: -d, h: 0.35 };
})();

// ── the fisherman ─────────────────────────────────────────────────────────────
// A day: he is moored off the village overnight. At dawn he motors out to his
// patch and fishes there for a few hours, returns, and rests through the middle
// of the day; in the afternoon he goes out again for the evening session and
// comes back at dusk. The exact times shift from day to day. While fishing he
// repeats a round: out to the first of three spots, cast the net, wait, haul it
// in, on to the next, and so on; at the far end of the patch he turns and works
// the same three spots on the way back.

export type Phase = "idle" | "transit" | "motor" | "turn" | "ready" | "cast" | "wait" | "haul";
interface Seg {
  phase: Phase;
  dur: number;
  fx0: number; // where the boat is along its patch (0 = where the canoe is in the model) at the start…
  fx1: number; // …and at the end
  h0: number; // heading (radians about the vertical)
  h1: number;
}
interface Round {
  segs: Seg[];
  starts: number[];
  P: number;
}
const SPEED = 0.06; // world units per second while fishing
const SPEED_TRANSIT = 0.09; // on the way between mooring and patch
const START = -2.4;
const FAR_END = 3.1;
const SPOTS_OUT = [-1.0, 0.45, 1.9];
const SPOTS_BACK = [1.65, 0.2, -1.25];
const WAIT_TOTAL = 60; // shared out between the six spots

const roundCache = new Map<string, Round>();
function buildRound(n: number, salt: number): Round {
  const key = `${salt}:${n}`;
  const hit = roundCache.get(key);
  if (hit) return hit;
  const r = rng(salt * 131 + n * 7919 + 17);
  const weights = Array.from({ length: 6 }, () => 0.7 + 0.6 * r());
  const wsum = weights.reduce((a, b) => a + b, 0);
  const waits = weights.map((w) => (WAIT_TOTAL * w) / wsum);
  const segs: Seg[] = [];
  let fx = START;
  let h = 0;
  const motor = (to: number) => {
    segs.push({ phase: "motor", dur: Math.abs(to - fx) / SPEED, fx0: fx, fx1: to, h0: h, h1: h });
    fx = to;
  };
  const fish = (w: number) => {
    segs.push({ phase: "ready", dur: 1.8, fx0: fx, fx1: fx, h0: h, h1: h });
    segs.push({ phase: "cast", dur: 1.4, fx0: fx, fx1: fx, h0: h, h1: h });
    segs.push({ phase: "wait", dur: w, fx0: fx, fx1: fx, h0: h, h1: h });
    segs.push({ phase: "haul", dur: 6, fx0: fx, fx1: fx, h0: h, h1: h });
  };
  const turn = (to: number) => {
    segs.push({ phase: "turn", dur: 6, fx0: fx, fx1: fx, h0: h, h1: to });
    h = to;
  };
  SPOTS_OUT.forEach((s, i) => (motor(s), fish(waits[i])));
  motor(FAR_END);
  turn(Math.PI);
  SPOTS_BACK.forEach((s, i) => (motor(s), fish(waits[3 + i])));
  motor(START);
  turn(0);
  const starts: number[] = [];
  let acc = 0;
  for (const s of segs) {
    starts.push(acc);
    acc += s.dur;
  }
  const round = { segs, starts, P: acc };
  roundCache.set(key, round);
  if (roundCache.size > 12) roundCache.delete(roundCache.keys().next().value as string);
  return round;
}
// every round is the same length, so which round it is follows from the time
export const ROUND_P = buildRound(0, 0).P;

/** the first moment at or after `tau` (seconds into the session) when he sets off along the patch */
function nextMotorStart(salt: number, tau: number) {
  const m = Math.floor(tau / ROUND_P);
  for (const rr of [m, m + 1]) {
    const round = buildRound(rr, salt);
    for (let i = 0; i < round.segs.length; i++) {
      const at = rr * ROUND_P + round.starts[i];
      if (round.segs[i].phase === "motor" && at >= tau) return { tau: at, fx: round.segs[i].fx0, h: round.segs[i].h0 };
    }
  }
  return { tau, fx: START, h: 0 }; // not reached
}

export interface Session {
  depart: number; // leaves the mooring (seconds into the day)
  fishStart: number;
  fishEnd: number;
  home: number; // back at the mooring
  endFx: number;
  endHeading: number;
  salt: number;
}
const PATCH_START = { x: CANOE_X + START, z: CANOE_Z };
const transitSecs = (x0: number, z0: number, x1: number, z1: number) => Math.hypot(x1 - x0, z1 - z0) / SPEED_TRANSIT;

const planCache = new Map<number, Session[]>();
export function dayPlan(day: number): Session[] {
  const hit = planCache.get(day);
  if (hit) return hit;
  const r = rng(day * 977 + 5);
  const specs = [
    { at: 5.0, drift: 0.8, hours: [3.5, 4.5] }, // dawn
    { at: 15.3, drift: 0.8, hours: [3.0, 4.0] }, // afternoon, into the evening
  ];
  const out = transitSecs(MOOR.x, MOOR.z, PATCH_START.x, PATCH_START.z);
  const sessions = specs.map((s, i) => {
    const depart = (s.at + (r() - 0.5) * s.drift) * 3600;
    const fishStart = depart + out;
    const nominal = (s.hours[0] + r() * (s.hours[1] - s.hours[0])) * 3600;
    const salt = day * 2 + i;
    const end = nextMotorStart(salt, nominal); // he finishes the haul before heading in
    const back = transitSecs(CANOE_X + end.fx, CANOE_Z, MOOR.x, MOOR.z);
    return { depart, fishStart, fishEnd: fishStart + end.tau, home: fishStart + end.tau + back, endFx: end.fx, endHeading: end.h, salt };
  });
  planCache.set(day, sessions);
  if (planCache.size > 4) planCache.delete(planCache.keys().next().value as number);
  return sessions;
}

export const BOARD_SECS = 20;
export interface FisherState {
  aboard: boolean; // in the boat (otherwise he is ashore, and the boat is empty)
  phase: Phase;
  age: number; // seconds into this phase
  dur: number;
  x: number; // where the boat is
  z: number;
  heading: number;
  start: number; // the time (seconds into the day) this phase began
}
function transit(
  p0: { x: number; z: number }, h0: number, p1: { x: number; z: number }, h1: number, age: number, dur: number,
): { x: number; z: number; heading: number } {
  const u = Math.min(1, Math.max(0, age / dur));
  const e = smooth(u);
  const hp = Math.atan2(-(p1.z - p0.z), p1.x - p0.x); // faces where it is going
  const a = Math.min(1, age / 7), b = Math.min(1, (dur - age) / 7); // turns onto the course, then off it, unhurried
  const heading = lerpAngle(lerpAngle(h0, hp, smooth(Math.max(0, a))), h1, smooth(1 - Math.max(0, b)));
  return { x: p0.x + (p1.x - p0.x) * e, z: p0.z + (p1.z - p0.z) * e, heading };
}

/** is he in the boat at this moment? */
export function fisherAboard(now: Now) {
  return dayPlan(now.day).some((x) => now.L >= x.depart - BOARD_SECS && now.L < x.home + BOARD_SECS);
}

export function fisherAt(now: Now): FisherState {
  const st = fisherAtRaw(now);
  return { ...st, aboard: fisherAboard(now) };
}
function fisherAtRaw(now: Now): Omit<FisherState, "aboard"> {
  const { L } = now;
  const plan = dayPlan(now.day);
  let lastHome = 0;
  for (const s of plan) {
    if (L >= s.depart && L < s.fishStart) {
      const dur = s.fishStart - s.depart;
      return { phase: "transit", age: L - s.depart, dur, start: s.depart, ...transit(MOOR, MOOR.h, PATCH_START, 0, L - s.depart, dur) };
    }
    if (L >= s.fishStart && L < s.fishEnd) {
      const tau = L - s.fishStart;
      const n = Math.floor(tau / ROUND_P);
      const round = buildRound(n, s.salt);
      const t = tau - n * ROUND_P;
      let i = round.segs.length - 1;
      while (i > 0 && round.starts[i] > t) i--;
      const seg = round.segs[i];
      const age = t - round.starts[i];
      const u = Math.min(1, Math.max(0, age / seg.dur));
      const fx = seg.phase === "motor" ? seg.fx0 + (seg.fx1 - seg.fx0) * smooth(u) : seg.fx0;
      return {
        phase: seg.phase,
        age,
        dur: seg.dur,
        x: CANOE_X + fx,
        z: CANOE_Z,
        heading: seg.phase === "turn" ? seg.h0 + (seg.h1 - seg.h0) * smooth(u) : seg.h1,
        start: s.fishStart + n * ROUND_P + round.starts[i],
      };
    }
    if (L >= s.fishEnd && L < s.home) {
      const dur = s.home - s.fishEnd;
      return {
        phase: "transit", age: L - s.fishEnd, dur, start: s.fishEnd,
        ...transit({ x: CANOE_X + s.endFx, z: CANOE_Z }, s.endHeading, MOOR, MOOR.h, L - s.fishEnd, dur),
      };
    }
    if (L >= s.home) lastHome = s.home;
  }
  const next = plan.find((s) => s.depart > L);
  return { phase: "idle", age: L - lastHome, dur: (next ? next.depart : 86400) - lastHome, x: MOOR.x, z: MOOR.z, heading: MOOR.h, start: lastHome };
}

/** when the net last landed (the start of the latest wait today), and where the boat was */
export function fisherLanding(now: Now): { t: number; x: number; z: number } | null {
  const plan = dayPlan(now.day);
  for (let si = plan.length - 1; si >= 0; si--) {
    const s = plan[si];
    if (now.L < s.fishStart) continue;
    const tauMax = Math.min(now.L, s.fishEnd) - s.fishStart;
    const n = Math.floor(tauMax / ROUND_P);
    for (const m of [n, n - 1]) {
      if (m < 0) continue;
      const round = buildRound(m, s.salt);
      for (let i = round.segs.length - 1; i >= 0; i--) {
        const at = m * ROUND_P + round.starts[i];
        if (round.segs[i].phase === "wait" && at <= tauMax) return { t: s.fishStart + at, x: CANOE_X + round.segs[i].fx0, z: CANOE_Z };
      }
    }
  }
  return null;
}

// ── fish schools ──────────────────────────────────────────────────────────────
// The day is cut into 40-second slots. In some of them a school passes, at a
// moment inside the slot; it is always gone before the slot ends, so two schools
// are never in the water together and never cross. They come more often at dawn
// and dusk, when fish feed, and least in the dead of night.

export const SCHOOL_EPOCH = 40;
export const FISH_MAX = 26;

/** how likely a slot at this hour is to have a school */
export function fishActivity(hour: number) {
  const bump = (c: number, w: number) => Math.exp(-(((hour - c) / w) ** 2));
  const night = hour < 4 || hour > 22 ? 0.4 : 1;
  return Math.min(0.9, (0.28 + 0.38 * bump(6.5, 1.8) + 0.34 * bump(17.5, 1.8)) * night);
}

export interface SchoolPlan {
  start: number; // seconds into the day it begins
  T: number; // how long it is there
  dir: number; // -1 swimming left, 1 swimming right
  v: number; // world units per second
  X: number; // where it starts
  Z: number; // how far off it swims (negative)
  R: number;
  n: number; // fish
  p: Float32Array; // three numbers per fish: its place in the school
}
const schoolCache = new Map<number, SchoolPlan | null>();
export function schoolPlan(day: number, epoch: number): SchoolPlan | null {
  const key = day * 3000 + epoch;
  if (schoolCache.has(key)) return schoolCache.get(key)!;
  const r = rng(key * 104729 + 31);
  let plan: SchoolPlan | null = null;
  if (r() < fishActivity((epoch * SCHOOL_EPOCH) / 3600)) {
    const T = 6 + 4 * r();
    const dir = r() < 0.5 ? -1 : 1;
    const v = 0.35 + 0.25 * r();
    const around = 500 + 1500 * r();
    let row = 205 + 79 * r(); // which row of the drawing it swims along (higher = farther)
    for (let tries = 0; tries < 2; tries++) {
      const d = (F * EYE) / (row - HORIZON);
      const span = ((v * T) / 2) * (F / d);
      let need = 0;
      for (const f of [-1, -0.5, 0, 0.5, 1]) need = Math.max(need, shoreRow(around + f * span) + 14);
      if (row >= need) break;
      row = Math.min(288, need + 30 * r()); // clear of the shore all the way along
    }
    const d = (F * EYE) / (row - HORIZON);
    const n = 12 + Math.floor(r() * (FISH_MAX - 12));
    const p = new Float32Array(FISH_MAX * 3);
    for (let k = 0; k < n * 3; k++) p[k] = r();
    plan = {
      start: epoch * SCHOOL_EPOCH + r() * (SCHOOL_EPOCH - T - 2),
      T,
      dir,
      v,
      X: ((around - VB_W / 2) * d) / F - (dir * v * T) / 2,
      Z: -d,
      R: 0.3 + 0.25 * r(),
      n,
      p,
    };
  }
  schoolCache.set(key, plan);
  if (schoolCache.size > 8) schoolCache.delete(schoolCache.keys().next().value as number);
  return plan;
}
/** the school in the water now, if any, and how far into its pass it is */
export function schoolAt(now: Now): (SchoolPlan & { age: number }) | null {
  const plan = schoolPlan(now.day, Math.floor(now.L / SCHOOL_EPOCH));
  if (!plan) return null;
  const age = now.L - plan.start;
  return age >= 0 && age <= plan.T ? { ...plan, age } : null;
}
