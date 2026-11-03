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
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Object3D,
  PerspectiveCamera,
  Plane,
  PlaneGeometry,
  BufferAttribute,
  BufferGeometry,
  PointLight,
  Scene,
  ShaderMaterial,
  Vector3,
  WebGLRenderer,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { arcOf } from "./sky";
import { CANOE_Z, EYE, F, FISH_MAX, HORIZON, TZ_SEED, VB_H, VB_W, epochNow, fisherAt, fisherLanding, localNow, schoolAt, type Now, type Phase } from "./world";
import { HOUSES, PEOPLE, peopleAt, setVillage, windowLights } from "./people";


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
  uniform vec3 uSea, uLine, uHaze, uFoam;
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
    trousers: mix(ink, v("--sea"), 0.35),
    plaza: mix(mix(wall, warm, 0.3), wall, 0.5),
    path: mix(mix(wall, warm, 0.3), ink, 0.1),
    field_a: mix(front, warm, 0.2),
    field_b: mix(warm, front, 0.45),
    crate: mix(warm, ink, 0.45),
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
  /** the Bay view: the whole scene, with a camera you can move */
  setBay(on: boolean): void;
  setPreset(name: string): void;
  dispose(): void;
}

export async function mountScene(canvas: HTMLCanvasElement): Promise<SceneHandle> {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: "low-power" });
  renderer.setClearColor(0x000000, 0);
  // The sea is drawn first and does not hide what is under it, and everything
  // above the water is cut off at the waterline instead: that is what lets the
  // fish be seen swimming below the surface.
  renderer.localClippingEnabled = true;
  const surface = new Plane(new Vector3(0, 1, 0), 0);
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
    depthWrite: false,
    depthTest: false,
    uniforms: {
      uTime: { value: 0 },
      uSea: { value: new Color() },
      uLine: { value: new Color() },
      uHaze: { value: new Color() },
      uFoam: { value: new Color() },
      uAA: { value: 1 },
      uCamX: { value: 0 },
    },
  });
  const sea = new Mesh(seaGeo, seaMat);
  sea.frustumCulled = false;
  sea.renderOrder = -10; // first of all
  scene.add(sea);

  // models
  const [gltf, village] = await Promise.all([
    new GLTFLoader().loadAsync("/scene/town.glb"),
    fetch("/scene/village.json").then((r) => (r.ok ? r.json() : null)).catch(() => null),
  ]);
  if (village) setVillage(village); // the people can walk once their paths are known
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
        mat.clippingPlanes = [surface]; // nothing shows below the waterline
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

  // Each house's windows are lit or dark by whether someone is at home and awake
  // (lib/people.ts). The model gives every window vertex its house number (as the
  // `_house` attribute); the shader picks that house's light from a short list.
  const winLit = new Float32Array(HOUSES + 1); // how lit each house is now (fades)
  const winUniform = { value: new Float32Array(HOUSES + 1) };
  const winOff = { value: new Color() }; // the glass when the light is out
  const windowMat = mats.get("window") as MeshBasicMaterial | undefined;
  if (windowMat) {
    windowMat.onBeforeCompile = (sh) => {
      sh.uniforms.uLit = winUniform;
      sh.uniforms.uOff = winOff;
      sh.vertexShader =
        "attribute float _house;\nvarying float vHouse;\n" +
        sh.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n vHouse = _house;");
      sh.fragmentShader =
        `uniform float uLit[${HOUSES + 1}];\nuniform vec3 uOff;\nvarying float vHouse;\n` +
        sh.fragmentShader.replace(
          "vec4 diffuseColor = vec4( diffuse, opacity );",
          "vec4 diffuseColor = vec4( mix( uOff, diffuse, uLit[int( vHouse + 0.5 )] ), opacity );",
        );
    };
    winUniform.value.fill(1);
  }

  const palms = world.children.filter((c) => c.name.startsWith("Palm_"));
  const palmBase = palms.map((p) => p.rotation.clone());
  const boats = ["Canoe", "CanoeFar", "FarSail"].map((n) => world.getObjectByName(n)).filter(Boolean) as Object3D[];
  boats.forEach((b, i) => {
    scene.attach(b);
    b.position.y += [0.04, 0.03, 0.1][i] ?? 0.03; // ride a little high, so the waves never swallow the hull (the sailboat's hull hangs below its origin)
  });
  const boatBase = boats.map((b) => ({ p: b.position.clone(), r: b.rotation.clone(), s: b.scale.clone() }));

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
  // Where he is and what he is doing is read off the viewer's local time
  // (lib/world.ts: moored overnight, out at dawn and again in the afternoon);
  // here we only pose the model to match.
  const fs = { phase: "idle" as Phase, since: 0, until: 12, x: 0, z: CANOE_Z, heading: 0, last: 0, armR: -0.85, armL: -0.1, lean: 0 };
  const NET_SIDE = 1.1; // how far toward the viewer the net lands
  const stepFisher = (t: number, now: Now) => {
    const dt = Math.min(0.1, Math.max(0, t - fs.last));
    fs.last = t;
    const st = fisherAt(now);
    Object.assign(fs, { phase: st.phase, since: st.start, until: st.dur, x: st.x, z: st.z, heading: st.heading });
    [fisherBody, armR, armL].forEach((o) => o && (o.visible = st.aboard)); // ashore he walks about as one of the villagers
    const age = st.age;
    let tR = -0.85 + Math.sin(t * 2.3) * 0.03; // right hand back on the engine
    let tL = -0.1;
    let tLean = 0;
    switch (st.phase) {
      case "idle": // moored: his arms at rest
        tR = 0.08 + Math.sin(t * 0.7) * 0.03;
        tL = 0.05;
        break;
      case "ready": // lifts the net
        tR = tL = 0.7;
        tLean = -0.08;
        break;
      case "cast": // winds up, then throws
        if (age < 0.5) {
          tR = tL = -0.6;
          tLean = -0.15;
        } else {
          tR = tL = 2.1;
          tLean = 0.22;
        }
        break;
      case "wait":
        tR = 0.25 + Math.sin(t * 0.9) * 0.05;
        tL = 0.1;
        break;
      case "haul": // hand over hand
        tR = 0.75 + 0.5 * Math.sin(t * 4);
        tL = 0.75 - 0.5 * Math.sin(t * 4);
        tLean = 0.1 * Math.sin(t * 4);
        break;
    }
    // arms and body ease toward their poses
    const k = Math.min(1, dt * 7);
    fs.armR += (tR - fs.armR) * k;
    fs.armL += (tL - fs.armL) * k;
    fs.lean += (tLean - fs.lean) * k;
    if (armR) armR.rotation.z = fs.armR;
    if (armL) armL.rotation.z = fs.armL;
    if (fisherBody) fisherBody.rotation.z = fs.lean;
  };
  // the net's floats, on the water beside the boat
  const placeNet = (t: number, L: number, bx: number, by: number, bz: number) => {
    if (!netObj) return;
    const age = L - fs.since;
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
  // Two kinds of cloud, drawn by the same shader:
  //   0  a long, thin streak, stretched along the sky and darker underneath
  //   2  a soft puff of haze
  const CLOUD_FRAG = /* glsl */ `
    varying vec2 vUv;
    uniform float uSeed, uAspect, uTime, uType;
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
    // how thick the cloud is here (0 = clear sky)
    float density(vec2 e) {
      if (uType < 0.5) {
        // streak: thin, tapering at the ends, noise stretched along its length
        vec2 c = vec2(e.x / (uAspect * 0.5), (e.y - 0.5) / 0.3);
        float oval = 1.0 - pow(abs(c.x), 2.6) - c.y * c.y;
        float n = fbm(vec2(e.x * 0.55, e.y * 6.0) + vec2(uTime * 0.008, 0.0) + uSeed);
        float m = fbm(vec2(e.x * 2.0, e.y * 14.0) - vec2(uTime * 0.015, 0.0));
        return oval * 1.05 + (n - 0.5) * 1.5 + (m - 0.5) * 0.3;
      }
      vec2 c = vec2(e.x / (uAspect * 0.5), (e.y - 0.4) / 0.5); // soft puff: a loose oval, flatter underneath
      c.y *= c.y < 0.0 ? 1.7 : 1.0;
      float n = fbm(e * 2.4 + vec2(uTime * 0.012, 0.0) + uSeed);
      float m = fbm(e * 5.5 - vec2(uTime * 0.02, 0.0));
      return (1.0 - dot(c, c)) * 1.15 + (n - 0.5) * 1.3 + (m - 0.5) * 0.35;
    }
    void main() {
      vec2 e = vec2((vUv.x - 0.5) * uAspect, vUv.y);
      float dn = density(e);
      float a;
      float light;
      vec3 shade;
      if (uType < 0.5) {
        a = smoothstep(0.1, 0.7, dn) * 0.85;
        float up = density(e + vec2(0.0, 0.06));
        light = clamp(0.35 + (dn - up) * 4.0 + (e.y - 0.4) * 0.6, 0.0, 1.0);
        shade = mix(uBot * 0.78, uTop * 0.95, light); // a streak is mostly grey underneath
      } else {
        a = smoothstep(0.12, 0.78, dn) * 0.8;
        float up = density(e + vec2(0.0, 0.07));
        light = clamp(0.5 + (dn - up) * 5.0 + (e.y - 0.4) * 0.5, 0.0, 1.0);
        shade = mix(uBot, uTop, light);
      }
      gl_FragColor = vec4(shade, a);
      #include <colorspace_fragment>
    }
  `;
  const cloudGeo = new PlaneGeometry(1, 1).translate(0, 0.5, 0);
  const hash01 = (n: number) => {
    const v = Math.sin(n * 127.1) * 43758.5453;
    return v - Math.floor(v);
  };
  // A few clouds, not a full sky, each at its own height and distance: soft
  // puffs of several sizes (the far ones low toward the horizon) and a couple
  // of long streaks higher up. Sizes are real, so perspective does the rest.
  const CLOUD_SPECS = [
    { type: 2, d: 1250, alt: 34, W: 230, aspect: 2.5 },
    { type: 2, d: 980, alt: 20, W: 150, aspect: 3.1 },
    { type: 0, d: 640, alt: 125, W: 340, aspect: 9 }, // long streaks, high
    { type: 0, d: 1050, alt: 92, W: 420, aspect: 11 },
    { type: 2, d: 560, alt: 100, W: 90, aspect: 2.6 },
    { type: 2, d: 1400, alt: 58, W: 120, aspect: 3.4 },
  ];
  const clouds = CLOUD_SPECS.map((spec, i) => {
    const k = spec.d / F; // world units per drawing pixel at that distance
    const mat = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uSeed: { value: i * 3.7 + 1 },
        uAspect: { value: spec.aspect },
        uType: { value: spec.type },
        uTime: seaMat.uniforms.uTime,
        ...cloudColors,
      },
      vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: CLOUD_FRAG,
    });
    const m = new Mesh(cloudGeo, mat);
    m.scale.set(spec.W, spec.W / spec.aspect, 1);
    const x0 = (hash01(i + 31 + TZ_SEED * 7.7) * 2600 - 1300) * k; // the clouds over Tokyo are not the clouds over São Paulo
    m.position.set(x0, spec.alt, -spec.d);
    scene.add(m);
    return { g: m, k, x0, speed: 0.7 + hash01(i + 41) * 0.9 }; // the same wind for all, so near ones sweep by faster
  });

  // ── fish: schools passing under the surface ────────────────────────────────
  // A real fish model (made in Blender) placed in the water at its real size, so
  // a fish far off is small and a near one is bigger. Each fish has its own
  // place in the school, drifts about it and sways as it swims, so the school
  // is a loose shoal and not a block. A school rises into view, swims straight
  // across (along the water, never up and down), and sinks away again. They are
  // rare, and stay clear of the shore. A net landing close by sends one off.
  const fishSrc = world.getObjectByName("Fish") as Mesh | undefined;
  fishSrc?.removeFromParent();
  const FISH_LEN = 0.1; // world units: about 0.4 m, with the canoe 4-5 m long
  const fishMats: MeshBasicMaterial[] = [];
  const fishMat = new MeshBasicMaterial({ transparent: true, depthWrite: false, side: DoubleSide, opacity: 0 });
  // the tail flicks: its tip is drawn in and out as it beats, and bobs a little
  fishMat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = seaMat.uniforms.uTime;
    sh.vertexShader =
      "uniform float uTime;\n" +
      sh.vertexShader.replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
         float ph = uTime * 9.0 + instanceMatrix[3].x * 3.1 + instanceMatrix[3].z * 1.7;
         float tail = smoothstep(-0.25, -0.8, position.x);
         transformed.x *= 1.0 - 0.14 * abs(sin(ph)) * tail;
         transformed.z += sin(ph) * 0.05 * tail;`,
      );
  };
  fishMats.push(fishMat);
  let fishMesh: InstancedMesh | null = null;
  if (fishSrc) {
    fishMesh = new InstancedMesh(fishSrc.geometry, fishMat, FISH_MAX);
    fishMesh.count = 0;
    fishMesh.frustumCulled = false;
    scene.add(fishMesh);
  }
  const smoothstep = (a: number, b: number, x: number) => {
    const u = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return u * u * (3 - 2 * u);
  };

  // Which school is in the water, and where, comes from the clock (lib/world.ts):
  // some stretches of time have one pass through, quickly, and never two at once.
  // If the net lands close to it, it speeds off and is gone sooner.
  const fishDummy = new Object3D();
  const stepSchools = (t: number, now: Now) => {
    const S = schoolAt(now);
    if (!S || !fishMesh) {
      fishMat.opacity = 0;
      if (fishMesh) fishMesh.count = 0;
      return;
    }
    let after = 0; // seconds since a net landed near it
    const land = fisherLanding(now);
    if (land && land.t >= S.start && land.t < S.start + S.T) {
      const netX = land.x + 0.05;
      const netZ = land.z + NET_SIDE;
      const cxThen = S.X + S.dir * S.v * (land.t - S.start);
      if (Math.hypot(cxThen - netX, S.Z - netZ) < 2.4) after = Math.max(0, now.L - land.t);
    }
    const eff = S.age + 1.5 * after; // it swims off faster once the net has landed
    const u = Math.min(1, eff / S.T);
    const seen = smoothstep(0, 0.3, u) * (1 - smoothstep(0.62, 1, u)); // rises into view, then sinks away
    fishMat.opacity = seen * 0.7;
    if (seen < 0.01) {
      fishMesh.count = 0;
      return;
    }
    const cx = S.X + S.dir * S.v * eff;
    const open = 0.8 + 0.35 * Math.sin(u * Math.PI); // the shoal loosens as it rises
    for (let k = 0; k < S.n; k++) {
      const a = S.p[k * 3], b = S.p[k * 3 + 1], c = S.p[k * 3 + 2];
      // its own station in the school, but always drifting about it, ahead and behind
      const r = Math.sqrt(a) * S.R * open, th = b * Math.PI * 2;
      const ox = Math.cos(th) * r + S.R * 0.22 * Math.sin(t * 0.5 + c * 6.28 + k);
      const oz = Math.sin(th) * r * 0.5 + S.R * 0.12 * Math.sin(t * 0.37 + a * 6.28);
      fishDummy.position.set(cx + ox, -(0.06 + 0.32 * c), S.Z + oz); // c: how deep it swims
      // a fish's tail beat sways its whole body a little
      fishDummy.rotation.set(0, (S.dir > 0 ? 0 : Math.PI) + 0.14 * Math.sin(t * 3.5 + c * 20), 0);
      fishDummy.scale.setScalar((FISH_LEN / 1.25) * (0.8 + 0.4 * c));
      fishDummy.updateMatrix();
      fishMesh.setMatrixAt(k, fishDummy.matrix);
    }
    fishMesh.count = S.n;
    fishMesh.instanceMatrix.needsUpdate = true;
  };

  // ── people ───────────────────────────────────────────────────────────────
  // The villagers (lib/people.ts) are one small model drawn once per person, each
  // with their own shirt colour. Where each one is, and whether they are out in
  // the open at all, is read off the viewer's local time.
  const personSrc = world.getObjectByName("Person");
  personSrc?.removeFromParent();
  const SHIRTS = ["#c4694f", "#4e8c84", "#c29a3c", "#5b7fa6", "#8c6f9e", "#b0707d", "#3d8cae", "#7a9a65", "#b5776a", "#6f88a8", "#a59255", "#8a7aa5", "#d08a5a", "#6a9a9a", "#b8a05a", "#7a8fb5", "#9a7aa5", "#c27a85", "#5a9a82", "#9aab65"];
  const shirtMat = new MeshLambertMaterial({ color: 0xffffff }); // tinted per person
  shirtMat.clippingPlanes = [surface];
  const peopleMeshes: InstancedMesh[] = [];
  personSrc?.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh) return;
    const name = (m.material as Material).name;
    const im = new InstancedMesh(m.geometry, name === "shirt" ? shirtMat : (mats.get(name) as Material), PEOPLE.length);
    im.frustumCulled = false;
    if (name === "shirt") PEOPLE.forEach((p, i) => im.setColorAt(i, new Color(SHIRTS[p.tint % SHIRTS.length])));
    scene.add(im);
    peopleMeshes.push(im);
  });
  const personDummy = new Object3D();
  let lightsSet = false;
  let lightsT = 0;
  const stepPeople = (t: number, now: Now) => {
    const ps = peopleAt(now);
    // the windows follow who is at home (they come on and go off over a few seconds)
    const dtl = Math.min(0.2, Math.max(0, t - lightsT));
    lightsT = t;
    if (ps.length) {
      const goal = windowLights(now, ps);
      for (let i = 0; i <= HOUSES; i++) {
        winLit[i] = lightsSet ? winLit[i] + (goal[i] - winLit[i]) * Math.min(1, dtl * 0.6) : goal[i];
        winUniform.value[i] = winLit[i];
      }
      lightsSet = true;
    }
    ps.forEach((s, i) => {
      const walk = s.moving ? Math.sin(t * 7 + i * 1.7) : 0; // a little bob and sway as they walk
      personDummy.position.set(s.x, s.y + Math.abs(walk) * 0.004, s.z);
      personDummy.rotation.set(0, s.heading, walk * 0.06);
      personDummy.scale.setScalar(s.visible ? 1 : 0.0001); // indoors, or away: not there at all
      personDummy.updateMatrix();
      peopleMeshes.forEach((im) => im.setMatrixAt(i, personDummy.matrix));
    });
    const p0 = ps[0];
    followPt = p0 && p0.visible ? { x: p0.x, y: p0.y, z: p0.z } : null;
    peopleMeshes.forEach((im) => {
      im.count = ps.length;
      im.instanceMatrix.needsUpdate = true;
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
    winOff.value.copy(dark ? current.sea : current.window); // dark glass at night; by day there is no difference
    reflMat.uniforms.uColor.value.copy(current.sea_line);
    fishMats.forEach((m) => m.color.copy(current.school));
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
  const view = { w: 1, h: 1, s: 1, horizonPx: 1, bandS: 1 };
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
    camera.fov = (2 * Math.atan(view.h / 2 / (F * view.s)) * 180) / Math.PI;
    camera.setViewOffset(view.w, view.h, (panNow - VB_W / 2) * view.s, -(view.horizonPx - view.h / 2), view.w, view.h);
    camera.updateProjectionMatrix();
    seaMat.uniforms.uAA.value = 1 / (view.s * renderer.getPixelRatio());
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
    // the horizon row sits (VB_H - HORIZON) drawing units above the bottom
    Object.assign(view, { w, h, s, bandS: s, horizonPx: h - (VB_H - HORIZON) * s });
    panTo = panNow = feedPan();
    if (!bayOn) applyView();
  };
  // ── the Bay view: a camera you can move ──────────────────────────────────
  // The scene is one pinhole camera, so "where it looks" is just three numbers in
  // the drawing's own terms: the column and the row at the middle of the screen,
  // and the scale (pixels per drawing unit). Presets glide there; dragging and
  // zooming move it directly.
  let bayOn = false; // the explore view is showing (also while it glides back out)
  let leaving = false;
  let follow = false; // following the fisherman
  const bayCam = { cx: 1200, cy: 190, s: 1 };
  const bayGoal = { cx: 1200, cy: 190, s: 1 };
  let followPt: { x: number; y: number; z: number } | null = null; // the fisherman, when he is ashore
  const announce = (name: string) => window.dispatchEvent(new CustomEvent("bay:state", { detail: name }));
  const bandCam = () => ({
    cx: feedPan(),
    s: view.bandS,
    cy: HORIZON + (view.h / 2 - (view.h - (VB_H - HORIZON) * view.bandS)) / view.bandS,
  });
  const PRESETS: Record<string, () => { cx: number; cy: number; s: number }> = {
    bay: () => ({ cx: 1200, cy: 180, s: Math.max(view.w / VB_W, view.h / 330) }),
    village: () => ({ cx: 760, cy: 196, s: Math.max(view.w / 640, 1.1) }),
    harbour: () => ({ cx: 775, cy: 205, s: Math.max(view.w / 300, 1.8) }),
    fields: () => ({ cx: 330, cy: 178, s: Math.max(view.w / 420, 1.3) }),
    follow: () => ({ cx: 1200, cy: 220, s: Math.max(view.w / 240, 2.2) }),
  };
  const setPreset = (name: string) => {
    if (!PRESETS[name]) return;
    follow = name === "follow";
    Object.assign(bayGoal, PRESETS[name]());
    announce(name);
  };
  const setBay = (on: boolean) => {
    if (on === bayOn && on !== leaving) return;
    if (on) {
      leaving = false;
      if (!bayOn) Object.assign(bayCam, bandCam());
      bayOn = true;
      setPreset("village");
    } else if (bayOn) {
      leaving = true; // glide back to the backdrop's view, then hand over
      follow = false;
      Object.assign(bayGoal, bandCam());
    }
  };
  const followScreen = () => {
    const p = followPt ?? { x: fs.x, y: 0.1, z: fs.z }; // in the boat, or at the mooring
    const d = -p.z;
    if (d < 1) return null;
    return { x: ((p.x - camera.position.x) / d) * F + VB_W / 2, y: HORIZON + (F * (EYE - p.y)) / d };
  };
  const clampGoal = () => {
    const minS = PRESETS.bay().s * 0.85;
    bayGoal.s = Math.min(14, Math.max(minS, bayGoal.s));
    bayGoal.cx = Math.min(2500, Math.max(-100, bayGoal.cx));
    bayGoal.cy = Math.min(320, Math.max(20, bayGoal.cy));
    Object.assign(bayCam, { s: Math.min(14, Math.max(minS, bayCam.s)), cx: Math.min(2500, Math.max(-100, bayCam.cx)), cy: Math.min(320, Math.max(20, bayCam.cy)) });
  };
  const stepBay = (dt: number) => {
    if (follow && !leaving) {
      const f = followScreen();
      if (f) {
        bayGoal.cx = f.x;
        bayGoal.cy = f.y - 4;
      }
    }
    const k = Math.min(1, dt * (follow ? 4 : 3));
    bayCam.cx += (bayGoal.cx - bayCam.cx) * k;
    bayCam.cy += (bayGoal.cy - bayCam.cy) * k;
    bayCam.s = Math.exp(Math.log(bayCam.s) + (Math.log(bayGoal.s) - Math.log(bayCam.s)) * k);
    view.s = bayCam.s;
    view.horizonPx = view.h / 2 + (HORIZON - bayCam.cy) * bayCam.s;
    panNow = bayCam.cx;
    applyView();
    // the sun and moon on the page cannot follow a zoom, so they step aside
    (canvas.parentElement as HTMLElement).dataset.zoomed = bayCam.s > view.bandS * 1.25 ? "1" : "";
    if (leaving && Math.abs(Math.log(bayCam.s / bayGoal.s)) < 0.01 && Math.abs(bayCam.cx - bayGoal.cx) < 2) {
      bayOn = false;
      leaving = false;
      delete (canvas.parentElement as HTMLElement).dataset.zoomed;
      frame();
    }
  };
  // dragging, wheel and pinch (only while the Bay view is showing)
  const ptrs = new Map<number, { x: number; y: number }>();
  const zoomAt = (px: number, py: number, f: number) => {
    const wx = bayCam.cx + (px - view.w / 2) / bayCam.s;
    const wy = bayCam.cy + (py - view.h / 2) / bayCam.s;
    const ns = bayCam.s * f;
    bayGoal.s = ns;
    bayCam.s = ns;
    bayGoal.cx = bayCam.cx = wx - (px - view.w / 2) / ns;
    bayGoal.cy = bayCam.cy = wy - (py - view.h / 2) / ns;
    clampGoal();
  };
  const free = () => {
    if (follow) {
      follow = false;
      announce("free");
    }
  };
  const onDown = (e: PointerEvent) => {
    if (!bayOn || leaving) return;
    canvas.setPointerCapture(e.pointerId);
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    free();
  };
  const onMove = (e: PointerEvent) => {
    const prev = ptrs.get(e.pointerId);
    if (!prev || !bayOn) return;
    const cur = { x: e.clientX, y: e.clientY };
    if (ptrs.size === 1) {
      bayGoal.cx = bayCam.cx -= (cur.x - prev.x) / bayCam.s;
      bayGoal.cy = bayCam.cy -= (cur.y - prev.y) / bayCam.s;
      clampGoal();
    } else if (ptrs.size === 2) {
      const other = [...ptrs.entries()].find(([id]) => id !== e.pointerId)![1];
      const d0 = Math.hypot(prev.x - other.x, prev.y - other.y) || 1;
      const d1 = Math.hypot(cur.x - other.x, cur.y - other.y) || 1;
      zoomAt((cur.x + other.x) / 2, (cur.y + other.y) / 2, d1 / d0);
    }
    ptrs.set(e.pointerId, cur);
  };
  const onUp = (e: PointerEvent) => ptrs.delete(e.pointerId);
  const onWheel = (e: WheelEvent) => {
    if (!bayOn || leaving) return;
    e.preventDefault();
    free();
    zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)));
  };
  const onDouble = (e: MouseEvent) => {
    if (!bayOn || leaving) return;
    free();
    zoomAt(e.clientX, e.clientY, 1.8);
  };
  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerup", onUp);
  canvas.addEventListener("pointercancel", onUp);
  canvas.addEventListener("wheel", onWheel, { passive: false });
  canvas.addEventListener("dblclick", onDouble);
  const onPreset = (e: Event) => setPreset((e as CustomEvent<string>).detail);
  window.addEventListener("bay:camera", onPreset);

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
    const now = localNow(); // the viewer's local time: positions are read from it, not accumulated
    const E = epochNow(); // for things that only drift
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

    stepFisher(t, now);
    clouds.forEach((c) => {
      // where the wind has got it to by now, wrapped round the width of the sky
      const R = 1500 * c.k;
      c.g.position.x = ((((c.x0 + c.speed * E + R) % (2 * R)) + 2 * R) % (2 * R)) - R;
    });
    boats.forEach((b, i) => {
      const base = boatBase[i];
      const x = i === 0 ? fs.x : base.p.x + Math.sin(t * 0.04 + i * 2) * 0.3;
      const z = i === 0 ? fs.z : base.p.z;
      // the canoe moves in depth (out to its patch and back to its mooring), and
      // is drawn smaller the farther off it is
      const f = i === 0 ? CANOE_Z / z : 1;
      b.scale.copy(base.s).multiplyScalar(f);
      b.position.set(x, base.p.y * f + wave(x, z, t), z);
      // rock with the water slope under the hull
      const sl = (wave(x + 0.3 * f, z, t) - wave(x - 0.3 * f, z, t)) / (0.6 * f);
      const sw = (wave(x, z + 0.2 * f, t) - wave(x, z - 0.2 * f, t)) / (0.4 * f);
      b.rotation.set(base.r.x + sw * 1.2, base.r.y + (i === 0 ? fs.heading : 0), base.r.z + sl * 1.2);
      if (i === 0) {
        lantern.position.set(x + 0.45 * f * Math.cos(fs.heading), b.position.y + 0.3 * f, z + 0.2 * f);
        refl.position.set(x, 0.014, z + 0.8 * f);
        refl.scale.set(1.3 * f, 1, 0.9 * f);
        placeNet(t, now.L, x, b.position.y, z);
      }
    });
    if (lantern.intensity) lantern.intensity = 2.1 + Math.sin(t * 7) * 0.12 + Math.sin(t * 3.1) * 0.08;

    stepSchools(t, now);
    stepPeople(t, now);

    gulls.forEach((s) => {
      const span = 90;
      const x = ((((s.x + TZ_SEED * 11 + E * s.speed) % span) + span) % span) - span / 2;
      s.g.position.set(x, s.y + Math.sin(t * 0.8 + s.i) * 0.25, s.z);
      // a few quick beats, then a glide
      const beat = Math.sin(t * 4.5 + s.i * 2);
      const glide = 0.5 + 0.5 * Math.sin(t * 0.35 + s.i * 1.7);
      bendGull(s.geo, glide > 0.45 ? beat : 0.2 + 0.1 * beat);
      s.g.visible = !dark;
      gullMat.color.copy(current.wall).multiplyScalar(0.35);
    });

    // the camera: in the Bay view it is the explorer's; otherwise it glides toward the
    // page's part of the coast
    if (bayOn) stepBay(dt);
    else if (Math.abs(panTo - panNow) > 0.05) {
      panNow += (panTo - panNow) * Math.min(1, dt * 2.2);
      applyView();
    }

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
    setBay,
    setPreset,
    dispose() {
      stop();
      ro.disconnect();
      themeObserver.disconnect();
      window.removeEventListener("feed:page", onPage);
      window.removeEventListener("bay:camera", onPreset);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onUp);
      canvas.removeEventListener("wheel", onWheel);
      canvas.removeEventListener("dblclick", onDouble);
      clearInterval(clockTimer);
      renderer.dispose();
    },
  };
}
