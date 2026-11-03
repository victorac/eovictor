# Astro Starter Kit: Minimal

```sh
npm create astro@latest -- --template minimal
```

> 🧑‍🚀 **Seasoned astronaut?** Delete this file. Have fun!

## 🚀 Project Structure

Inside of your Astro project, you'll see the following folders and files:

```text
/
├── public/
├── src/
│   └── pages/
│       └── index.astro
└── package.json
```

Astro looks for `.astro` or `.md` files in the `src/pages/` directory. Each page is exposed as a route based on its file name.

There's nothing special about `src/components/`, but that's where we like to put any Astro/React/Vue/Svelte/Preact components.

Any static assets, like images, can be placed in the `public/` directory.

## 🧞 Commands

All commands are run from the root of the project, from a terminal:

| Command                   | Action                                           |
| :------------------------ | :----------------------------------------------- |
| `npm install`             | Installs dependencies                            |
| `npm run dev`             | Starts local dev server at `localhost:4321`      |
| `npm run build`           | Build your production site to `./dist/`          |
| `npm run preview`         | Preview your build locally, before deploying     |
| `npm run astro ...`       | Run CLI commands like `astro add`, `astro check` |
| `npm run astro -- --help` | Get help using the Astro CLI                     |

## 👀 Want to learn more?

Feel free to check [our documentation](https://docs.astro.build) or jump into our [Discord server](https://astro.build/chat).

## The feed (Google Sheet)

The cards on the home page are loaded at runtime from a Google Sheet, so edits show
up without a redeploy. The entries in `src/content/feed.ts` are the fallback: shown
first, and kept if the sheet can't be reached.

1. Create a Google Sheet and import `feed-sheet-template.csv` (File > Import) to get
   the columns and example rows. Set the `date` column to plain text / `yyyy-mm-dd`.
2. File > Share > Publish to web > pick the tab > **Comma-separated values (.csv)** >
   Publish. Only you can edit the sheet; the published link is read-only.
3. Paste that link into `SHEET_URL` in `src/content/feed.ts` and deploy once.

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
`public/scene/town.glb`) and drawn with three.js (`src/lib/scene3d.ts`).

- **It runs on the viewer's local time**, like the sun and moon: someone in Tokyo and someone in
  São Paulo each see their own morning. Where the fisherman is, whether a school of fish is
  passing, and where the clouds and gulls have got to are all worked out from the time, in
  `src/lib/world.ts` (pure functions, no stored state, no `Math.random`), so a reload picks up where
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
- **The village's people** (`src/lib/people.ts`) have homes and days. The fisherman lives in a house:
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
