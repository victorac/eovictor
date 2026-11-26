<!-- A placeholder card while the sheet is on its way, washed by a slow tide of
     light. `index` varies its shape and staggers the tide. -->
<script lang="ts">
  let { index }: { index: number } = $props();
</script>

<div class="skel" aria-hidden="true" style:--d="{(index % 8) * 0.14}s">
  <span class="line line--meta"></span>
  <span class="line line--title"></span>
  <span class="line"></span>
  {#if index % 3 !== 2}<span class="line line--short"></span>{/if}
  {#if index % 3 === 1}
    <span class="line line--bar"></span>
  {:else}
    <span class="tags"><i></i><i></i></span>
  {/if}
</div>

<style>
  .skel {
    position: relative;
    break-inside: avoid;
    margin: 0 0 12px;
    overflow: hidden;
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 16px 16px 15px;
    background: var(--paper);
    border: 1px solid var(--paper-edge);
    border-radius: 14px;
    box-shadow: var(--shadow);
    animation: skel-in 0.7s ease both;
    animation-delay: var(--d);
  }
  .skel::before {
    content: "";
    position: absolute;
    top: 0;
    left: 16px;
    width: 26px;
    height: 3px;
    border-radius: 0 0 3px 3px;
    background: var(--track);
  }
  .skel::after {
    content: "";
    position: absolute;
    inset: 0;
    background: linear-gradient(
      100deg,
      transparent 25%,
      color-mix(in srgb, var(--ink) 9%, transparent) 50%,
      transparent 75%
    );
    transform: translateX(-100%);
    animation: skel-sweep 2.2s ease-in-out infinite;
    animation-delay: var(--d);
  }
  .line {
    display: block;
    height: 9px;
    border-radius: 5px;
    background: var(--track);
  }
  .line--title {
    height: 13px;
    width: 72%;
    margin-top: 2px;
  }
  .line--meta {
    width: 34%;
    height: 7px;
  }
  .line--short {
    width: 62%;
  }
  .line--bar {
    height: 4px;
    margin-top: 2px;
  }
  .tags {
    display: flex;
    gap: 6px;
    margin-top: 2px;
  }
  .tags i {
    width: 56px;
    height: 14px;
    border-radius: 999px;
    background: var(--track);
  }

  @keyframes skel-in {
    from {
      opacity: 0;
      transform: translateY(8px);
    }
  }
  @keyframes skel-sweep {
    60%,
    100% {
      transform: translateX(100%);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .skel,
    .skel::after {
      animation: none;
    }
  }
</style>
