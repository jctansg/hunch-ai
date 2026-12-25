// @ts-check
import { defineConfig } from 'astro/config';

/*
 * Static site: Astro builds every localized page into dist/. There is no
 * backend: the game runs in the browser, progress lives in localStorage, and
 * the optional AI calls go straight from the browser to the endpoint the
 * player configures. Canonical origin and base path match the other -ai
 * projects on GitHub Pages.
 */
export default defineConfig({
  site: 'https://jctansg.github.io',
  base: '/hunch-ai',
  output: 'static',
});
