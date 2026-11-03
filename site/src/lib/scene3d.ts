// The coastal backdrop as a real-time 3D scene: models made in Blender
// (art/build_town.py → art/town.blend → public/scene/town.glb), drawn with three.js.
//
// The scene is built from the same numbers as the drawn scenery it replaces
// (Scenery.astro's SVG), and the camera reproduces that drawing's view: the
// 2400x300 picture, sliced and anchored at the bottom. So the coast, church,
// island and boats sit where they were drawn, but it is a real 3D scene.
//
// Everything is recoloured from the theme variables, so day and night work as
// they do for the rest of the page. The sun/moon arc, the light direction and
// the sea follow the clock.

import {
  Color,
  DirectionalLight,
  DoubleSide,
  Group,
  HemisphereLight,
  Material,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Object3D,
  PerspectiveCamera,
  PlaneGeometry,
  BufferAttribute,
  BufferGeometry,
  PointLight,
  Scene,
  ShaderMaterial,
  Vector4,
  WebGLRenderer,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { arcOf } from "./sky";

// shared with art/build_town.py
const F = 1714; // focal length, in drawing pixels
const EYE = 0.75; // camera height above the water
const VB_W = 2400;
const VB_H = 300;
const HORIZON = 172; // the drawing's horizon row

// ── waves: used by the sea shader and, in JS, to rock the boats ─────────────
const amp = (z: number) => 0.014 / (1 + Math.max(-z, 1) * 0.02);
const wave = (x: number, z: number, t: number) =>
  amp(z) *
  (0.55 * Math.sin(2.2 * x + 0.9 * t + 0.5 * z) +
    0.4 * Math.sin(1.3 * z - 0.7 * t + 0.8 * x) +
    0.25 * Math.sin(4.1 * x + 1.7 * t - 1.1 * z));

const SEA_VERT = /* glsl */ `
  uniform float uTime;
  varying vec3 vWorld;
  float wave(float x, float z, float t) {
    float a = 0.014 / (1.0 + max(-z, 1.0) * 0.02);
    return a * (0.55 * sin(2.2 * x + 0.9 * t + 0.5 * z)
              + 0.4 * sin(1.3 * z - 0.7 * t + 0.8 * x)
              + 0.25 * sin(4.1 * x + 1.7 * t - 1.1 * z));
  }
  void main() {
    vec3 p = position;
    p.y += wave(p.x, p.z, uTime);
    vWorld = (modelMatrix * vec4(p, 1.0)).xyz;
    gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
  }
`;

const SEA_FRAG = /* glsl */ `
  uniform vec3 uSea, uLine, uHaze, uFoam, uSchoolCol;
  uniform vec4 uSchool[3];  // x, y (drawing units), heading, size
  uniform vec4 uSchoolB[3]; // fish count, radius, how visible it is (0-1), seed
  uniform float uTime, uAA, uCamX;
  varying vec3 vWorld;
  const float F = ${F}.0;
  const float EYE = ${EYE};
  const float HZ = ${HORIZON}.0;

  float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

  void main() {
    // where this bit of water is on the original drawing (a 2400 x 300 view)
    float d = max(-vWorld.z, 0.5);
    float sx = (vWorld.x - uCamX) / d * F + 1200.0;
    float sy = HZ + F * EYE / d;

    // flat water, a little hazier toward the horizon
    vec3 col = mix(uSea, uHaze, smoothstep(60.0, 1300.0, d) * 0.2);

    // schools of fish swimming under the surface: dim shapes seen through the
    // water, a swarm that drifts and turns together and swirls within itself
    float fishAmt = 0.0;
    for (int i = 0; i < 3; i++) {
      vec4 S = uSchool[i];
      vec4 B = uSchoolB[i];
      float R = B.y * S.w;
      vec2 q = vec2(sx, sy) - S.xy;
      if (B.z > 0.01 && dot(q, q) < R * R * 1.5) {
        vec2 dir = vec2(cos(S.z), sin(S.z));
        vec2 lq = vec2(dot(q, dir), dot(q, vec2(-dir.y, dir.x))); // along, across the heading
        // a faint shadow under the whole school holds it together
        vec2 sh = vec2(lq.x / (1.1 * R), lq.y / (0.4 * R));
        fishAmt = max(fishAmt, B.z * 0.22 * (1.0 - smoothstep(0.5, 1.0, length(sh))));
        for (int k = 0; k < 26; k++) {
          if (float(k) >= B.x) break;
          float fk = float(k);
          float a = h21(vec2(fk, B.w)), b = h21(vec2(fk + 7.0, B.w)), c = h21(vec2(fk + 13.0, B.w));
          // where this fish keeps station in the school, and how it weaves about it
          float rr = sqrt(a), th = b * 6.2832;
          vec2 pos = vec2(cos(th) * 0.95 * R, sin(th) * 0.3 * R) * rr; // packed into a flat oval, denser in the middle
          pos += R * vec2(0.12 * sin(uTime * 0.8 + c * 6.2832 + fk), 0.03 * cos(uTime * 1.0 + a * 6.2832)); // they shuffle along the heading, hardly across it
          vec2 dq = lq - pos;
          float len = (6.0 + 3.0 * c) * S.w;
          dq.y += sin(dq.x * 0.8 - uTime * 9.0 + fk * 2.0) * 0.45 * S.w; // a flick of the tail
          float e = length(vec2(dq.x / len, dq.y / (2.1 * S.w)));
          // the deeper ones are fainter
          fishAmt = max(fishAmt, B.z * (1.0 - smoothstep(0.8, 1.0, e)) * (0.5 + 0.4 * b));
        }
      }
    }
    col = mix(col, uSchoolCol, fishAmt * 0.85);

    // the drawn waves: short wavy strokes. Each cell of the drawing keeps
    // giving birth to them: one fades in, drifts a little and fades out, and
    // the next one appears somewhere else in the cell, with its own length and
    // phase
    float rowH = 30.0, cellW = 260.0;
    vec2 id = vec2(floor(sx / cellW), floor((sy - HZ) / rowH));
    float life = 7.0 + 10.0 * h21(id + 3.7);      // seconds, per cell: they never beat together
    float tt = uTime / life + h21(id + 9.1) * 10.0;
    float epoch = floor(tt);
    float age = fract(tt);
    vec2 ie = id + vec2(epoch * 37.1, epoch * 11.7);
    float r1 = h21(ie), r2 = h21(ie + 17.3), r3 = h21(ie + 41.7), r4 = h21(ie + 5.9);
    if (r1 > 0.8 && sy > HZ + 5.0) {
      float near = smoothstep(0.0, 90.0, sy - HZ);
      float env = sin(3.14159 * age);
      env *= env;
      // it swells as it rises, and shrinks as it dies away
      // most are small, a few are big
      float size = mix(0.4, 1.8, r2 * r2 * r2);
      float len = mix(20.0, 70.0, near) * size * (0.55 + 0.45 * env);
      // and rolls along, toward the viewer
      float cx = (id.x + 0.5) * cellW + (r3 - 0.5) * (cellW - len - 24.0) + (age - 0.5) * 14.0;
      float cy = HZ + (id.y + 0.25 + 0.3 * r4) * rowH + (age - 0.5) * 10.0;
      float lx = sx - cx;
      float u = clamp(lx / (len * 0.5), -1.0, 1.0);
      // the crest bulges up in the middle, with a little ripple along it
      float arch = mix(1.0, 3.2, near) * (0.5 + 0.5 * size) * (0.4 + 0.6 * env) * (1.0 - u * u);
      float crestY = cy - arch + 0.5 * sin(lx * 0.2 + uTime * 0.6 + r2 * 6.2832);
      float w = max(1.0, uAA * 0.8);
      float ends = 1.0 - smoothstep(len * 0.5 - 4.0, len * 0.5, abs(lx));
      float crest = (1.0 - smoothstep(w - uAA, w + uAA, abs(sy - crestY))) * ends;
      // the trough behind it: a fainter, shorter line just below
      float troughY = crestY + 3.5 + 1.5 * near;
      float trough = (1.0 - smoothstep(w - uAA, w + uAA, abs(sy - troughY)))
                   * (1.0 - smoothstep(len * 0.3, len * 0.4, abs(lx)));
      col = mix(col, uLine, trough * 0.5 * env);
      col = mix(col, uLine, crest * env);
      // a touch of foam along the top of the crest, when it is at its height
      col = mix(col, uFoam, crest * 0.3 * smoothstep(0.35, 0.9, env) * (1.0 - abs(u)));
    }

    // the crisp horizon
    col = mix(col, uLine, 1.0 - smoothstep(173.0, 173.5, sy));

    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }
`;

// ── palette from the theme variables ────────────────────────────────────────
type Palette = Record<string, Color>;
const mix = (a: Color, b: Color, t: number) => a.clone().lerp(b, t);

function readPalette(): Palette {
  const cs = getComputedStyle(document.documentElement);
  const v = (n: string) => new Color(cs.getPropertyValue(n).trim() || "#888888");
  const dark = document.documentElement.dataset.theme === "dark";
  const wall = v("--wall"), warm = v("--warm"), cool = v("--cool"), hot = v("--hot");
  const front = v("--hill-front"), ink = v("--ink"), bg = v("--bg");
  const trim = dark ? mix(cool, bg, 0.55) : mix(cool, ink, 0.28);
  return {
    sand: mix(wall, warm, 0.3),
    hill_front: front,
    hill_near: v("--hill-near"),
    hill_far: v("--hill-far"),
    sea: v("--sea"),
    sea_line: v("--sea-line"),
    haze: v("--sky"),
    wall,
    wall_warm: mix(wall, warm, 0.26),
    wall_cool: mix(wall, cool, 0.26),
    wall_rose: mix(wall, hot, 0.26),
    roof: v("--roof"),
    window: v("--window"),
    trim_1: trim,
    trim_2: mix(front, ink, 0.3),
    trim_3: mix(warm, ink, 0.2),
    foliage: mix(front, cool, 0.22),
    foliage_dark: mix(front, ink, 0.2),
    foliage_warm: mix(front, warm, 0.22),
    // dark by day (ink is dark); at night ink is pale, so use very little of it
    wood: dark ? mix(front, ink, 0.16) : mix(front, ink, 0.62),
    palm: mix(mix(front, cool, 0.35), ink, 0.08),
    hull: dark ? mix(cool, bg, 0.45) : mix(cool, ink, 0.22),
    trim: dark ? mix(cool, bg, 0.45) : wall,
    sail: v("--boat"),
    lantern: warm,
    skin: new Color(dark ? "#8a6a56" : "#b8876a"),
    shirt: hot,
    straw: mix(warm, wall, 0.5),
    motor: mix(ink, wall, 0.3),
    foam: dark ? mix(v("--sea"), ink, 0.4) : wall,
    cloud_top: dark ? mix(v("--sky"), ink, 0.08) : mix(wall, new Color(1, 1, 1), 0.75),
    cloud_bot: dark ? mix(bg, v("--sky"), 0.45) : mix(v("--sky"), v("--sea-line"), 0.55),
    school: dark ? mix(v("--sea"), bg, 0.7) : mix(v("--sea"), ink, 0.42),
  };
}

const UNLIT = new Set(["window", "lantern"]); // glowing, not shaded
const BOTH_SIDES = new Set(["palm", "hull", "wood", "trim", "sail", "foam"]);
const baseName = (n: string) => n.replace(/\.\d+$/, "");

export interface SceneHandle {
  /** start/stop drawing (the page hides the backdrop on other views) */
  setActive(on: boolean): void;
  dispose(): void;
}

export async function mountScene(canvas: HTMLCanvasElement): Promise<SceneHandle> {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: "low-power" });
  renderer.setClearColor(0x000000, 0);
  const scene = new Scene();
  const camera = new PerspectiveCamera(30, 2, 0.5, 3000);

  // lights
  const hemi = new HemisphereLight(0xffffff, 0xffffff, 1);
  const sun = new DirectionalLight(0xffffff, 1);
  scene.add(hemi, sun, sun.target);
  const lantern = new PointLight(0xe3b567, 0, 3.5, 2);
  scene.add(lantern);

  // the sea: a grid fanned out from the camera, fine up close, coarse far away
  const COLS = 120, ROWS = 80;
  const pos = new Float32Array((COLS + 1) * (ROWS + 1) * 3);
  const idx: number[] = [];
  for (let j = 0; j <= ROWS; j++) {
    const d = 1.5 * Math.pow(1500 / 1.5, j / ROWS);
    for (let i = 0; i <= COLS; i++) {
      const x = -500 + (i * (VB_W + 1000)) / COLS; // drawing columns, well past both sides
      const k = (j * (COLS + 1) + i) * 3;
      pos[k] = ((x - VB_W / 2) * d) / F;
      pos[k + 1] = 0;
      pos[k + 2] = -d;
    }
  }
  for (let j = 0; j < ROWS; j++) {
    for (let i = 0; i < COLS; i++) {
      const a = j * (COLS + 1) + i, b = a + 1, c = a + COLS + 1, e = c + 1;
      idx.push(a, b, c, b, e, c);
    }
  }
  const seaGeo = new PlaneGeometry(1, 1);
  seaGeo.setAttribute("position", new BufferAttribute(pos, 3));
  seaGeo.setIndex(idx);
  seaGeo.deleteAttribute("normal");
  seaGeo.deleteAttribute("uv");
  const seaMat = new ShaderMaterial({
    vertexShader: SEA_VERT,
    fragmentShader: SEA_FRAG,
    uniforms: {
      uTime: { value: 0 },
      uSea: { value: new Color() },
      uLine: { value: new Color() },
      uHaze: { value: new Color() },
      uFoam: { value: new Color() },
      uSchoolCol: { value: new Color() },
      uSchool: { value: [new Vector4(), new Vector4(), new Vector4()] },
      uSchoolB: { value: [new Vector4(), new Vector4(), new Vector4()] },
      uAA: { value: 1 },
      uCamX: { value: 0 },
    },
  });
  const sea = new Mesh(seaGeo, seaMat);
  sea.frustumCulled = false;
  scene.add(sea);

  // models
  const gltf = await new GLTFLoader().loadAsync("/scene/town.glb");
  const world = gltf.scene as Group;
  scene.add(world);

  const mats = new Map<string, Material>();
  const forestMats: MeshLambertMaterial[] = [];
  world.traverse((o: Object3D) => {
    const m = o as Mesh;
    if (!m.isMesh) return;
    const list = (Array.isArray(m.material) ? m.material : [m.material]).map((old) => {
      const name = baseName(old.name);
      let mat = mats.get(name);
      if (!mat) {
        mat = UNLIT.has(name) ? new MeshBasicMaterial() : new MeshLambertMaterial();
        mat.name = name;
        if (BOTH_SIDES.has(name)) mat.side = DoubleSide;
        if (name === "foam") mat.transparent = true;
        mats.set(name, mat);
      }
      return mat;
    });
    m.material = Array.isArray(m.material) ? list : list[0];
    if (m.name === "Forest") list.forEach((x) => forestMats.push(x as MeshLambertMaterial));
  });
  const foamMat = mats.get("foam") as MeshLambertMaterial | undefined;

  // the forest sways a little in the wind
  const windTime = { value: 0 };
  for (const mat of forestMats) {
    mat.onBeforeCompile = (s) => {
      s.uniforms.uWind = windTime;
      s.vertexShader = "uniform float uWind;\n" + s.vertexShader.replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
         transformed.x += 0.012 * sin(uWind * 1.1 + position.x * 7.0 + position.y * 3.0);`,
      );
    };
  }

  const palms = world.children.filter((c) => c.name.startsWith("Palm_"));
  const palmBase = palms.map((p) => p.rotation.clone());
  const boats = ["Canoe", "CanoeFar", "FarSail"].map((n) => world.getObjectByName(n)).filter(Boolean) as Object3D[];
  boats.forEach((b, i) => {
    scene.attach(b);
    b.position.y += [0.04, 0.03, 0.1][i] ?? 0.03; // ride a little high, so the waves never swallow the hull (the sailboat's hull hangs below its origin)
  });
  const boatBase = boats.map((b) => ({ p: b.position.clone(), r: b.rotation.clone() }));

  // ── the fisherman ────────────────────────────────────────────────────────
  // He motors along, stops, lifts the net, casts it toward the viewer so its
  // floats land on the water, waits, hauls it in, and turns round at either end
  // of his patch. His arms and net are separate parts of the model, authored in
  // the canoe's own space, so they simply ride along with the boat.
  const fisherBody = world.getObjectByName("Fisher");
  const armR = world.getObjectByName("ArmR");
  const armL = world.getObjectByName("ArmL");
  const netObj = world.getObjectByName("Net");
  const canoe = boats[0];
  if (canoe) {
    [fisherBody, armR, armL].forEach((o) => o && canoe.add(o));
    canoe.rotation.order = "XZY"; // tilt with the water first, then turn about the boat's own upright
  }
  if (netObj) {
    scene.add(netObj);
    netObj.visible = false;
  }
  type Phase = "motor" | "turn" | "ready" | "cast" | "wait" | "haul";
  const fs = { phase: "motor" as Phase, since: 0, until: 12, fx: 0, dir: 1, heading: 0, last: 0, armR: -0.85, armL: -0.1, lean: 0 };
  const FX_MIN = -2.4, FX_MAX = 3.2; // his patch, in world units either side of where the canoe starts
  const NET_SIDE = 1.1; // how far toward the viewer the net lands
  const go = (phase: Phase, t: number, dur: number) => {
    fs.phase = phase;
    fs.since = t;
    fs.until = dur;
  };
  const stepFisher = (t: number) => {
    const dt = Math.min(0.1, Math.max(0, t - fs.last));
    fs.last = t;
    const age = t - fs.since;
    let tR = -0.85 + Math.sin(t * 2.3) * 0.03; // right hand back on the engine
    let tL = -0.1;
    let tLean = 0;
    switch (fs.phase) {
      case "motor": {
        const ease = Math.max(0, Math.min(1, age / 2.5, (fs.until - age) / 2.5));
        fs.fx += fs.dir * 0.055 * ease * dt;
        if (age >= fs.until) {
          const atEnd = (fs.dir > 0 && fs.fx > FX_MAX) || (fs.dir < 0 && fs.fx < FX_MIN);
          go(atEnd ? "turn" : "ready", t, atEnd ? 4 : 1.8);
        }
        break;
      }
      case "turn": {
        const target = fs.dir > 0 ? Math.PI : 0;
        const u = Math.min(1, age / fs.until);
        fs.heading = (fs.dir > 0 ? 0 : Math.PI) + (target - (fs.dir > 0 ? 0 : Math.PI)) * (u * u * (3 - 2 * u));
        if (u >= 1) {
          fs.dir = -fs.dir;
          go("motor", t, 9 + Math.random() * 5);
        }
        break;
      }
      case "ready": // lifts the net
        tR = tL = 0.7;
        tLean = -0.08;
        if (age >= fs.until) go("cast", t, 1.4);
        break;
      case "cast": // winds up, then throws
        if (age < 0.5) {
          tR = tL = -0.6;
          tLean = -0.15;
        } else {
          tR = tL = 2.1;
          tLean = 0.22;
        }
        if (age >= fs.until) go("wait", t, 8 + Math.random() * 5);
        break;
      case "wait":
        tR = 0.25 + Math.sin(t * 0.9) * 0.05;
        tL = 0.1;
        if (age >= fs.until) go("haul", t, 6);
        break;
      case "haul": // hand over hand
        tR = 0.75 + 0.5 * Math.sin(t * 4);
        tL = 0.75 - 0.5 * Math.sin(t * 4);
        tLean = 0.1 * Math.sin(t * 4);
        if (age >= fs.until) go("motor", t, 14 + Math.random() * 12);
        break;
    }
    // arms and body follow their targets smoothly
    const k = Math.min(1, dt * 7);
    fs.armR += (tR - fs.armR) * k;
    fs.armL += (tL - fs.armL) * k;
    fs.lean += (tLean - fs.lean) * k;
    if (armR) armR.rotation.z = fs.armR;
    if (armL) armL.rotation.z = fs.armL;
    if (fisherBody) fisherBody.rotation.z = fs.lean;
  };
  // the net's floats, on the water beside the boat
  const placeNet = (t: number, bx: number, by: number, bz: number) => {
    if (!netObj) return;
    const age = t - fs.since;
    const show = fs.phase === "cast" ? age > 0.5 : fs.phase === "wait" || fs.phase === "haul";
    netObj.visible = show;
    if (!show) return;
    let x = bx + 0.05, z = bz, y = 0, r = 0.2;
    if (fs.phase === "cast") {
      const u = Math.min(1, (age - 0.5) / 0.9);
      z = bz + NET_SIDE * Math.pow(u, 0.8);
      y = by + 0.25 + (wave(x, z, t) - by - 0.25) * u + 0.3 * Math.sin(Math.PI * u);
      r = 0.04 + 0.16 * u;
    } else if (fs.phase === "wait") {
      z = bz + NET_SIDE;
      y = wave(x, z, t) + 0.006;
      r = 0.2 + 0.012 * Math.sin(t * 1.5);
    } else {
      const u = Math.min(1, age / fs.until);
      z = bz + NET_SIDE * (1 - u * 0.9);
      y = wave(x, z, t) + 0.006 + 0.05 * u * Math.sin(u * 10);
      r = 0.2 * (1 - 0.75 * u);
    }
    netObj.position.set(x, y, z);
    netObj.scale.set(r, r, r);
  };

  // a soft reflection under the foreground canoe: a flat patch that is moved
  // with the boat itself, so the two can never disagree
  const reflMat = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uTime: seaMat.uniforms.uTime, uColor: { value: new Color() } },
    vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `
      varying vec2 vUv;
      uniform vec3 uColor;
      uniform float uTime;
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float g = 0.5 + 0.5 * sin(p.x * 9.0 + uTime * 0.9 + sin(p.y * 5.0) * 2.0);
        float a = (1.0 - smoothstep(0.5, 1.0, length(p))) * 0.8 * smoothstep(0.05, 0.55, g);
        gl_FragColor = vec4(uColor, a);
        #include <colorspace_fragment>
      }`,
  });
  const refl = new Mesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), reflMat);
  refl.scale.set(1.3, 1, 0.9);
  scene.add(refl);

  // gulls: the drawing's little "m" shape, two curved wings that flap as they
  // drift across. One ribbon each; its points are bent every frame.
  const gullMat = new MeshBasicMaterial({ side: DoubleSide, transparent: true, opacity: 0.55 });
  const GULL_N = 10; // segments per wing
  const gullIndex: number[] = [];
  for (let i = 0; i < GULL_N * 2; i++) {
    const a = i * 2;
    gullIndex.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  const bendGull = (geo: BufferGeometry, flap: number) => {
    const pos = geo.attributes.position as BufferAttribute;
    for (let i = 0; i <= GULL_N * 2; i++) {
      const x = (i / GULL_N - 1) * 0.7; // -0.7 … 0.7: tip to tip
      const u = Math.abs(x) / 0.7;
      // each wing arcs up and out and then dips at the tip; flap swings it
      const y = (0.12 + 0.18 * flap) * Math.sin(Math.PI * u * 0.9) - 0.1 * flap * u * u;
      const th = 0.03 + 0.03 * (1 - u);
      pos.setXYZ(i * 2, x, y + th, 0);
      pos.setXYZ(i * 2 + 1, x, y - th, 0);
    }
    pos.needsUpdate = true;
  };
  const gulls = [
    { x: 15.8, y: 5.6, z: -90, speed: 0.5 },
    { x: 19.4, y: 6.6, z: -95, speed: 0.42 },
    { x: -8, y: 4.9, z: -100, speed: 0.55 },
  ].map((s, i) => {
    const geo = new BufferGeometry();
    geo.setAttribute("position", new BufferAttribute(new Float32Array((GULL_N * 2 + 1) * 2 * 3), 3));
    geo.setIndex(gullIndex);
    bendGull(geo, 0);
    const g = new Mesh(geo, gullMat);
    g.frustumCulled = false;
    scene.add(g);
    return { ...s, g, geo, i };
  });

  // ── clouds: soft, indistinct masses ────────────────────────────────────────
  // Each is a sheet facing the camera, far off, painted in a shader from layers
  // of noise under a loose oval: no outline at all, just thicker and thinner
  // haze, lit a little from above where it thins out. The noise slowly drifts,
  // so the shapes shift and come apart as they cross.
  const cloudColors = { uTop: { value: new Color() }, uBot: { value: new Color() } };
  const CLOUD_FRAG = /* glsl */ `
    varying vec2 vUv;
    uniform float uSeed, uAspect, uTime;
    uniform vec3 uTop, uBot;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7)) + uSeed) * 43758.5453); }
    float vn(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
    }
    float fbm(vec2 p) {
      float v = 0.0, a = 0.5;
      mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
      for (int i = 0; i < 5; i++) { v += a * vn(p); p = m * p; a *= 0.5; }
      return v;
    }
    // how thick the haze is here (0 = clear sky)
    float density(vec2 e) {
      vec2 c = vec2(e.x / (uAspect * 0.5), (e.y - 0.4) / 0.5); // a loose oval, flatter underneath
      c.y *= c.y < 0.0 ? 1.7 : 1.0;
      float oval = 1.0 - dot(c, c);
      float n = fbm(e * 2.4 + vec2(uTime * 0.012, 0.0) + uSeed);
      float m = fbm(e * 5.5 - vec2(uTime * 0.02, 0.0));
      return oval * 1.15 + (n - 0.5) * 1.3 + (m - 0.5) * 0.35;
    }
    void main() {
      vec2 e = vec2((vUv.x - 0.5) * uAspect, vUv.y);
      float dn = density(e);
      float a = smoothstep(0.12, 0.78, dn) * 0.8; // a wide, soft edge
      // lit where the haze thins out above, shaded where it is thick
      float up = density(e + vec2(0.0, 0.07));
      float light = clamp(0.5 + (dn - up) * 5.0 + (e.y - 0.4) * 0.5, 0.0, 1.0);
      gl_FragColor = vec4(mix(uBot, uTop, light), a);
      #include <colorspace_fragment>
    }
  `;
  const cloudGeo = new PlaneGeometry(1, 1).translate(0, 0.5, 0);
  const hash01 = (n: number) => {
    const v = Math.sin(n * 127.1) * 43758.5453;
    return v - Math.floor(v);
  };
  const clouds = Array.from({ length: 8 }, (_, i) => {
    const d = 420 + hash01(i + 1) * 320;
    const k = d / F; // world units per drawing pixel at that distance
    const aspect = 2.2 + hash01(i + 5) * 1.6;
    const wPx = 200 + hash01(i + 7) * 260;
    const rowPx = 45 + hash01(i + 13) * 100; // the row of the drawing its flat base sits on (172 is the horizon)
    const mat = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uSeed: { value: i * 3.7 + 1 }, uAspect: { value: aspect }, uTime: seaMat.uniforms.uTime, ...cloudColors },
      vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: CLOUD_FRAG,
    });
    const m = new Mesh(cloudGeo, mat);
    m.scale.set(wPx * k, (wPx / aspect) * k, 1);
    m.position.set((hash01(i + 31) * 3000 - 1500) * k, EYE + (HORIZON - rowPx) * k, -d);
    scene.add(m);
    return { g: m, k, speed: (1.5 + hash01(i + 41) * 2.5) * k };
  });

  // ── fish: schools passing under the surface ────────────────────────────────
  // Now and then a school rises toward the surface, swims straight across
  // (always along the water, never up and down), and sinks away again. They
  // are rare: usually the water is empty. A net landing close by sends one
  // off early.
  type School = { live: boolean; wait: number; x: number; y: number; dir: number; v: number; age: number; T: number; n: number; R: number; seed: number };
  const newSchool = (wait: number): School => ({ live: false, wait, x: 0, y: 0, dir: 1, v: 0, age: 0, T: 1, n: 0, R: 30, seed: 0 });
  const schools = [newSchool(5), newSchool(16)];
  const smoothstep = (a: number, b: number, x: number) => {
    const u = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return u * u * (3 - 2 * u);
  };
  const rand = (a: number, b: number) => a + Math.random() * (b - a);
  let lastPhase: string = fs.phase;
  const stepSchools = (t: number, dt: number) => {
    // a net has just landed: whatever is near it swims off
    if (fs.phase === "wait" && lastPhase !== "wait" && netObj) {
      const d = Math.max(-netObj.position.z, 0.5);
      const nx = ((netObj.position.x - camera.position.x) / d) * F + VB_W / 2;
      const ny = HORIZON + (F * EYE) / d;
      for (const S of schools) {
        if (S.live && Math.hypot(S.x - nx, (S.y - ny) * 1.6) < 260) {
          S.age = Math.max(S.age, S.T * 0.66);
          S.v *= 2.5;
        }
      }
    }
    lastPhase = fs.phase;
    schools.forEach((S, i) => {
      if (!S.live) {
        S.wait -= dt;
        if (S.wait <= 0) {
          // somewhere on screen if we can tell, otherwise anywhere in the bay
          const half = phone.matches ? view.w / view.s / 2 : 700;
          const around = phone.matches ? panNow : rand(700, 1700);
          Object.assign(S, {
            live: true,
            age: 0,
            T: rand(16, 24),
            v: rand(14, 22),
            dir: Math.random() < 0.5 ? -1 : 1,
            n: 14 + Math.floor(rand(0, 12)),
            R: rand(24, 40),
            seed: rand(0, 40),
            y: rand(198, 282),
          });
          S.x = around + rand(-half * 0.7, half * 0.7) - (S.dir * S.v * S.T) / 2; // centred on `around` halfway through
        }
      } else {
        S.age += dt;
        S.x += S.dir * S.v * dt;
        if (S.age >= S.T) {
          S.live = false;
          S.wait = rand(10, 28);
        }
      }
      // rises into view, then sinks away
      const u = S.age / S.T;
      const seen = S.live ? smoothstep(0, 0.25, u) * (1 - smoothstep(0.7, 1, u)) : 0;
      const size = (0.55 + 0.7 * Math.min(1, Math.max(0, (S.y - 185) / 105))) * (0.9 + 0.1 * seen); // nearer, bigger
      seaMat.uniforms.uSchool.value[i].set(S.x, S.y, S.dir > 0 ? 0 : Math.PI, size);
      seaMat.uniforms.uSchoolB.value[i].set(S.live ? S.n : 0, S.R, seen, S.seed);
    });
  };

  // ── theme ────────────────────────────────────────────────────────────────
  let target = readPalette();
  const current: Palette = Object.fromEntries(Object.entries(target).map(([k, c]) => [k, c.clone()]));
  let fade = 1;
  let dark = document.documentElement.dataset.theme === "dark";

  const apply = () => {
    for (const [name, mat] of mats) {
      const c = current[name];
      if (c) (mat as MeshLambertMaterial).color.copy(c);
    }
    const u = seaMat.uniforms;
    u.uSea.value.copy(current.sea);
    u.uLine.value.copy(current.sea_line);
    u.uHaze.value.copy(current.haze);
    u.uFoam.value.copy(current.foam);
    reflMat.uniforms.uColor.value.copy(current.sea_line);
    u.uSchoolCol.value.copy(current.school);
    cloudColors.uTop.value.copy(current.cloud_top);
    cloudColors.uBot.value.copy(current.cloud_bot);
  };
  apply();

  const lighting = () => {
    const { day, t } = arcOf();
    dark = !day;
    // light direction follows the sun / moon across the sky
    const a = Math.PI * t;
    sun.position.set(-Math.cos(a) * 30, Math.sin(a) * 22 + 4, 10);
    sun.color.set(day ? "#fff1d6" : "#9db8d8");
    sun.intensity = day ? 0.85 : 0.35;
    hemi.color.set(day ? "#ffffff" : "#8fa9c4");
    hemi.groundColor.set(day ? "#d9e2d4" : "#1b2a36");
    hemi.intensity = day ? 1.45 : 0.95;
    lantern.intensity = day ? 0 : 2.2;
  };
  lighting();

  const themeObserver = new MutationObserver(() => {
    target = readPalette();
    fade = 0;
    lighting();
  });
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  const clockTimer = setInterval(lighting, 60_000);

  // ── framing: the drawing's own view ──────────────────────────────────────
  // an SVG with "xMidYMax slice": scaled until it covers the box, centred
  // across and anchored at the bottom
  const phone = matchMedia("(max-width: 600px)");
  const view = { w: 1, h: 1, s: 1, horizonPx: 1 };
  let panNow = 1200; // which drawing column the camera is centred on
  let panTo = 1200;
  // On a phone only part of the scene fits; as the feed is paged, the camera
  // slides along the coast: village and church, then the canoe, then the island.
  const feedPan = () => {
    const visible = view.w / view.s; // drawing units across the screen
    if (!phone.matches || visible >= VB_W - 40) return VB_W / 2;
    const page = Number(document.documentElement.dataset.feedPage ?? 0);
    const pages = Number(document.documentElement.dataset.feedPages ?? 1);
    const p = pages > 1 ? Math.min(1, page / (pages - 1)) : 0.4;
    return Math.max(visible / 2, Math.min(VB_W - visible / 2, 560 + (2010 - 560) * p));
  };
  const applyView = () => {
    camera.setViewOffset(view.w, view.h, (panNow - VB_W / 2) * view.s, -(view.horizonPx - view.h / 2), view.w, view.h);
    camera.updateProjectionMatrix();
  };
  const frame = () => {
    const w = canvas.clientWidth || 1;
    const h = canvas.clientHeight || 1;
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5));
    renderer.setSize(w, h, false);
    // the canvas reaches up into the sky, but the coast keeps the size it had
    // when the picture was a band along the bottom (150-250px tall)
    const bandH = Math.min(250, Math.max(150, innerHeight * 0.24));
    const s = Math.max(w / VB_W, bandH / VB_H);
    camera.aspect = w / h;
    camera.fov = (2 * Math.atan(h / 2 / (F * s)) * 180) / Math.PI;
    // the horizon row sits (VB_H - HORIZON) drawing units above the bottom
    Object.assign(view, { w, h, s, horizonPx: h - (VB_H - HORIZON) * s });
    panTo = panNow = feedPan();
    seaMat.uniforms.uAA.value = 1 / (s * renderer.getPixelRatio());
    applyView();
  };
  const onPage = () => (panTo = feedPan());
  window.addEventListener("feed:page", onPage);
  const ro = new ResizeObserver(() => {
    frame();
    draw(lastT);
  });
  ro.observe(canvas);

  // ── loop ─────────────────────────────────────────────────────────────────
  let active = true;
  let raf = 0;
  let lastT = 0;
  let lastDraw = 0;
  const t0 = performance.now();

  function draw(t: number) {
    const dt = Math.min(0.1, Math.max(0, t - lastT));
    lastT = t;
    // theme cross-fade
    if (fade < 1) {
      fade = Math.min(1, fade + 0.04);
      for (const k of Object.keys(current)) current[k].lerp(target[k], 0.12 + fade * 0.3);
      apply();
    }
    seaMat.uniforms.uTime.value = t;
    windTime.value = t;

    // standing on a pier: the slightest sway
    camera.position.set(Math.sin(t * 0.05) * 0.18, EYE, 0);
    camera.lookAt(camera.position.x, EYE, -10);
    seaMat.uniforms.uCamX.value = camera.position.x;

    if (foamMat) foamMat.opacity = (dark ? 0.2 : 0.6) * (0.65 + 0.35 * Math.sin(t * 0.9));

    palms.forEach((p, i) => {
      p.rotation.x = palmBase[i].x + Math.sin(t * 0.9 + i * 1.7) * 0.025;
      p.rotation.z = palmBase[i].z + Math.sin(t * 0.7 + i * 0.9) * 0.03;
    });

    stepFisher(t);
    // the camera glides toward the page's part of the coast
    if (Math.abs(panTo - panNow) > 0.05) {
      panNow += (panTo - panNow) * Math.min(1, dt * 2.2);
      applyView();
    }
    clouds.forEach((c) => {
      c.g.position.x += c.speed * dt;
      if (c.g.position.x > 1500 * c.k) c.g.position.x = -1500 * c.k;
    });
    boats.forEach((b, i) => {
      const base = boatBase[i];
      const x = base.p.x + (i === 0 ? fs.fx : Math.sin(t * 0.04 + i * 2) * 0.3);
      const z = base.p.z;
      b.position.set(x, base.p.y + wave(x, z, t), z);
      // rock with the water slope under the hull
      const sl = (wave(x + 0.3, z, t) - wave(x - 0.3, z, t)) / 0.6;
      const sw = (wave(x, z + 0.2, t) - wave(x, z - 0.2, t)) / 0.4;
      b.rotation.set(base.r.x + sw * 1.2, base.r.y + (i === 0 ? fs.heading : 0), base.r.z + sl * 1.2);
      if (i === 0) {
        lantern.position.set(x + 0.45 * Math.cos(fs.heading), b.position.y + 0.3, z + 0.2);
        refl.position.set(x, 0.014, z + 0.8);
        placeNet(t, x, b.position.y, z);
      }
    });
    if (lantern.intensity) lantern.intensity = 2.1 + Math.sin(t * 7) * 0.12 + Math.sin(t * 3.1) * 0.08;

    stepSchools(t, dt);

    gulls.forEach((s) => {
      const span = 90;
      const x = ((((s.x + t * s.speed) % span) + span) % span) - span / 2;
      s.g.position.set(x, s.y + Math.sin(t * 0.8 + s.i) * 0.25, s.z);
      // a few quick beats, then a glide
      const beat = Math.sin(t * 4.5 + s.i * 2);
      const glide = 0.5 + 0.5 * Math.sin(t * 0.35 + s.i * 1.7);
      bendGull(s.geo, glide > 0.45 ? beat : 0.2 + 0.1 * beat);
      s.g.visible = !dark;
      gullMat.color.copy(current.wall).multiplyScalar(0.35);
    });

    renderer.render(scene, camera);
  }

  function loop(now: number) {
    raf = requestAnimationFrame(loop);
    if (now - lastDraw < 33) return; // ~30fps is plenty, and kinder to batteries
    lastDraw = now;
    draw((now - t0) / 1000);
  }

  const start = () => {
    if (!active || document.hidden || raf || reduced) return;
    raf = requestAnimationFrame(loop);
  };
  const stop = () => {
    cancelAnimationFrame(raf);
    raf = 0;
  };
  document.addEventListener("visibilitychange", () => (document.hidden ? stop() : start()));

  frame();
  draw(0);
  start();

  return {
    setActive(on) {
      active = on;
      on ? start() : stop();
    },
    dispose() {
      stop();
      ro.disconnect();
      themeObserver.disconnect();
      window.removeEventListener("feed:page", onPage);
      clearInterval(clockTimer);
      renderer.dispose();
    },
  };
}
