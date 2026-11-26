// Flipping the feed's pages with the wheel, the keys and a swipe, and pulling
// down on the first page to re-read the sheet (touch). Kept apart from
// Feed.svelte, which says what is on the board; this is how you move around it.
import { gsap } from "gsap";

export interface Board {
  board: HTMLElement;
  cols: HTMLElement;
  /** the "Pull to refresh" pill */
  ptr: HTMLElement;
  page(): number;
  pages(): number;
  go(page: number): void;
  /** re-read the sheet; throws if it can't */
  refresh(): Promise<"updated" | "same">;
  /** the soft sweep over the cards, and what a screen reader hears */
  setRefreshing(on: boolean, message?: string): void;
}

const PULL_AT = 70; // px of pull before letting go refreshes

/** Listen for the gestures; returns a function that stops listening. */
export function attachGestures(b: Board): () => void {
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const inAbout = () => document.documentElement.dataset.view === "about";
  const ac = new AbortController();
  const on = <K extends keyof WindowEventMap>(
    type: K,
    fn: (e: WindowEventMap[K]) => void,
    opts: AddEventListenerOptions = {},
  ) => window.addEventListener(type, fn, { ...opts, signal: ac.signal });

  // a card that can still scroll in that direction takes the wheel / swipe
  const scrollableBody = (t: EventTarget | null, dy: number) => {
    const body = (t as HTMLElement | null)?.closest?.<HTMLElement>(".post__body");
    if (!body || body.scrollHeight <= body.clientHeight) return false;
    return dy > 0 ? body.scrollTop + body.clientHeight < body.scrollHeight - 1 : body.scrollTop > 0;
  };

  // ── wheel ──────────────────────────────────────────────────────────────────
  // A trackpad flick keeps firing for a while: one gesture = one page. While
  // locked, events keep extending the lock until they stop (or a hard cap).
  let lockUntil = 0;
  let lockStart = 0;
  let sum = 0;
  on(
    "wheel",
    (e) => {
      if (e.ctrlKey || inAbout()) return;
      const d = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      if (Math.abs(d) < 2) return;
      if ((e.target as HTMLElement).closest?.(".tagfilter__panel")) return;
      if (scrollableBody(e.target, d)) return;
      e.preventDefault();
      const now = performance.now();
      if (now < lockUntil) {
        lockUntil = Math.min(now + 150, lockStart + 1500);
        return;
      }
      sum = Math.sign(sum) === Math.sign(d) ? sum + d : d;
      if (Math.abs(sum) < 40) return;
      b.go(b.page() + Math.sign(sum));
      sum = 0;
      lockStart = now;
      lockUntil = now + 650;
    },
    { passive: false },
  );

  // ── keys ───────────────────────────────────────────────────────────────────
  on("keydown", (e) => {
    if (inAbout()) return;
    const t = e.target as HTMLElement | null;
    if (t?.closest?.("input, textarea, select, [contenteditable], .tagfilter__panel")) return;
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (["ArrowRight", "ArrowDown", "PageDown"].includes(e.key)) b.go(b.page() + 1);
    else if (["ArrowLeft", "ArrowUp", "PageUp"].includes(e.key)) b.go(b.page() - 1);
    else if (e.key === "Home") b.go(0);
    else if (e.key === "End") b.go(b.pages() - 1);
    else return;
    e.preventDefault();
  });

  // ── pull to refresh ────────────────────────────────────────────────────────
  // Re-reads the sheet. The page itself is not reloaded: its code only changes
  // when the site is deployed.
  const ptrText = b.ptr.querySelector<HTMLElement>(".ptr__text")!;
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  let pull = 0;
  let pulling = false;
  let armed = false;
  let refreshing = false;

  function showPull(dy: number) {
    pull = Math.min(dy, 130);
    const eased = pull * 0.55; // resistance
    b.ptr.style.setProperty("--pull", `${eased}px`);
    b.ptr.style.opacity = String(Math.min(1, pull / 50));
    b.ptr.classList.toggle("is-ready", pull >= PULL_AT);
    ptrText.textContent = pull >= PULL_AT ? "Release to refresh" : "Pull to refresh";
    if (!reduceMotion.matches) gsap.set(b.cols, { y: eased * 0.5 });
  }
  function hidePull() {
    b.ptr.style.opacity = "0";
    b.ptr.style.setProperty("--pull", "0px");
    b.ptr.classList.remove("is-ready", "is-busy", "is-done");
    gsap.to(b.cols, { y: 0, duration: reduceMotion.matches ? 0 : 0.3, ease: "power2.out" });
  }

  async function runRefresh() {
    refreshing = true;
    b.ptr.classList.add("is-busy");
    ptrText.textContent = "Refreshing…";
    b.ptr.style.opacity = "1";
    b.ptr.style.setProperty("--pull", "34px");
    if (!reduceMotion.matches) gsap.to(b.cols, { y: 18, duration: 0.25 });
    b.setRefreshing(true, "Refreshing…");

    const t0 = performance.now();
    let result: "updated" | "same" | "failed" = "same";
    try {
      result = await b.refresh();
    } catch (err) {
      console.warn("feed: couldn't refresh from the sheet:", err);
      result = "failed";
    }
    const wait = 700 - (performance.now() - t0); // long enough to be seen
    if (wait > 0) await sleep(wait);

    const msg = result === "failed" ? "Couldn't refresh" : result === "updated" ? "Updated" : "Up to date";
    b.setRefreshing(false, msg);
    ptrText.textContent = msg;
    b.ptr.classList.remove("is-busy");
    b.ptr.classList.add("is-done");
    await sleep(900);
    hidePull();
    refreshing = false;
  }

  // ── touch: swipe between pages, or pull ────────────────────────────────────
  let sx = 0;
  let sy = 0;
  on(
    "touchstart",
    (e) => {
      sx = e.touches[0].clientX;
      sy = e.touches[0].clientY;
      pulling = false;
      armed = !refreshing && !inAbout() && b.page() === 0 && sy >= b.board.getBoundingClientRect().top - 40;
    },
    { passive: true },
  );
  on(
    "touchmove",
    (e) => {
      if (!armed) return;
      const dy = e.touches[0].clientY - sy;
      const dx = e.touches[0].clientX - sx;
      if (!pulling) {
        // a clear downward drag starts a pull; anything else is a normal swipe
        if (dy > 12 && dy > Math.abs(dx) * 1.3) pulling = true;
        else {
          if (dy < -8 || Math.abs(dx) > 12) armed = false;
          return;
        }
      }
      showPull(dy - 12);
    },
    { passive: true },
  );
  on("touchcancel", () => {
    if (pulling) hidePull();
    pulling = false;
    armed = false;
  });
  on(
    "touchend",
    (e) => {
      if (pulling) {
        pulling = false;
        armed = false;
        if (pull >= PULL_AT) void runRefresh();
        else hidePull();
        pull = 0;
        return; // a pull is not a page swipe
      }
      if (inAbout()) return;
      const dx = sx - e.changedTouches[0].clientX;
      const dy = sy - e.changedTouches[0].clientY;
      const d = Math.abs(dx) > Math.abs(dy) ? dx : dy;
      if (Math.abs(d) > 50) b.go(b.page() + Math.sign(d));
    },
    { passive: true },
  );

  return () => ac.abort();
}
