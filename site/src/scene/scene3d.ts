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
//
// This file sets up the renderer, loads the model and runs the loop; each part
// of the scene is in parts/ (sea, boats, clouds, gulls, fish, villagers, land,
// framing). What happens when is in world.ts and people.ts, and the knobs are in
// settings.ts.

import {
  DirectionalLight,
  DoubleSide,
  HemisphereLight,
  MeshBasicMaterial,
  MeshLambertMaterial,
  PerspectiveCamera,
  Plane,
  Scene,
  Vector3,
  WebGLRenderer,
  type Group,
  type Material,
  type Mesh,
  type Object3D,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { setVillage } from "./people";
import { arcOf } from "./sky";
import { epochNow, localNow } from "./world";
import { createBoats } from "./parts/boats";
import { createClouds } from "./parts/clouds";
import { createFish } from "./parts/fish";
import { createFraming } from "./parts/framing";
import { createGulls } from "./parts/gulls";
import { createLand } from "./parts/land";
import { readPalette, type Palette } from "./parts/palette";
import type { Ctx, Part } from "./parts/part";
import { createSea } from "./parts/sea";
import { createVillagers } from "./parts/villagers";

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
  // The sea is drawn first and does not hide what is under it, and everything
  // above the water is cut off at the waterline instead: that is what lets the
  // fish be seen swimming below the surface.
  renderer.localClippingEnabled = true;
  const surface = new Plane(new Vector3(0, 1, 0), 0);
  const scene = new Scene();
  const camera = new PerspectiveCamera(30, 2, 0.5, 3000);
  const time = { value: 0 };

  // lights
  const hemi = new HemisphereLight(0xffffff, 0xffffff, 1);
  const sun = new DirectionalLight(0xffffff, 1);
  scene.add(hemi, sun, sun.target);

  const sea = createSea({ scene, time });

  // the model, and the paths the villagers walk
  const [gltf, village] = await Promise.all([
    new GLTFLoader().loadAsync("/scene/town.glb"),
    fetch("/scene/village.json")
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null),
  ]);
  if (village) setVillage(village);
  const world = gltf.scene as Group;
  scene.add(world);

  // one material per name, recoloured from the theme
  const mats = new Map<string, Material>();
  world.traverse((o: Object3D) => {
    const m = o as Mesh;
    if (!m.isMesh) return;
    const list = (Array.isArray(m.material) ? m.material : [m.material]).map((old: Material) => {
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
  });

  const ctx: Ctx = { scene, world, mats, surface, time };
  const parts: Part[] = [
    sea,
    createLand(ctx),
    createBoats(ctx),
    createClouds(ctx),
    createGulls(ctx),
    createFish(ctx),
    createVillagers(ctx),
  ];
  const framing = createFraming(canvas, renderer, camera, sea);

  // ── theme: cross-fade every colour to the new palette ──────────────────────
  let target = readPalette();
  const current: Palette = Object.fromEntries(Object.entries(target).map(([k, c]) => [k, c.clone()]));
  let fade = 1;
  let dark = document.documentElement.dataset.theme === "dark";

  const recolor = () => {
    for (const [name, mat] of mats) {
      const c = current[name];
      if (c) (mat as MeshLambertMaterial).color.copy(c);
    }
    parts.forEach((p) => p.recolor?.(current, dark));
  };
  recolor();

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
  };
  lighting();

  const themeObserver = new MutationObserver(() => {
    target = readPalette();
    fade = 0;
    lighting();
  });
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  const clockTimer = setInterval(lighting, 60_000);

  const ro = new ResizeObserver(() => {
    framing.fit();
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
    if (fade < 1) {
      fade = Math.min(1, fade + 0.04);
      for (const k of Object.keys(current)) current[k].lerp(target[k], 0.12 + fade * 0.3);
      recolor();
    }
    time.value = t;
    framing.update(t, dt);
    const frame = { t, now: localNow(), E: epochNow(), dark };
    parts.forEach((p) => p.update(frame));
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

  framing.fit();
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
      framing.dispose();
      clearInterval(clockTimer);
      renderer.dispose();
    },
  };
}
