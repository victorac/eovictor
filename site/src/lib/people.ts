// The village's people, as pure functions of the viewer's local time (see world.ts).
//
// Every person has a home (one of the village's houses) and a day: asleep and
// indoors at night, then whatever their kind of person does. Where they are at
// any moment is read off their day's list of legs, built from the local date,
// so a reload carries on where the day is. People walk along a path network made
// from the real places: the house doors, the church and its plaza, the market
// stalls, the wharf, the street just inland of the sand, the beach, the paths
// up the hill and the fields (art/build_town.py writes it to
// public/scene/village.json).
//
// The fisherman is one of them: he lives in a house, walks down to the boat
// before he sets out, and when he ties up he walks to the market with his catch.

import { BOARD_SECS, DOCK_X, MOOR, dayPlan, rng, type Now } from "./world";

export interface Pt {
  x: number;
  y: number;
  z: number;
}
export interface VillageData {
  doors: Pt[];
  church: Pt;
  street: Pt[];
  beach: Pt[];
  edge: Pt[];
  streetX: number[]; // the drawing column of each street/beach/edge node
  wharf: Pt;
  stalls: { vendor: Pt; buyer: Pt }[];
  plaza: Pt[];
  paths: Pt[][];
  fields: { work: Pt[] }[];
  beached: Pt[];
}

// ── the path network ──────────────────────────────────────────────────────────
const WALK = 0.09; // world units per second: a village pace, slow enough to watch
const STREET_MAX_X = 1240; // past here the coast falls away into the distance

let V: VillageData | null = null;
let nodes: Pt[] = [];
let adj: number[][] = [];
export const ids = {
  church: 0,
  street: [] as number[],
  beach: [] as number[],
  edge: [] as number[],
  moor: 0,
  dock: 0,
  wharf: 0,
  vendor: [] as number[],
  buyer: [] as number[],
  plaza: [] as number[],
  field: [] as number[][],
};
const pathCache = new Map<string, Pt[]>();

export const villageReady = () => V !== null;
export function setVillage(data: VillageData) {
  V = data;
  nodes = [];
  adj = [];
  pathCache.clear();
  planCache.clear();
  const add = (p: Pt) => {
    nodes.push(p);
    adj.push([]);
    return nodes.length - 1;
  };
  const link = (a: number, b: number) => {
    adj[a].push(b);
    adj[b].push(a);
  };
  data.doors.forEach((d) => add(d));
  ids.church = add(data.church);
  const K = data.streetX.filter((x) => x <= STREET_MAX_X).length;
  ids.street = [];
  ids.beach = [];
  ids.edge = [];
  for (let k = 0; k < K; k++) {
    ids.street.push(add(data.street[k]));
    ids.beach.push(add(data.beach[k]));
    ids.edge.push(add(data.edge[k]));
    link(ids.street[k], ids.beach[k]);
    link(ids.beach[k], ids.edge[k]);
    if (k > 0) {
      link(ids.street[k - 1], ids.street[k]);
      link(ids.beach[k - 1], ids.beach[k]);
    }
  }
  const nearestK = (xSvg: number) => Math.max(0, Math.min(K - 1, Math.round((xSvg + 160) / 40)));
  const svgX = (p: Pt) => (p.x / -p.z) * 1714 + 1200;
  const nearestStreetTo = (p: Pt) => ids.street[nearestK(svgX(p))];
  data.doors.forEach((d, i) => link(i, nearestStreetTo(d)));
  link(ids.church, nearestStreetTo(data.church));
  ids.dock = ids.edge[nearestK(DOCK_X)];
  // the wharf runs out from the landing; the boat is moored beside it
  ids.wharf = add(data.wharf);
  link(ids.wharf, ids.dock);
  ids.moor = add({ x: MOOR.x, y: 0, z: MOOR.z });
  link(ids.moor, ids.wharf);
  // the market: behind each stall's table and in front of it
  ids.vendor = [];
  ids.buyer = [];
  data.stalls.forEach((s) => {
    const v = add(s.vendor);
    const b = add(s.buyer);
    ids.vendor.push(v);
    ids.buyer.push(b);
    link(v, b);
    link(v, nearestStreetTo(s.vendor));
    link(b, nearestStreetTo(s.buyer));
  });
  // paved ground in front of the church
  ids.plaza = data.plaza.map((p) => {
    const n = add(p);
    link(n, nearestStreetTo(p));
    link(n, ids.church);
    return n;
  });
  // paths up the hill, each ending among the work spots of a field
  ids.field = data.fields.map((f) => f.work.map((w) => add(w)));
  ids.field.forEach((ws) => ws.forEach((a, i) => ws.forEach((b, j) => i < j && link(a, b))));
  data.paths.forEach((path) => {
    const pn = path.map((p) => add(p));
    pn.forEach((n, i) => i > 0 && link(pn[i - 1], n));
    link(pn[0], nearestStreetTo(path[0]));
    // the end of the path to the nearest field spot
    let best = -1;
    let bd = Infinity;
    ids.field.flat().forEach((fnode) => {
      const d = dist(nodes[fnode], path[path.length - 1]);
      if (d < bd) {
        bd = d;
        best = fnode;
      }
    });
    link(pn[pn.length - 1], best);
  });
}

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.z - b.z);

/** the shortest route between two places, as the points to walk through */
function route(from: number, to: number): Pt[] {
  const key = from + ">" + to;
  const hit = pathCache.get(key);
  if (hit) return hit;
  const n = nodes.length;
  const best = new Array(n).fill(Infinity);
  const prev = new Array(n).fill(-1);
  const done = new Array(n).fill(false);
  best[from] = 0;
  for (let i = 0; i < n; i++) {
    let u = -1;
    for (let j = 0; j < n; j++) if (!done[j] && (u < 0 || best[j] < best[u])) u = j;
    if (u < 0 || best[u] === Infinity) break;
    done[u] = true;
    for (const w of adj[u]) {
      const c = best[u] + dist(nodes[u], nodes[w]);
      if (c < best[w]) {
        best[w] = c;
        prev[w] = u;
      }
    }
  }
  const out: Pt[] = [];
  for (let u = to; u >= 0; u = prev[u]) out.push(nodes[u]);
  out.reverse();
  pathCache.set(key, out);
  return out;
}

// ── a day's legs ──────────────────────────────────────────────────────────────
interface Leg {
  t0: number;
  t1: number;
  kind: "stay" | "walk";
  hidden: boolean; // indoors, away from the picture, or aboard the boat
  node?: number; // where a stay is
  at?: Pt;
  pts?: Pt[];
  cum?: number[];
}

class Builder {
  legs: Leg[] = [];
  t = 0;
  node: number;
  constructor(node: number) {
    this.node = node;
  }
  /** stay put (out of sight or not) until the given time */
  stay(until: number, hidden: boolean) {
    if (until > this.t) {
      this.legs.push({ t0: this.t, t1: until, kind: "stay", hidden, node: this.node, at: nodes[this.node] });
      this.t = until;
    }
    return this;
  }
  /** walk to a place */
  go(dest: number, speed = WALK) {
    if (dest === this.node) return this;
    const pts = route(this.node, dest);
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + dist(pts[i - 1], pts[i]));
    const dur = cum[cum.length - 1] / speed;
    this.legs.push({ t0: this.t, t1: this.t + dur, kind: "walk", hidden: false, pts, cum });
    this.t += dur;
    this.node = dest;
    return this;
  }
  /** how long a walk to there would take */
  walkSecs(dest: number, speed = WALK) {
    const pts = route(this.node, dest);
    let len = 0;
    for (let i = 1; i < pts.length; i++) len += dist(pts[i - 1], pts[i]);
    return len / speed;
  }
}

export type Role = "fisherman" | "wife" | "commuter" | "elder" | "kid" | "stroller" | "sitter" | "vendor" | "buyer" | "farmer";
export interface Person {
  id: number;
  role: Role;
  home: number; // index of the house
  tint: number;
  dx?: number; // always a little to one side, so two who walk together are not on top of each other
  out?: number; // hours: when a commuter leaves…
  back?: number; // …and gets back
  stall?: number; // which stall a vendor keeps
  field?: number; // which field a farmer works
}
export const PEOPLE: Person[] = [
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

const H = 3600;
const nearestStreet = (home: number) => {
  // the street node closest to the house's door
  let bestK = 0;
  let bestD = Infinity;
  ids.street.forEach((id, k) => {
    const d = dist(nodes[id], nodes[home]);
    if (d < bestD) {
      bestD = d;
      bestK = k;
    }
  });
  return bestK;
};

/** wander about among some nodes until a given time, pausing now and then */
function wander(b: Builder, until: number, pool: number[], r: () => number, speed: number) {
  let guard = 0;
  while (b.t < until - 60 && guard++ < 80) {
    const dest = pool[Math.floor(r() * pool.length)];
    if (dest !== b.node && b.t + b.walkSecs(dest, speed) < until - 30) b.go(dest, speed);
    b.stay(Math.min(until, b.t + 15 + r() * 55), false);
  }
}

const planCache = new Map<string, Leg[]>();
function planFor(p: Person, day: number, dow: number): Leg[] {
  const key = `${day}:${p.id}`;
  const hit = planCache.get(key);
  if (hit) return hit;
  const sunday = dow === 0;
  const r = rng(day * 131 + p.id * 977 + 3);
  const jitter = (h: number, spread: number) => (h + (r() - 0.5) * spread) * H;
  const home = p.home;
  const b = new Builder(home);
  const sessions = dayPlan(day);
  const massFor = () => {
    // a walk to church, an hour inside, a walk home
    b.stay(jitter(8.6, 0.4) - b.walkSecs(ids.church), true).go(ids.church).stay(b.t + (60 + r() * 8) * 60, true).go(home);
  };

  if (p.role === "fisherman") {
    for (const s of sessions) {
      // down to the boat, aboard 20 s before it sets out; off it 20 s after it ties up,
      // then to the market with the catch, and home
      const there = b.walkSecs(ids.moor);
      b.stay(s.depart - BOARD_SECS - there, true).go(ids.moor).stay(s.home + BOARD_SECS, true);
      b.go(ids.vendor[0]).stay(b.t + (22 + r() * 8) * 60, false).go(home);
    }
  } else if (p.role === "wife") {
    for (const s of sessions) {
      // she is at the beach when the boat comes in, and goes with him to the market stall
      const there = b.walkSecs(ids.dock);
      b.stay(s.home - 360 - there, true).go(ids.dock).stay(s.home + BOARD_SECS + 0.5, false);
      b.go(ids.buyer[0]).stay(b.t + (22 + r() * 8) * 60, false).go(home);
    }
  } else if (p.role === "commuter") {
    if (sunday) massFor();
    else {
      const away = ids.street[0]; // off the left of the picture
      b.stay(jitter(p.out!, 0.5) - b.walkSecs(away), true).go(away).stay(jitter(p.back!, 0.8), true).go(home);
    }
  } else if (p.role === "elder") {
    if (sunday) massFor();
    else b.stay(jitter(17.5, 0.5), true).go(ids.church).stay(b.t + (30 + r() * 15) * 60, true).go(home);
  } else if (p.role === "kid") {
    const k = nearestStreet(home);
    const pool: number[] = [];
    for (let j = Math.max(0, k - 4); j <= Math.min(ids.beach.length - 1, k + 4); j++) pool.push(ids.beach[j]);
    if (sunday) massFor();
    b.stay(jitter(14.6, 0.8), true).go(pool[Math.floor(pool.length / 2)]);
    wander(b, jitter(17.7, 0.5), pool, r, 0.06);
    b.go(home);
  } else if (p.role === "stroller") {
    const k = nearestStreet(home);
    const pool: number[] = [];
    for (let j = Math.max(0, k - 7); j <= Math.min(ids.beach.length - 1, k + 7); j++) pool.push(ids.street[j]);
    // the two of them go together: both seeded from the first stroller's day
    const rr = rng(day * 131 + 9 * 977 + 3);
    const start = (18.5 + (rr() - 0.5) * 0.6) * H;
    b.stay(start - b.walkSecs(pool[Math.floor(pool.length / 2)]), true).go(pool[Math.floor(pool.length / 2)]);
    wander(b, start + 25 * 60, pool, rr, 0.07);
    b.go(home);
  } else if (p.role === "sitter") {
    // sits out in front of the house in the late afternoon
    b.stay(jitter(16.6, 0.6), true).stay(jitter(18.6, 0.6), false);
  } else if (p.role === "vendor") {
    // keeps a stall in the morning and again when the evening boat is in; not on Sunday mornings
    const spot = ids.vendor[p.stall!];
    if (sunday) massFor();
    else b.stay(jitter(6.8, 0.5) - b.walkSecs(spot), true).go(spot).stay(jitter(11.4, 0.5), false).go(home);
    b.stay(jitter(16.6, 0.5) - b.walkSecs(spot), true).go(spot).stay(jitter(19.6, 0.5), false).go(home);
  } else if (p.role === "buyer") {
    // comes down to the market a few minutes after each boat has come in
    if (sunday) massFor();
    const spot = ids.buyer[1 + (p.id % 2)];
    for (const s of sessions) {
      b.stay(s.home + (6 + r() * 10) * 60 - b.walkSecs(spot), true).go(spot).stay(b.t + (7 + r() * 8) * 60, false).go(home);
    }
  } else if (p.role === "farmer") {
    // up the hill path to the field, morning and afternoon
    const spots = ids.field[p.field!];
    if (sunday) massFor();
    else {
      const work: [number, number][] = [[7.0, 4.0], [15.0, 2.6]];
      for (const [at, hrs] of work) {
        b.stay(jitter(at, 0.5) - b.walkSecs(spots[0]), true).go(spots[0]);
        wander(b, b.t + (hrs + (r() - 0.5) * 0.6) * H, spots, r, 0.04);
        b.go(home);
      }
    }
  }
  b.stay(86400, true); // indoors for the night
  planCache.set(key, b.legs);
  if (planCache.size > 120) planCache.delete(planCache.keys().next().value as string);
  return b.legs;
}

export interface PersonState {
  id: number;
  visible: boolean;
  x: number;
  y: number;
  z: number;
  heading: number; // about the vertical, as for boats
  moving: boolean;
  tint: number;
  /** while out of sight: which place they are in (a house's index, the church, or -1) */
  indoors: number;
}

function stateOf(p: Person, L: number, day: number, dow: number): PersonState {
  const legs = planFor(p, day, dow);
  let leg = legs[legs.length - 1];
  for (const g of legs) {
    if (L < g.t1) {
      leg = g;
      break;
    }
  }
  if (leg.kind === "stay") {
    const at = leg.at!;
    return {
      id: p.id, visible: !leg.hidden, x: at.x + (p.dx ?? 0), y: at.y, z: at.z, heading: 0, moving: false, tint: p.tint,
      indoors: leg.hidden ? leg.node! : -1,
    };
  }
  const u = Math.min(1, Math.max(0, (L - leg.t0) / (leg.t1 - leg.t0)));
  const total = leg.cum![leg.cum!.length - 1];
  const s = u * total;
  let i = 1;
  while (i < leg.cum!.length - 1 && leg.cum![i] < s) i++;
  const a = leg.pts![i - 1];
  const bpt = leg.pts![i];
  const seg = leg.cum![i] - leg.cum![i - 1] || 1;
  const f = Math.min(1, Math.max(0, (s - leg.cum![i - 1]) / seg));
  return {
    id: p.id,
    visible: true,
    x: a.x + (bpt.x - a.x) * f + (p.dx ?? 0),
    y: a.y + (bpt.y - a.y) * f,
    z: a.z + (bpt.z - a.z) * f,
    heading: Math.atan2(-(bpt.z - a.z), bpt.x - a.x),
    moving: true,
    tint: p.tint,
    indoors: -1,
  };
}

/** everyone, at this moment */
export function peopleAt(now: Now): PersonState[] {
  if (!V) return [];
  return PEOPLE.map((p) => stateOf(p, now.L, now.day, now.dow));
}

// ── lights in the windows ─────────────────────────────────────────────────────
// A house's windows are lit while someone is at home and awake. People wake and go
// to bed at times of their own; the fisherman's house is up before he sets out.
// Houses with nobody in the simulation get a lit evening of their own, so the
// village is not half dark. The church is lit while anyone is inside it.
export const HOUSES = 22; // the church is index 22
export function windowLights(now: Now, states: PersonState[]): number[] {
  const hour = now.L / H;
  const lit = new Array(HOUSES + 1).fill(0);
  const sessions = dayPlan(now.day);
  const byId: Record<number, PersonState> = {};
  states.forEach((s) => (byId[s.id] = s));
  for (let h = 0; h < HOUSES; h++) {
    const r = rng(now.day * 53 + h * 7919 + 11);
    let wake = 5.3 + r() * 1.1;
    const bed = 21.2 + r() * 2.4;
    const residents = PEOPLE.filter((p) => p.home === h);
    if (residents.some((p) => p.role === "fisherman")) wake = Math.min(wake, sessions[0].depart / H - 0.8);
    if (residents.some((p) => p.role === "vendor" || p.role === "farmer")) wake = Math.min(wake, 5.6);
    const awake = hour >= wake && hour < bed;
    const occupied = residents.length ? residents.some((p) => byId[p.id]?.indoors === h) : true;
    lit[h] = awake && occupied ? 1 : 0;
  }
  lit[HOUSES] = states.some((s) => s.indoors === ids.church) ? 1 : 0;
  return lit;
}
