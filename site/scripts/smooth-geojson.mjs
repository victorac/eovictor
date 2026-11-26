/**
 * Simplify + smooth water and green GeoJSON for the city map.
 * Douglas-Peucker reduces vertex count first; Chaikin then rounds the corners.
 * Net result: fewer vertices than the original, but visually smoother.
 *
 * Usage:  node scripts/smooth-geojson.mjs
 * Reads the raw GeoJSON in data/ and writes the smoothed files the map loads
 * into public/data/.
 */

import { readFileSync, writeFileSync } from "fs";
import { createRequire } from "module";

const require = createRequire(import.meta.url);
const rewind = require("@mapbox/geojson-rewind");

const SRC_DIR = new URL("../data/", import.meta.url);
const OUT_DIR = new URL("../public/data/", import.meta.url);

const FILES = [
  { src: "sp-water.geojson",   out: "sp-water-smooth.json",     tol: 0.0003, chaikin: 2, minRingPts: 6 },
  { src: "sp-green.geojson",     out: "sp-green-smooth.json",     tol: 0.001,  chaikin: 2, minRingPts: 6 },
  { src: "sp-highlight.geojson", out: "sp-highlight-smooth.json", tol: 0,      chaikin: 2, minRingPts: 4 },
];

// Douglas-Peucker line simplification
function dpSimplify(pts, tol) {
  if (pts.length <= 2) return pts;
  const [x1, y1] = pts[0], [x2, y2] = pts[pts.length - 1];
  const dx = x2 - x1, dy = y2 - y1, len = Math.sqrt(dx * dx + dy * dy);
  let maxDist = 0, maxIdx = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const [px, py] = pts[i];
    const dist = len === 0
      ? Math.sqrt((px - x1) ** 2 + (py - y1) ** 2)
      : Math.abs(dy * px - dx * py + x2 * y1 - y2 * x1) / len;
    if (dist > maxDist) { maxDist = dist; maxIdx = i; }
  }
  if (maxDist > tol) {
    const l = dpSimplify(pts.slice(0, maxIdx + 1), tol);
    const r = dpSimplify(pts.slice(maxIdx), tol);
    return [...l.slice(0, -1), ...r];
  }
  return [pts[0], pts[pts.length - 1]];
}

function simplifyRing(ring, tol) {
  if (tol <= 0) return ring;
  const s = dpSimplify(ring, tol);
  // keep ring closed and require at least 4 pts (3 unique + close)
  if (s.length < 4) return ring;
  return s[0].toString() === s[s.length - 1].toString() ? s : [...s, s[0]];
}

// Chaikin corner-cutting
function chaikin(ring, iter) {
  for (let n = 0; n < iter; n++) {
    const out = [];
    for (let i = 0; i < ring.length - 1; i++) {
      const [x0, y0] = ring[i], [x1, y1] = ring[i + 1];
      out.push([0.75 * x0 + 0.25 * x1, 0.75 * y0 + 0.25 * y1]);
      out.push([0.25 * x0 + 0.75 * x1, 0.25 * y0 + 0.75 * y1]);
    }
    out.push(out[0]);
    ring = out;
  }
  return ring;
}

function processRing(ring, tol, iter, minPts) {
  const s = simplifyRing(ring, tol);
  if (s.length < minPts) return null; // drop tiny ring
  return chaikin(s, iter);
}

function processGeom(g, tol, iter, minPts) {
  if (g.type === "Polygon") {
    const coords = g.coordinates.map((r) => processRing(r, tol, iter, minPts)).filter(Boolean);
    return coords.length ? { ...g, coordinates: coords } : null;
  }
  if (g.type === "MultiPolygon") {
    const coords = g.coordinates
      .map((p) => p.map((r) => processRing(r, tol, iter, minPts)).filter(Boolean))
      .filter((p) => p.length);
    return coords.length ? { ...g, coordinates: coords } : null;
  }
  return g;
}

function processFC(fc, tol, iter, minPts) {
  const features = fc.features
    .map((f) => {
      const geom = processGeom(f.geometry, tol, iter, minPts);
      return geom ? { ...f, geometry: geom } : null;
    })
    .filter(Boolean);
  return { ...fc, features };
}

for (const { src, out, tol, chaikin: iter, minRingPts } of FILES) {
  const inPath  = new URL(src, SRC_DIR);
  const outPath = new URL(out, OUT_DIR);

  const raw = JSON.parse(readFileSync(inPath, "utf8"));
  const processed = processFC(rewind(raw, true), tol, iter, minRingPts);

  const inSize  = Buffer.byteLength(readFileSync(inPath)) / 1024;
  const outJSON = JSON.stringify(processed);
  writeFileSync(outPath, outJSON);
  const outSize = Buffer.byteLength(outJSON) / 1024;

  console.log(
    `✓  ${src} → ${out}  ` +
    `(tol=${tol}, chaikin=${iter}, ` +
    `${processed.features.length} features, ` +
    `${inSize.toFixed(0)} KB → ${outSize.toFixed(0)} KB)`
  );
}
