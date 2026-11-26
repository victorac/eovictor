// @ts-check
import { defineConfig } from 'astro/config';
import svelte from '@astrojs/svelte';

// /dev: a playground showing the site at several sizes, themes and times of
// day. Only served by `npm run dev`; never part of the built site.
const playground = {
  name: 'playground',
  hooks: {
    /** @param {{ command: string, injectRoute: (r: { pattern: string, entrypoint: string }) => void }} o */
    'astro:config:setup': ({ command, injectRoute }) => {
      if (command === 'dev') injectRoute({ pattern: '/dev', entrypoint: './src/dev/playground.astro' });
    },
  },
};

// https://astro.build/config
export default defineConfig({ devToolbar: { enabled: false }, integrations: [svelte(), playground] });
