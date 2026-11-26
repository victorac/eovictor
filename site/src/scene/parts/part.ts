// What every part of the scene gets, and what it gives back. scene3d.ts builds
// the shared things (the renderer, the loaded model, its materials), then hands
// them to each part and calls its update() every frame.
import type { Group, Material, Plane, Scene } from "three";
import type { Now } from "../world";
import type { Palette } from "./palette";

export interface Ctx {
  scene: Scene;
  /** the loaded model (public/scene/town.glb) */
  world: Group;
  /** the model's materials, by name (as in art/build_town.py's COLORS) */
  mats: Map<string, Material>;
  /** the waterline: everything above the water is cut off at it */
  surface: Plane;
  /** seconds since the scene started, shared by every shader that moves */
  time: { value: number };
}

export interface Frame {
  /** seconds since the scene started */
  t: number;
  /** the viewer's local time: where things are is read from it, not accumulated */
  now: Now;
  /** seconds since 1970 (shifted by ?at=): for things that only drift */
  E: number;
  /** night (the page's theme) */
  dark: boolean;
}

export interface Part {
  update(f: Frame): void;
  /** the theme changed (it cross-fades, so this is called for a few frames) */
  recolor?(p: Palette, dark: boolean): void;
}
