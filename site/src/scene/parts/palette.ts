// The scene's colours, read from the page's theme variables (styles/globals.css),
// so day and night work as they do for the rest of the page. Each name is a
// material of the model (art/build_town.py), or something a part paints itself.
import { Color } from "three";

export type Palette = Record<string, Color>;
const mix = (a: Color, b: Color, t: number) => a.clone().lerp(b, t);

export function readPalette(): Palette {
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
