import { buildSitemap } from '../lib/sitemap.js';

export const prerender = true;

/**
 * GET /sitemap.xml — a static XML sitemap for every localized page.
 * @returns {Response}
 */
export const GET = () =>
  new Response(buildSitemap(), {
    headers: { 'Content-Type': 'application/xml; charset=utf-8' },
  });
