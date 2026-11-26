# site/ — eovictor.com

Astro 6 static site, one page. README.md has the map of where things are; read it first.

## Working on it

- `npm run dev` (port 4321), `npm run check` (types, must stay at 0 errors), `npm run build`.
- Check changes in the browser, at phone width (375px) as well as desktop. The playground at
  `/dev` shows phone, tablet and desktop frames and every feed card at once.
- **Pushing `main` deploys the live site** (S3 + CloudFront). Commit when asked; never push
  unless the user says so.
- Commit messages: `site: <what changed>`, lower case.

## Conventions

- Personal details (name, links, email, greetings, the feed sheet URL) live only in
  `src/site.config.ts`. Don't write them into components.
- Colours come only from the CSS variables in `src/styles/globals.css`, in both themes
  (`<html data-theme="light|dark">`). The 3D scene reads the same variables
  (`src/scene/parts/palette.ts`).
- Styles are scoped to their component. Use `:global(...)` only for page state set on
  `<html>` (`data-view`, `data-theme`) or classes added from script.
- The feed and tag filter are Svelte 5 (runes) islands in `src/components/feed/`, sharing
  state through `state.svelte.ts`. Everything from the sheet is rendered as text, never HTML.
- The page has two views by hash: `#feed` (default) and `#about`, set as `data-view` on `<html>`
  (inline script in `Layout.astro`, router in `pages/index.astro`).

## The bay (3D backdrop)

- Runs on the **viewer's local time**, like the sun and moon. `src/scene/world.ts` and
  `src/scene/people.ts` are pure functions of the local time: no stored state, no
  `Math.random()`; variety comes from generators seeded by the local date and time slot.
  Keep it that way, so a reload shows the same moment.
- Preview a moment with `?at=HH:MM` (or `?t=<seconds>`); `?theme=light|dark` overrides the theme.
- Tunable numbers go in `src/scene/settings.ts`. Each drawn part is a file in
  `src/scene/parts/` returning `{ update(frame), recolor?(palette, dark) }`.
- Models are generated: `art/build_town.py` rebuilds `art/town.blend`, `public/scene/town.glb`
  and `public/scene/village.json` from scratch (run it in Blender). Don't edit the .glb by hand.
  Its camera numbers (F, EYE, HORIZON, 2400x300 view) must match `src/scene/world.ts`.
