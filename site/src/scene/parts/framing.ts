// Framing: the camera reproduces the drawing's own view, an SVG with
// "xMidYMax slice", scaled until it covers the box, centred across and anchored
// at the bottom. On a phone only part of the scene fits; as the feed is paged,
// the camera slides along the coast: village and church, then the canoe, then
// the island.
import type { PerspectiveCamera, WebGLRenderer } from "three";
import { EYE, F, HORIZON, VB_H, VB_W } from "../world";
import type { Sea } from "./sea";

export function createFraming(canvas: HTMLCanvasElement, renderer: WebGLRenderer, camera: PerspectiveCamera, sea: Sea) {
  const phone = matchMedia("(max-width: 600px)");
  const view = { w: 1, h: 1, s: 1, horizonPx: 1 };
  let panNow = VB_W / 2; // which drawing column the camera is centred on
  let panTo = VB_W / 2;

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
    // the sun and moon sit in the scene, not on the screen: the page places them
    // from these (px per drawing unit, and how far the pan is from the middle)
    const sky = canvas.parentElement;
    sky?.style.setProperty("--ps", view.s.toFixed(5));
    sky?.style.setProperty("--pc", (VB_W / 2 - panNow).toFixed(2));
  };

  /** fit the canvas: on load and whenever it is resized */
  const fit = () => {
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
    sea.setPixel(1 / (s * renderer.getPixelRatio()));
    applyView();
  };

  const onPage = () => (panTo = feedPan());
  window.addEventListener("feed:page", onPage);

  return {
    fit,
    /** every frame: the slight sway of standing on a pier, and the glide toward the page's part of the coast */
    update(t: number, dt: number) {
      camera.position.set(Math.sin(t * 0.05) * 0.18, EYE, 0);
      camera.lookAt(camera.position.x, EYE, -10);
      sea.setCameraX(camera.position.x);
      if (Math.abs(panTo - panNow) > 0.05) {
        panNow += (panTo - panNow) * Math.min(1, dt * 2.2);
        applyView();
      }
    },
    dispose: () => window.removeEventListener("feed:page", onPage),
  };
}
