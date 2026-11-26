import { OFFSET } from "./world";

// Where the sun or moon is, from the local clock (shifted by ?at= / ?t= when testing) and the page theme.
/** 0 → 1 across the sun's day (06:00–18:00) or the moon's night (18:00–06:00) */
export function arcOf(d = new Date(Date.now() + OFFSET * 1000)) {
  const h = d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600;
  const clockDay = h >= 6 && h < 18;
  // the page's theme decides day or night (it can be forced with ?theme=), the
  // clock only says where the sun or moon is; if they disagree, park it midway
  const day = document.documentElement.dataset.theme !== "dark";
  const t = clockDay !== day ? 0.5 : clockDay ? (h - 6) / 12 : ((h - 18 + 24) % 24) / 12;
  return { day, t };
}
