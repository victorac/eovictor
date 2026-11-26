<!-- One card of the feed: a small piece of paper with a little tinted mark on
     its edge. Click the head to open it (on phones every card is always open).
     Everything from the sheet goes in as text, never as HTML. -->
<script lang="ts">
  import { areaColor, type FeedEntry } from "../../lib/feed";

  interface Props {
    entry: FeedEntry;
    /** its place in the feed: staggers the loading shimmer, and names its body */
    index: number;
    open?: boolean;
    /** phones: always open, nothing to toggle */
    phone?: boolean;
    /** filtered out */
    hidden?: boolean;
    ontoggle?: () => void;
  }
  let { entry: e, index, open = false, phone = false, hidden = false, ontoggle }: Props = $props();

  const STATUS_LABEL = {
    project: { "in-progress": "In progress", done: "Shipped", paused: "Paused" },
    book: { "in-progress": "Reading", done: "Finished", paused: "On hold" },
    language: { "in-progress": "Learning", done: "Learned", paused: "Paused" },
  } as Record<FeedEntry["kind"], Record<string, string>>;

  const thisYear = new Date().getFullYear();
  const fmtDate = (iso: string) => {
    const d = new Date(iso + "T00:00:00");
    return d.toLocaleDateString("en", {
      month: "short",
      day: "numeric",
      ...(d.getFullYear() !== thisYear && { year: "numeric" }),
    });
  };

  const done = $derived(e.checklist.filter((c) => c.done).length);
  const pct = $derived(Math.round(e.progress ?? 0));
  const hasBody = $derived(!!e.image || e.details.length > 0 || e.checklist.length > 0 || !!e.link);
</script>

<article
  class="post post--{e.kind}"
  class:is-open={open}
  data-index={index}
  {hidden}
  style:--tint={areaColor(e.area.id)}
  style:--d="{(index % 8) * 0.14}s"
>
  <button
    class="post__head"
    aria-expanded={phone || open}
    aria-disabled={phone || undefined}
    aria-controls="post-{index}"
    onclick={ontoggle}
  >
    <span class="post__meta">
      <span class="post__status post__status--{e.status}">{STATUS_LABEL[e.kind][e.status]}</span>
      {#if e.date}<time datetime={e.date}>{fmtDate(e.date)}</time>{/if}
    </span>
    <span class="post__title">{e.title}</span>
    {#if e.subtitle}<span class="post__sub">{e.subtitle}</span>{/if}
    {#if e.summary}<span class="post__summary">{e.summary}</span>{/if}

    <!-- progress: pips for a checklist, or a bar for a percentage -->
    {#if e.checklist.length}
      <span class="progress">
        <span class="pips" role="img" aria-label="{done} of {e.checklist.length} done">
          {#each e.checklist as c}<i class:on={c.done}></i>{/each}
        </span>
        <span class="progress__label">{done}/{e.checklist.length}</span>
      </span>
    {:else if e.progress !== null}
      <span class="progress">
        <span class="bar" role="progressbar" aria-valuenow={pct} aria-valuemin="0" aria-valuemax="100">
          <i style:width="{pct}%"></i>
        </span>
        <span class="progress__label">{e.progressLabel ? `${e.progressLabel} · ${pct}%` : `${pct}%`}</span>
      </span>
    {/if}

    <span class="post__tags">
      {#if e.project}<span class="tag">{e.project}</span>{/if}
      <span class="tag tag--area">{e.area.label}</span>
    </span>
    <span class="post__chev" aria-hidden="true">+</span>
  </button>

  <div class="post__body" class:post__body--empty={!hasBody} id="post-{index}" hidden={!open}>
    {#if e.image}<img src={e.image.src} alt={e.image.alt} loading="lazy" />{/if}
    {#each e.details as p}<p>{p}</p>{/each}
    {#if e.checklist.length}
      <ul class="checklist">
        {#each e.checklist as c}<li class:done={c.done}>{c.text}</li>{/each}
      </ul>
    {/if}
    {#if e.link}
      <p class="post__links">
        <a href={e.link.href} target="_blank" rel="noopener noreferrer">{e.link.label} ↗</a>
      </p>
    {/if}
    {#if !hasBody}<p class="post__none">Nothing more to say yet.</p>{/if}
  </div>
</article>

<style>
  .post {
    --tint: var(--ink);
    position: relative;
    break-inside: avoid;
    margin: 0 0 12px;
    overflow: hidden;
    background: var(--paper);
    border: 1px solid var(--paper-edge);
    border-radius: 14px;
    box-shadow: var(--shadow);
    pointer-events: auto;
    color: var(--ink);
    font-family: var(--sans);
    transition: border-color 0.2s ease;
  }
  .post[hidden] {
    display: none;
  }
  .post::before {
    content: "";
    position: absolute;
    top: 0;
    left: 16px;
    width: 26px;
    height: 3px;
    border-radius: 0 0 3px 3px;
    background: var(--tint);
  }
  .post:hover,
  .post:focus-within {
    border-color: color-mix(in srgb, var(--tint) 45%, var(--paper-edge));
  }

  .post__head {
    all: unset;
    box-sizing: border-box;
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 4px;
    width: 100%;
    padding: 13px 16px 12px 16px;
    cursor: pointer;
  }
  .post__head:focus-visible {
    outline: 2px solid var(--tint);
    outline-offset: -3px;
    border-radius: 12px;
  }

  .post__meta {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 9px;
    font-size: 0.66rem;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--dim);
  }
  .post__status {
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }
  .post__status::before {
    content: "";
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--dim);
  }
  .post__status--in-progress {
    color: var(--ink);
  }
  .post__status--in-progress::before {
    background: var(--hot);
  }
  .post__status--done::before {
    background: var(--cool);
  }

  .post__title {
    margin-top: 2px;
    font: 600 1.02rem / 1.25 var(--serif);
    letter-spacing: -0.005em;
  }
  .post__sub {
    font-size: 0.76rem;
    color: var(--dim);
  }
  .post__summary {
    font-size: 0.82rem;
    line-height: 1.45;
    color: color-mix(in srgb, var(--ink) 82%, transparent);
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .is-open .post__summary {
    -webkit-line-clamp: unset;
    line-clamp: unset;
    display: block;
  }

  .progress {
    display: flex;
    align-items: center;
    gap: 9px;
    margin-top: 4px;
    font-size: 0.68rem;
    color: var(--dim);
  }
  .bar {
    flex: 1;
    height: 4px;
    border-radius: 2px;
    background: var(--track);
    overflow: hidden;
  }
  .bar i {
    display: block;
    height: 100%;
    border-radius: 2px;
    background: var(--tint);
  }
  .pips {
    flex: 1;
    display: flex;
    gap: 3px;
  }
  .pips i {
    flex: 1;
    height: 4px;
    border-radius: 2px;
    background: var(--track);
  }
  .pips i.on {
    background: var(--tint);
  }
  .progress__label {
    font-family: var(--mono);
    white-space: nowrap;
  }

  /* card kinds */
  .post--book {
    border-left: 3px solid var(--tint);
  }
  .post--book::before {
    display: none;
  }
  .post--book .post__title {
    font-style: italic;
  }
  .post--language .post__title {
    font-family: var(--mono);
    font-weight: 500;
    font-size: 0.95rem;
  }

  .post__tags {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
    margin-top: 5px;
    padding-right: 22px; /* room for the +/x in the corner */
  }
  .tag {
    font-size: 0.66rem;
    line-height: 1.55;
    padding: 0 8px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--ink) 6%, transparent);
    color: color-mix(in srgb, var(--ink) 70%, transparent);
  }
  .tag--area {
    background: color-mix(in srgb, var(--tint) 15%, transparent);
    color: color-mix(in srgb, var(--tint) 70%, var(--ink));
  }

  .post__chev {
    position: absolute;
    bottom: 8px;
    right: 12px;
    font: 300 1.2rem/1 var(--sans);
    color: var(--dim);
    transition: transform 0.25s ease;
  }
  .is-open .post__chev {
    transform: rotate(45deg);
    color: var(--tint);
  }

  .post__body {
    max-height: 32vh; /* an expanded card must never outgrow its column */
    overflow-y: auto;
    touch-action: pan-y;
    padding: 0 16px 13px;
    font-size: 0.84rem;
    line-height: 1.55;
  }
  .post__body[hidden] {
    display: none;
  }
  .post__body p {
    margin: 0 0 0.6em;
  }
  .post__body img {
    display: block;
    width: 100%;
    border-radius: 8px;
    margin-bottom: 0.6em;
  }
  .checklist {
    list-style: none;
    margin: 0 0 0.6em;
    padding: 0;
  }
  .checklist li::before {
    content: "○";
    display: inline-block;
    width: 1.3em;
    color: var(--dim);
  }
  .checklist li.done {
    color: var(--dim);
    text-decoration: line-through;
  }
  .checklist li.done::before {
    content: "✓";
    color: var(--tint);
  }
  .post__links a {
    color: color-mix(in srgb, var(--tint) 75%, var(--ink));
    margin-right: 12px;
    text-decoration: none;
    border-bottom: 1px solid color-mix(in srgb, var(--tint) 40%, transparent);
  }
  .post__none {
    color: var(--dim);
  }

  /* refreshing: the cards stay on screen while the sheet is re-read, and a
     soft sweep of light washes over them */
  :global(.is-refreshing) .post::after {
    content: "";
    position: absolute;
    inset: 0;
    pointer-events: none;
    background: linear-gradient(
      100deg,
      transparent 25%,
      color-mix(in srgb, var(--ink) 13%, transparent) 50%,
      transparent 75%
    );
    transform: translateX(-100%);
    animation: sweep 2.2s ease-in-out infinite;
    animation-delay: var(--d, 0s);
  }
  @keyframes sweep {
    60%,
    100% {
      transform: translateX(100%);
    }
  }

  /* Phones: cards are always expanded. Expanding one could push it into another
     column or page, which is confusing, so there is nothing to toggle. */
  @media (max-width: 600px) {
    .post__body,
    .post__body[hidden] {
      display: block;
      max-height: 45vh; /* a very long card still scrolls inside itself */
    }
    .post__body--empty,
    .post__body--empty[hidden] {
      display: none;
    }
    .post__chev {
      display: none;
    }
    .post__head {
      cursor: default;
      padding-right: 16px;
    }
    .post__tags {
      padding-right: 0;
    }
    .post__summary {
      -webkit-line-clamp: unset;
      line-clamp: unset;
      display: block;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .post,
    .post__chev {
      transition: none;
    }
    :global(.is-refreshing) .post::after {
      animation: none;
    }
  }
</style>
