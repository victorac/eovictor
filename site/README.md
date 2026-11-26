# eovictor.com

A one-page site: a feed of what I'm working on (from a Google Sheet), an About view
over a map of São Paulo, and a living coastal village behind it all. Built with
[Astro](https://docs.astro.build), with the feed as a [Svelte](https://svelte.dev)
component and the backdrop in three.js.

## Where to change things

| To change | Edit |
| --- | --- |
| Name, role, email, links, the toolbar greetings, the feed's sheet | `src/site.config.ts` |
| Colours, fonts, day and night | `src/styles/globals.css` (CSS variables; everything uses them, the 3D scene too) |
| A feed card | `src/components/feed/Card.svelte` (markup and its own styles) |
| The feed board: paging, loading, filtering | `src/components/feed/Feed.svelte`, `gestures.ts`, `TagFilter.svelte` |
| The toolbar, the About card | `src/components/Toolbar.astro`, `src/components/About.astro` |
| The map behind About | `src/components/citymap/` (`CityMap.astro` markup and styles, `map.ts` drawing) |
| The bay: waves, clouds, gulls, fishing trips, fish, villagers | `src/scene/settings.ts` |
| What each villager does through the day | `planFor` in `src/scene/people.ts` |
| How a part of the bay is drawn | `src/scene/parts/` (one file each: sea, boats, clouds, gulls, fish, villagers, land, framing) |
| The 3D models | `art/build_town.py` (see below) |

## Commands

Run from `site/`:

| Command | Action |
| :-- | :-- |
| `npm install` | Install dependencies |
| `npm run dev` | Dev server at `localhost:4321`; the playground is at `localhost:4321/dev` |
| `npm run check` | Type-check everything (`.astro`, `.svelte`, `.ts`) |
| `npm run build` | Build the site to `./dist/` |
| `npm run preview` | Serve the build locally |
| `node scripts/smooth-geojson.mjs` | Rebuild the map's smoothed shapes from the raw GeoJSON in `data/` |

Pushing to `main` deploys the site (`.github/workflows/site-deploy.yml`).

**The playground** (`/dev`, only in `npm run dev`) shows the real page in a phone, a tablet and a
desktop frame at once, at any time of day and in either theme, and every feed card closed and open.

## The feed (Google Sheet)

The cards on the home page are loaded at runtime from a Google Sheet, so edits show
up without a redeploy. The entries in `src/content/feed.ts` are the fallback: shown
first, and kept if the sheet can't be reached.

1. Create a Google Sheet and import `feed-sheet-template.csv` (File > Import) to get
   the columns and example rows. Set the `date` column to plain text / `yyyy-mm-dd`.
2. File > Share > Publish to web > pick the tab > **Comma-separated values (.csv)** >
   Publish. Only you can edit the sheet; the published link is read-only.
3. Paste that link into `feedSheet` in `src/site.config.ts` and deploy once.

Columns (header names are case-insensitive; only `title` is required):

| column | notes |
| --- | --- |
| `kind` | `project` (default), `book` or `language` |
| `title`, `subtitle` | subtitle = author of a book, etc. |
| `date` | `yyyy-mm-dd`; newest first, undated last |
| `project`, `area` | the two filter tags; any new area/project appears automatically |
| `status` | `in progress`, `done`/`shipped`/`finished`, `paused`; `reading` and `learning` also work |
| `summary` | one or two lines on the card |
| `details` | shown when expanded; one paragraph per line (Alt+Enter in a cell) |
| `progress`, `progress_label` | `45`, `45%` or `142/315` draws a bar (books) |
| `checklist` | one item per line: `[x] done`, `[ ] todo`; draws pips (languages) |
| `link`, `link_label`, `image`, `image_alt` | http(s) only |
| `hidden` | tick (`TRUE`) to hide a row without deleting it |

Published sheets are cached by Google for a few minutes. In `npm run dev`,
`?sheet=<csv url>` previews a different sheet.

## Look and loading

- **Day / night:** `Layout.astro` sets `<html data-theme>` from the clock (light 06:00-18:00,
  dark otherwise) before first paint and re-checks every minute. All colors come from the
  variables in `src/styles/globals.css`. `?theme=light|dark` previews either.
- **Two views, one page:** the feed is `/`, About is `/#about` (the host only serves
  `index.html`, so there is no separate route). The map lives in the About view.
- **Loading the sheet:** the last successful copy is cached in `localStorage` and shown at
  once, then refreshed in the background. With no cache, placeholder cards appear if the
  wait is over 150 ms; if the sheet can't be reached the built-in cards are used.
  In `npm run dev`, `?delay=3000` slows the sheet down to see the loading state.

## The bay (the 3D backdrop)

The scene behind the feed is built in Blender (`art/build_town.py` makes `art/town.blend` and
`public/scene/town.glb`) and drawn with three.js (`src/scene/scene3d.ts`, with each part of the scene in `src/scene/parts/`).
The knobs (how busy the sea is, the clouds, the fisherman's trips, the fish, the villagers) are in
`src/scene/settings.ts`.

- **It runs on the viewer's local time**, like the sun and moon: someone in Tokyo and someone in
  São Paulo each see their own morning. Where the fisherman is, whether a school of fish is
  passing, and where the clouds and gulls have got to are all worked out from the time, in
  `src/scene/world.ts` (pure functions, no stored state, no `Math.random`), so a reload picks up where
  the world is. Variety comes from random generators seeded by the local date and time slot.
- **The fisherman's day:** moored off the village overnight; out at dawn (about 05:00, a little
  different each day) for a morning session; back and resting through midday; out again in the
  afternoon (about 15:30) until dusk. While fishing he repeats a five-minute round of three spots
  each way (motoring, casting, waiting, hauling), turning at the far end of his patch.
- **The village** has real places (made in `art/build_town.py`, written to `public/scene/village.json`
  for the people): a wharf at the landing where the canoe is moored, small boats pulled up on the
  sand, three market stalls in the street between the landing and the church, paved ground in front
  of the church, a zigzag path up the hill to each of three fields, and the house doors. Every
  window knows its house, so each house's windows are lit by whether someone is at home and awake
  (the church by whether anyone is inside).
- **The village's people** (`src/scene/people.ts`) have homes and days. The fisherman lives in a house:
  he walks down to the moored boat, steps aboard 20 s before it sets out, and 20 s after it ties up
  he carries his catch to the market stall and then walks home; his wife waits on the beach for the
  boat and goes with him. Two vendors keep stalls (morning, and again when the evening boat is in),
  three buyers come down a few minutes after each boat, three farmers go up the hill paths to the
  fields morning and afternoon, three commuters leave along the shore and come back in the evening,
  three children play on the beach in the afternoon, a couple strolls at dusk, an elder goes to the
  church, and a neighbour sits out in front of their house. On Sundays several walk to the church
  for mass. At night everyone is indoors.
- **Fish** pass more often at dawn and dusk and least in the dead of night, one school at a time,
  never crossing. Clouds and gulls differ between timezones.
- **Looking at another moment:** `?at=HH:MM` jumps to that time of day (then carries on), and
  `?t=<seconds>` shifts the clock, e.g. `/?at=05:15&theme=dark` for the dawn departure. The sun and
  moon follow the same shifted clock; `?theme=` picks the colours.
