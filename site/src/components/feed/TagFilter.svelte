<!-- The filter in the toolbar. Its chips are whatever areas and projects the
     feed has now (the sheet decides); ticking them filters the feed. They talk
     through state.svelte.ts. -->
<script lang="ts">
  import { untrack } from "svelte";
  import { SvelteSet } from "svelte/reactivity";
  import { feedState } from "./state.svelte";

  let open = $state(false);
  const selected = { areas: new SvelteSet<string>(), projects: new SvelteSet<string>() };
  const count = $derived(selected.areas.size + selected.projects.size);
  let root: HTMLElement;
  let btn: HTMLButtonElement;

  function publish() {
    feedState.filter = { areas: [...selected.areas], projects: [...selected.projects] };
  }

  function flip(group: "areas" | "projects", value: string) {
    if (selected[group].has(value)) selected[group].delete(value);
    else selected[group].add(value);
    publish();
  }
  function clear() {
    selected.areas.clear();
    selected.projects.clear();
    publish();
  }

  // drop selections that no longer exist (the sheet changed)
  $effect(() => {
    const meta = feedState.meta;
    untrack(() => {
      const before = count;
      const areaIds = new Set(meta.areas.map((a) => a.id));
      [...selected.areas].forEach((a) => !areaIds.has(a) && selected.areas.delete(a));
      [...selected.projects].forEach((p) => !meta.projects.includes(p) && selected.projects.delete(p));
      if (count !== before) publish();
    });
  });

  function onpointerdown(e: PointerEvent) {
    if (open && !root.contains(e.target as Node)) open = false;
  }
  function onkeydown(e: KeyboardEvent) {
    if (e.key === "Escape" && open) {
      open = false;
      btn.focus();
    }
  }
</script>

<svelte:document {onpointerdown} {onkeydown} />

<div class="tagfilter" bind:this={root}>
  <button
    class="btn"
    aria-haspopup="true"
    aria-expanded={open}
    aria-controls="tagfilter-panel"
    aria-label="Filter the feed by tag"
    bind:this={btn}
    onclick={() => (open = !open)}
  >
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
      <path d="M3 5h18l-7 8v6l-4 2v-8z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"
      ></path>
    </svg>
    <span class="label">Filter</span>
    {#if count}<span class="count">{count}</span>{/if}
  </button>

  <!-- .tagfilter__panel: the feed leaves the wheel and keys alone in here -->
  <div class="panel tagfilter__panel" id="tagfilter-panel" hidden={!open}>
    {#if feedState.meta.areas.length}
      <fieldset>
        <legend>Area</legend>
        {#each feedState.meta.areas as a (a.id)}
          <button
            type="button"
            class="chip"
            style:--tint={a.color}
            aria-pressed={selected.areas.has(a.id)}
            onclick={() => flip("areas", a.id)}>{a.label}</button
          >
        {/each}
      </fieldset>
    {/if}
    {#if feedState.meta.projects.length}
      <fieldset>
        <legend>Project</legend>
        {#each feedState.meta.projects as p (p)}
          <button
            type="button"
            class="chip"
            aria-pressed={selected.projects.has(p)}
            onclick={() => flip("projects", p)}>{p}</button
          >
        {/each}
      </fieldset>
    {/if}
    {#if count}<button class="clear" type="button" onclick={clear}>Clear</button>{/if}
  </div>
</div>

<style>
  .btn {
    display: flex;
    align-items: center;
    gap: 6px;
    background: none;
    border: none;
    color: var(--ink);
    font: 400 0.85rem var(--sans);
    cursor: pointer;
    padding: 6px 4px;
  }
  .count {
    min-width: 18px;
    height: 18px;
    padding: 0 5px;
    border-radius: 9px;
    background: var(--hot);
    color: var(--bg);
    font-size: 11px;
    font-weight: 700;
    line-height: 18px;
    text-align: center;
  }
  .label {
    display: none;
  }
  @media (min-width: 768px) {
    .label {
      display: inline;
    }
  }

  .panel {
    position: absolute;
    top: calc(100% + 10px);
    left: 50%;
    transform: translateX(-50%);
    width: min(360px, 92vw);
    padding: 14px 16px 16px;
    border-radius: 18px;
    background: var(--paper);
    -webkit-backdrop-filter: blur(12px);
    backdrop-filter: blur(12px);
    border: 1px solid var(--paper-edge);
    box-shadow: var(--shadow);
    color: var(--ink);
    font-family: var(--sans);
  }
  /* on phones the panel is pinned to the screen edges, so it can never overflow
     however narrow the toolbar is */
  @media (max-width: 640px) {
    .panel {
      position: fixed;
      top: 66px;
      left: 8px;
      right: 8px;
      width: auto;
      transform: none;
      max-height: calc(100vh - 82px);
      max-height: calc(100dvh - 82px);
      overflow-y: auto;
    }
  }
  .panel[hidden] {
    display: none;
  }
  fieldset {
    border: none;
    margin: 0 0 12px;
    padding: 0;
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  legend {
    float: left;
    width: 100%;
    margin-bottom: 6px;
    padding: 0;
    font-size: 0.72rem;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--dim);
  }
  .chip {
    --tint: var(--ink);
    font: 400 0.8rem var(--sans);
    color: var(--ink);
    background: none;
    border: 1px solid color-mix(in srgb, var(--ink) 20%, transparent);
    border-radius: 999px;
    padding: 4px 11px;
    cursor: pointer;
    transition:
      background 0.15s,
      border-color 0.15s;
  }
  .chip:hover {
    border-color: var(--tint);
  }
  .chip[aria-pressed="true"] {
    background: color-mix(in srgb, var(--tint) 22%, transparent);
    border-color: var(--tint);
  }
  .clear {
    background: none;
    border: none;
    padding: 0;
    color: var(--dim);
    font: 400 0.8rem var(--sans);
    text-decoration: underline;
    cursor: pointer;
  }
</style>
