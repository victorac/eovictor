// The village's people, as pure functions of the viewer's local time (see world.ts).
//
// Every person has a home (one of the village's houses) and a day: asleep and
// indoors at night, then whatever their kind of person does. Where they are at
// any moment is read off their day's list of legs, built from the local date,
// so a reload carries on where the day is. People walk along a path network made
// from the real house doors, the church door, the street just inland of the
// sand, the beach and the water's edge (art/build_town.py writes it to
// public/scene/village.json).
//
// The fisherman is one of them: he lives in a house, walks down to the boat
// before he sets out, and walks home when he ties up; his wife meets the boat.

import { DOCK_X, MOOR, BOARD_SECS, dayPlan, rng, type Now } from "./world";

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
}

// ── the path network ──────────────────────────────────────────────────────────
const WALK = 0.09; // world units per second: a village pace, slow enough to watch
const STREET_MAX_X = 1240; // past here the coast falls away into the distance

let V: VillageData | null = null;
let nodes: Pt[] = [];
let adj: number[][] = [];
let ids = { church: 0, street: [] as number[], beach: [] as number[], edge: [] as number[], moor: 0, dock: 0 };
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
  data.doors.forEach((d, i) => link(i, ids.street[nearestK(svgX(d))]));
  link(ids.church, ids.street[nearestK(svgX(data.church))]);
  ids.dock = ids.edge[nearestK(DOCK_X)];
  ids.moor = add({ x: MOOR.x, y: 0, z: MOOR.z });
  link(ids.moor, ids.dock);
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
  at?: Pt; // where a stay is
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
      this.legs.push({ t0: this.t, t1: until, kind: "stay", hidden, at: nodes[this.node] });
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

export type Role = "fisherman" | "wife" | "commuter" | "elder" | "kid" | "stroller" | "sitter";
export interface Person {
  id: number;
  role: Role;
  home: number; // index of the house
  tint: number;
  dx?: number; // always a little to one side, so two who walk together are not on top of each other
  out?: number; // hours: when a commuter leaves…
  back?: number; // …and gets back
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
  const massFor = () => {
    // a walk to church, an hour inside, a walk home
    b.stay(jitter(8.6, 0.4) - b.walkSecs(ids.church), true).go(ids.church).stay(b.t + (60 + r() * 8) * 60, true).go(home);
  };

  if (p.role === "fisherman" || p.role === "wife") {
    const sessions = dayPlan(day);
    for (const s of sessions) {
      if (p.role === "fisherman") {
        // down to the boat, aboard 20 s before it sets out; off it 20 s after it ties up, and home
        const there = b.node === home ? b.walkSecs(ids.moor) : 0;
        b.stay(s.depart - BOARD_SECS - there, true).go(ids.moor).stay(s.home + BOARD_SECS, true).go(home);
      } else {
        // she is at the beach when the boat comes in, and walks home with him
        const there = b.walkSecs(ids.dock);
        b.stay(s.home - 360 - there, true).go(ids.dock).stay(s.home + BOARD_SECS + 0.5, false).go(home);
      }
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
  }
  b.stay(86400, true); // indoors for the night
  planCache.set(key, b.legs);
  if (planCache.size > 60) planCache.delete(planCache.keys().next().value as string);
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
    return { id: p.id, visible: !leg.hidden, x: at.x + (p.dx ?? 0), y: at.y, z: at.z, heading: 0, moving: false, tint: p.tint };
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
  };
}

/** everyone, at this moment */
export function peopleAt(now: Now): PersonState[] {
  if (!V) return [];
  return PEOPLE.map((p) => stateOf(p, now.L, now.day, now.dow));
}
