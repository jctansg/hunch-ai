import { SITE } from '../content.js';
import { LANGS, localeOf } from './locales.js';

/**
 * Absolute URL on the deployed site for an app-relative path.
 * @param {string} [path]
 * @returns {string}
 */
function absoluteUrl(path = '/') {
  const clean = String(path).replace(/^\/+/, '');
  return clean ? `${SITE.url}/${clean}` : `${SITE.url}/`;
}

/**
 * Canonical URL of a language's page.
 * @param {string} lang
 * @returns {string}
 */
function localizedUrl(lang) {
  const locale = localeOf(lang);
  return absoluteUrl(locale.prefix ? `/${locale.prefix}/` : '/');
}

/** Today's date as YYYY-MM-DD for <lastmod>. */
const buildDate = () => new Date().toISOString().slice(0, 10);

/**
 * Escape a string for XML text or attribute values.
 * @param {*} value
 * @returns {string}
 */
function xmlEscape(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Build sitemap.xml for every language, with xhtml:link hreflang alternates
 * so search engines can pair the translated pages.
 * @returns {string} XML document
 */
export function buildSitemap() {
  const today = buildDate();
  const alternates = [
    ...LANGS.map((locale) => ({ hreflang: locale.hreflang, href: localizedUrl(locale.code) })),
    { hreflang: 'x-default', href: localizedUrl('en') },
  ];

  const entries = LANGS.map((locale) => ({
    loc: localizedUrl(locale.code),
    lastmod: today,
    changefreq: 'daily',
    priority: locale.code === 'en' ? '1.0' : '0.8',
    alternates,
  }));

  const xml = entries
    .map((entry) => {
      const lines = [
        '  <url>',
        `    <loc>${xmlEscape(entry.loc)}</loc>`,
        `    <lastmod>${entry.lastmod}</lastmod>`,
        `    <changefreq>${entry.changefreq}</changefreq>`,
        `    <priority>${entry.priority}</priority>`,
        ...(entry.alternates ?? []).map(
          (alternate) =>
            `    <xhtml:link rel="alternate" hreflang="${xmlEscape(alternate.hreflang)}" href="${xmlEscape(alternate.href)}"/>`,
        ),
        '  </url>',
      ];
      return lines.join('\n');
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${xml}\n</urlset>\n`;
}
