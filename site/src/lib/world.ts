// The bay's goings-on, as pure functions of the clock.
//
// Nothing here keeps state or uses Math.random(). Every question ("where is the
// fisherman now? is a school of fish passing?") is answered from the time alone,
// with any variety coming from a random generator seeded by the time slot. So the
// same moment looks the same on any device, a page reload picks up where the
// world is rather than starting over, and ?t=<seconds> jumps the clock ahead
// (or back, if negative) to look at another moment.

// shared with art/build_town.py and scene3d.ts
export const F = 1714; // focal length, in drawing pixels
export const EYE = 0.75; // camera height above the water
export const VB_W = 2400;
export const VB_H = 300;
export const HORIZON = 172; // the drawing's horizon row

/** seconds since the epoch (plus the ?t= offset, for testing) */
export const OFFSET = (() => {
  try {
    return Number(new URLSearchParams(location.search).get("t")) || 0;
  } catch {
    return 0;
  }
})();
export const simClock = () => Date.now() / 1000 + OFFSET;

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

// ── the fisherman ─────────────────────────────────────────────────────────────
// One round, repeating: he motors out to the first of three fishing spots, casts
// the net, waits, hauls it in, moves on to the next, and so on; at the far end
// of his patch he turns round and works the same three spots on the way back.
// The round always starts and ends at the same place, and always takes the same
// total time, so the rounds join up; only how the waiting is spread between the
// spots varies from round to round.

export type Phase = "motor" | "turn" | "ready" | "cast" | "wait" | "haul";
export interface Seg {
  phase: Phase;
  dur: number;
  fx0: number; // where the boat is, relative to where the canoe starts, at the start…
  fx1: number; // …and at the end
  h0: number; // heading (radians about the vertical)
  h1: number;
}
export interface Round {
  segs: Seg[];
  starts: number[];
  P: number;
}

const SPEED = 0.06; // world units per second on average
const START = -2.4;
const FAR_END = 3.1;
const SPOTS_OUT = [-1.0, 0.45, 1.9];
const SPOTS_BACK = [1.65, 0.2, -1.25];
const WAIT_TOTAL = 60; // shared out between the six spots

const roundCache = new Map<number, Round>();
export function buildRound(n: number): Round {
  const hit = roundCache.get(n);
  if (hit) return hit;
  const r = rng(n * 7919 + 17);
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
    segs.push({ phase: "turn", dur: 4, fx0: fx, fx1: fx, h0: h, h1: to });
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
  roundCache.set(n, round);
  if (roundCache.size > 6) roundCache.delete(roundCache.keys().next().value as number);
  return round;
}
// every round is the same length, so which round it is follows from the clock
export const ROUND_P = buildRound(0).P;

export interface FisherState {
  phase: Phase;
  age: number; // seconds into this phase
  dur: number;
  fx: number;
  heading: number;
  start: number; // the clock time this phase began
}
export function fisherAt(T: number): FisherState {
  const n = Math.floor(T / ROUND_P);
  const round = buildRound(n);
  const tau = T - n * ROUND_P;
  let i = round.segs.length - 1;
  while (i > 0 && round.starts[i] > tau) i--;
  const seg = round.segs[i];
  const age = tau - round.starts[i];
  const u = Math.min(1, Math.max(0, age / seg.dur));
  return {
    phase: seg.phase,
    age,
    dur: seg.dur,
    fx: seg.phase === "motor" ? seg.fx0 + (seg.fx1 - seg.fx0) * smooth(u) : seg.fx0,
    heading: seg.phase === "turn" ? seg.h0 + (seg.h1 - seg.h0) * smooth(u) : seg.h1,
    start: n * ROUND_P + round.starts[i],
  };
}

/** when the net last landed (the start of the latest wait), and where the boat was */
export function fisherLanding(T: number): { t: number; fx: number } | null {
  const n = Math.floor(T / ROUND_P);
  for (const m of [n, n - 1]) {
    const round = buildRound(m);
    for (let i = round.segs.length - 1; i >= 0; i--) {
      const t = m * ROUND_P + round.starts[i];
      if (round.segs[i].phase === "wait" && t <= T) return { t, fx: round.segs[i].fx0 };
    }
  }
  return null;
}

// ── fish schools ──────────────────────────────────────────────────────────────
// Time is cut into epochs. In some of them (about half) one school passes, at a
// moment inside the epoch; it is always gone before the epoch ends, so two
// schools are never in the water together and never cross.

export const SCHOOL_EPOCH = 40;
export const FISH_MAX = 26;

// where the shore is on the drawing, so a school never swims into the shallows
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

export interface SchoolPlan {
  start: number; // clock time it begins
  T: number; // how long it is there
  dir: number; // -1 swimming left, 1 swimming right
  v: number; // world units per second
  X: number; // where it starts
  Z: number; // how far off it swims (negative)
  R: number;
  n: number; // fish
  p: Float32Array; // three numbers per fish: its place in the school
}
const planCache = new Map<number, SchoolPlan | null>();
export function schoolPlan(epoch: number): SchoolPlan | null {
  if (planCache.has(epoch)) return planCache.get(epoch)!;
  const r = rng(epoch * 104729 + 31);
  let plan: SchoolPlan | null = null;
  if (r() < 0.5) {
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
  planCache.set(epoch, plan);
  if (planCache.size > 6) planCache.delete(planCache.keys().next().value as number);
  return plan;
}
/** the school in the water at this moment, if any, and how far into its pass it is */
export function schoolAt(T: number): (SchoolPlan & { age: number }) | null {
  const plan = schoolPlan(Math.floor(T / SCHOOL_EPOCH));
  if (!plan) return null;
  const age = T - plan.start;
  return age >= 0 && age <= plan.T ? { ...plan, age } : null;
}
