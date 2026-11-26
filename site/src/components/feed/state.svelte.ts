// What the feed and the tag filter in the toolbar share. They are separate
// islands on the page, but import this same module, so a change made by one is
// seen by the other.
import type { FeedMeta } from "../../lib/feed";

export type Filter = { areas: string[]; projects: string[] };

export const feedState = $state<{ meta: FeedMeta; filter: Filter }>({
  /** which areas and projects the feed has now (the sheet decides) */
  meta: { areas: [], projects: [] },
  /** what is ticked in the filter: OR within a group, AND across groups */
  filter: { areas: [], projects: [] },
});

export const keeps = (f: Filter, area: string, project: string) =>
  (!f.areas.length || f.areas.includes(area)) && (!f.projects.length || f.projects.includes(project));
