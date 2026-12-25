import { SITE } from '../content.js';

export const prerender = true;

/**
 * GET /robots.txt — allow all crawlers and point them at the sitemap.
 * @returns {Response}
 */
export const GET = () =>
  new Response(`User-agent: *\nAllow: /\n\nSitemap: ${SITE.url}/sitemap.xml\n`, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
