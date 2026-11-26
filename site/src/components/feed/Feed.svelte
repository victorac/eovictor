<!-- The feed: a screen-sized board of cards. Cards flow down a column, then
     wrap to the top of the next one (newest top-left). Cards that don't fit go
     on further pages; the board never scrolls, it flips between pages.

     The cards come first from the last copy saved in the browser (or the
     fallback entries in content/feed.ts), then from the Google Sheet once it has
     loaded. One card is Card.svelte; flipping pages and pulling to refresh are
     in gestures.ts. -->
<script lang="ts">
  import { flushSync, onMount, untrack } from "svelte";
  import { SvelteSet } from "svelte/reactivity";
  import { gsap } from "gsap";
  import { Flip } from "gsap/Flip";
  import { fallbackFeed, SHEET_URL } from "../../content/feed";
  import { loadSheet, metaOf, sortFeed, type FeedEntry } from "../../lib/feed";
  import Card from "./Card.svelte";
  import Skeleton from "./Skeleton.svelte";
  import { attachGestures } from "./gestures";
  import { feedState, keeps, type Filter } from "./state.svelte";

  gsap.registerPlugin(Flip);

  // ── what is on the board ──────────────────────────────────────────────────
  let entries = $state.raw<FeedEntry[]>([]);
  let skeleton = $state(false); // placeholder cards while the sheet loads
  const open = new SvelteSet<number>(); // the cards that are expanded
  let filter = $state.raw<Filter>({ areas: [], projects: [] }); // as applied (it animates in)
  let page = $state(0);
  let pages = $state(1);
  let busy = $state(false);
  let refreshing = $state(false);
  let statusText = $state("");
  let phone = $state(false); // phones: every card is always open

  const showEmpty = $derived(
    !skeleton && entries.length > 0 && !entries.some((e) => keeps(filter, e.area.id, e.project)),
  );

  let board: HTMLElement;
  let cols: HTMLElement;
  let ptr: HTMLElement;
  let reduceMotion = false;
  const shown = () => [...cols.querySelectorAll<HTMLElement>(".post:not([hidden])")];

  let current = "";
  function render(list: FeedEntry[], animate = false) {
    const key = JSON.stringify(list);
    if (key === current) return;
    current = key;
    entries = list;
    skeleton = false;
    open.clear();
    busy = false;
    statusText = "";
    feedState.meta = metaOf(list); // the tag filter offers what the feed has
    flushSync();
    settle(undefined, true);

    // cards settle in like boats coming into harbour
    if (animate && !reduceMotion)
      gsap.from(shown(), {
        opacity: 0,
        y: 14,
        duration: 0.6,
        ease: "power2.out",
        stagger: 0.07,
        clearProps: "opacity,transform",
      });
  }

  // ── loading ───────────────────────────────────────────────────────────────
  // Placeholder cards while the sheet is on its way. They only appear if the
  // wait is noticeable, and once shown they stay long enough not to flicker.
  const SKELETON_AFTER = 150; // ms
  const SKELETON_MIN = 600; // ms
  const REFRESH_AFTER = 300; // ms before saved cards start to shimmer
  let skeletonShownAt = 0;

  function showSkeleton() {
    skeletonShownAt = performance.now();
    busy = true;
    statusText = "Loading what I'm working on…";
    current = "";
    entries = [];
    skeleton = true;
    flushSync();
    settle(undefined, true);
  }

  const CACHE_KEY = "feed:v1";
  const readCache = (): FeedEntry[] | null => {
    try {
      const v = JSON.parse(localStorage.getItem(CACHE_KEY) ?? "null");
      return Array.isArray(v) && v.length ? v : null;
    } catch {
      return null;
    }
  };
  const writeCache = (list: FeedEntry[]) => {
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify(list));
    } catch {
      /* private mode / full: just skip caching */
    }
  };

  // ── paging ────────────────────────────────────────────────────────────────
  // N columns fit the board exactly, so one page is board width + one gap.
  // A card's page follows from how far right its column sits.
  const GAP = 16;
  let step = 1;
  const pageOf = (p: HTMLElement) => Math.floor((p.offsetLeft + 2) / step);

  function measure() {
    step = board.clientWidth + GAP;
    const vis = shown();
    pages = vis.length ? pageOf(vis[vis.length - 1]) + 1 : 1;
  }

  let tween: gsap.core.Tween | null = null;
  function go(next: number, instant = false) {
    page = Math.max(0, Math.min(pages - 1, next));
    tween?.kill();
    const x = -page * step;
    if (instant || reduceMotion) gsap.set(cols, { x });
    else tween = gsap.to(cols, { x, duration: 0.6, ease: "power3.inOut" });
    // cards on other pages must not take focus (focusing would scroll the board)
    shown().forEach((p) => p.toggleAttribute("inert", pageOf(p) !== page));
    // the backdrop follows the page (the camera pans along on phones)
    document.documentElement.dataset.feedPage = String(page);
    document.documentElement.dataset.feedPages = String(pages);
    window.dispatchEvent(new CustomEvent("feed:page", { detail: { page, pages } }));
  }

  // re-measure after any change; optionally follow a card (or return to page 1)
  function settle(target?: HTMLElement | "first", instant = false) {
    measure();
    if (target === "first") go(0, instant);
    else if (target && !target.hidden) go(pageOf(target), instant);
    else go(page, instant);
  }

  const DUR = 0.45;
  const EASE = "power3.inOut";

  // Run `change` and slide every visible card from where it was to where it
  // ended up (cards change column when the flow reflows). Position only: a card's
  // size is never tweened, because in a column layout that would re-flow the
  // cards below it on every frame. A card that changes size itself (expanding)
  // is excluded: Flip would pin and ease its height, which moves everything
  // below it on top of Flip's own offsets.
  function reflow(change: () => void, after: () => void, onEnter?: (els: Element[]) => void, resized?: HTMLElement) {
    if (reduceMotion) {
      change();
      return after();
    }
    const others = () => shown().filter((p) => p !== resized);
    Flip.killFlipsOf(others());
    const state = Flip.getState(others());
    change();
    Flip.from(state, { duration: DUR, ease: EASE, simple: true, onEnter, onComplete: after });
  }

  // ── expand / collapse; if the card gets pushed to another page, follow it ─
  function toggle(i: number) {
    if (phone) return;
    const post = cols.querySelector<HTMLElement>(`.post[data-index="${i}"]`)!;
    const body = post.querySelector<HTMLElement>(".post__body")!;
    const opening = !open.has(i);
    const apply = () => {
      if (opening) open.add(i);
      else open.delete(i);
      flushSync();
    };

    if (reduceMotion) {
      apply();
      return settle(post);
    }

    const run = () => {
      gsap.killTweensOf([post, body]);
      const before = post.offsetHeight;
      reflow(apply, () => settle(post), undefined, post);
      if (opening) {
        // the card is already at its final size; the cards below slide down
        // while a clip uncovers the new part at the same pace
        const grown = post.offsetHeight - before;
        gsap.fromTo(
          post,
          { clipPath: `inset(0px 0px ${grown}px 0px round 14px)` },
          { clipPath: "inset(0px 0px 0px 0px round 14px)", duration: DUR, ease: EASE, clearProps: "clipPath" },
        );
      }
    };

    if (opening) run();
    else {
      // collapsing: fade the details out first, then close the gap
      gsap.to(body, {
        opacity: 0,
        duration: 0.15,
        onComplete: () => {
          gsap.set(body, { clearProps: "opacity" });
          run();
        },
      });
    }
  }

  // ── the tag filter (in the toolbar) ───────────────────────────────────────
  let fadeOut: gsap.core.Tween | null = null;
  function applyFilter(next: Filter) {
    const cards = [...cols.querySelectorAll<HTMLElement>(".post")];
    const keep = (p: HTMLElement) => {
      const e = entries[Number(p.dataset.index)];
      return keeps(next, e.area.id, e.project);
    };
    const leaving = cards.filter((p) => !p.hidden && !keep(p));
    const entering = cards.filter((p) => p.hidden && keep(p));
    if (!leaving.length && !entering.length) {
      filter = next;
      return;
    }

    fadeOut?.progress(1);
    const apply = () =>
      reflow(
        () => {
          filter = next;
          flushSync();
        },
        () => settle("first"),
        (els) => gsap.fromTo(els, { opacity: 0 }, { opacity: 1, duration: 0.35 }),
      );
    if (leaving.length && !reduceMotion) {
      fadeOut = gsap.to(leaving, {
        opacity: 0,
        duration: 0.2,
        onComplete: () => {
          gsap.set(leaving, { clearProps: "opacity" });
          apply();
        },
      });
    } else apply();
  }
  $effect(() => {
    const next = feedState.filter;
    // after this update: the cards are moved by hand, outside Svelte's own pass
    untrack(() => queueMicrotask(() => applyFilter(next)));
  });

  // ── go ────────────────────────────────────────────────────────────────────
  onMount(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    reduceMotion = motion.matches;
    motion.addEventListener("change", () => (reduceMotion = motion.matches));
    const narrow = window.matchMedia("(max-width: 600px)");
    phone = narrow.matches;
    narrow.addEventListener("change", () => {
      phone = narrow.matches;
      flushSync();
      settle(undefined, true); // card heights changed
    });

    const resizeObserver = new ResizeObserver(() => settle(undefined, true));
    resizeObserver.observe(board);
    document.fonts?.ready.then(() => settle(undefined, true));

    // Dev-only knobs: `?sheet=<csv url>` previews a draft sheet, `?delay=<ms>`
    // slows the sheet down so the loading state can be seen.
    const params = new URLSearchParams(location.search);
    const sheetUrl = (import.meta.env.DEV && params.get("sheet")) || SHEET_URL;
    const delay = import.meta.env.DEV ? Number(params.get("delay")) || 0 : 0;
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

    // re-read the sheet now (pull to refresh)
    async function refreshNow(): Promise<"updated" | "same"> {
      if (!sheetUrl) return "same"; // nothing to re-read: only the built-in cards
      if (delay) await sleep(delay);
      const list = await loadSheet(sheetUrl);
      if (!list.length) throw new Error("the sheet has no usable rows");
      const sorted = sortFeed(list);
      writeCache(sorted);
      const changed = JSON.stringify(sorted) !== current;
      render(sorted, changed);
      return changed ? "updated" : "same";
    }

    const detach = attachGestures({
      board,
      cols,
      ptr,
      page: () => page,
      pages: () => pages,
      go,
      refresh: refreshNow,
      setRefreshing(on, message) {
        refreshing = busy = on;
        if (message) statusText = message;
      },
    });

    if (!sheetUrl) render(fallbackFeed);
    else {
      // seen it before: show the last copy at once and refresh quietly behind it
      const cached = readCache();
      let skeletonTimer = 0;
      let refreshTimer = 0;
      let refreshShownAt = 0;
      if (cached) {
        render(cached);
        // a refresh that takes a moment gets the same soft shimmer, over the
        // cards that are already there
        refreshTimer = window.setTimeout(() => {
          refreshShownAt = performance.now();
          refreshing = busy = true;
        }, REFRESH_AFTER);
      } else {
        skeletonTimer = window.setTimeout(showSkeleton, SKELETON_AFTER);
      }
      const endRefresh = async () => {
        window.clearTimeout(refreshTimer);
        if (!refreshShownAt) return;
        const wait = SKELETON_MIN - (performance.now() - refreshShownAt);
        if (wait > 0) await sleep(wait);
        refreshing = busy = false;
      };

      (async () => {
        if (delay) await sleep(delay);
        return loadSheet(sheetUrl);
      })()
        .then(async (list) => {
          window.clearTimeout(skeletonTimer);
          if (!list.length) throw new Error("the sheet has no usable rows");
          const sorted = sortFeed(list);
          writeCache(sorted);
          const wait = skeletonShownAt ? SKELETON_MIN - (performance.now() - skeletonShownAt) : 0;
          if (wait > 0) await sleep(wait);
          await endRefresh();
          render(sorted, !cached);
        })
        .catch((err) => {
          window.clearTimeout(skeletonTimer);
          endRefresh();
          console.warn(`feed: couldn't load the sheet, keeping the ${cached ? "saved" : "built-in"} cards:`, err);
          if (!cached) render(fallbackFeed, true);
        });
    }

    return () => {
      detach();
      resizeObserver.disconnect();
    };
  });
</script>

<section class="feed" class:is-refreshing={refreshing} aria-label="What I'm working on" aria-busy={busy || undefined}>
  <p class="sr-only" role="status">{statusText}</p>
  <!-- shown while pulling down on the first page (touch): pull to re-read the sheet -->
  <div class="ptr" aria-hidden="true" bind:this={ptr}>
    <svg class="ptr__arrow" viewBox="0 0 16 16" width="14" height="14">
      <path d="M8 2v11M3.5 8.5L8 13l4.5-4.5"></path>
    </svg>
    <span class="ptr__text">Pull to refresh</span>
  </div>
  <div class="board" bind:this={board} onscroll={() => (board.scrollLeft = 0)}>
    <div class="cols" bind:this={cols}>
      {#if skeleton}
        {#each { length: 16 }, i}<Skeleton index={i} />{/each}
      {:else}
        {#each entries as e, i}
          <Card
            entry={e}
            index={i}
            open={open.has(i)}
            {phone}
            hidden={!keeps(filter, e.area.id, e.project)}
            ontoggle={() => toggle(i)}
          />
        {/each}
      {/if}
    </div>
    {#if showEmpty}<p class="empty">Nothing matches those tags.</p>{/if}
  </div>
  {#if pages > 1}
    <nav class="pager" aria-label="Pages">
      {#each { length: pages }, i}
        <button class="dot" aria-label="Page {i + 1} of {pages}" aria-current={i === page} onclick={() => go(i)}
        ></button>
      {/each}
    </nav>
  {/if}
</section>

<style>
  .feed {
    position: fixed;
    inset: 68px 20px 40px;
    z-index: 7; /* above the map's city clock (6) */
    pointer-events: none;
    transition:
      opacity 0.6s ease,
      visibility 0.6s;
  }
  :global([data-view="about"]) .feed {
    opacity: 0;
    visibility: hidden;
  }
  .board {
    position: relative;
    height: 100%;
    overflow: hidden;
    touch-action: none;
  }

  /* fixed-height columns; whole pages of columns are slid into view */
  .cols {
    position: relative;
    height: 100%;
    column-width: 250px;
    column-gap: 16px;
    column-fill: auto;
    will-change: transform;
  }

  .empty {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    margin: 0;
    color: var(--dim);
    font: italic 1.1rem var(--serif);
  }

  .pager {
    position: absolute;
    left: 0;
    right: 0;
    bottom: -28px;
    display: flex;
    justify-content: center;
    gap: 7px;
    pointer-events: auto;
  }
  .dot {
    width: 8px;
    height: 8px;
    padding: 0;
    border-radius: 50%;
    border: 1px solid var(--dim);
    background: none;
    cursor: pointer;
  }
  .dot[aria-current="true"] {
    background: var(--ink);
    border-color: var(--ink);
  }

  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  /* pull to refresh: gestures.ts moves it and sets is-ready / is-busy / is-done */
  .ptr {
    position: absolute;
    top: -2px;
    left: 50%;
    z-index: 5;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 7px 14px;
    border-radius: 999px;
    background: var(--paper);
    border: 1px solid var(--paper-edge);
    box-shadow: var(--shadow);
    color: var(--ink);
    font: 500 0.78rem / 1 var(--sans);
    pointer-events: none;
    opacity: 0;
    transform: translate(-50%, calc(var(--pull, 0px) - 46px));
    will-change: transform, opacity;
  }
  .ptr:global(.is-busy),
  .ptr:global(.is-done) {
    transition:
      opacity 0.2s ease,
      transform 0.25s ease;
  }
  .ptr__arrow {
    fill: none;
    stroke: currentColor;
    stroke-width: 1.8;
    stroke-linecap: round;
    stroke-linejoin: round;
    transition: transform 0.2s ease;
  }
  .ptr:global(.is-ready) .ptr__arrow {
    transform: rotate(180deg);
  }
  .ptr:global(.is-busy) .ptr__arrow,
  .ptr:global(.is-done) .ptr__arrow {
    display: none;
  }
  .ptr:global(.is-busy)::before {
    content: "";
    width: 13px;
    height: 13px;
    border-radius: 50%;
    border: 2px solid var(--track);
    border-top-color: var(--hot);
    animation: ptr-spin 0.8s linear infinite;
  }
  @keyframes ptr-spin {
    to {
      transform: rotate(360deg);
    }
  }
</style>
