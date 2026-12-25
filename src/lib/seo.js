/*
  One place that turns a language into everything <head> needs: localized
  title and description, canonical + hreflang, Open Graph, Twitter and
  JSON-LD. Per-language text comes from src/data/seo.js.
*/
import { SITE } from '../content.js';
import { SEO, JSONLD } from '../data/seo.js';
import { LANGS, localeOf } from './locales.js';

/**
 * Absolute URL on the deployed site for an app-relative path.
 * @param {string} [path] - path inside the app, e.g. '/og-image.png'
 * @returns {string}
 */
export function absoluteUrl(path = '/') {
  const clean = String(path).replace(/^\/+/, '');
  return clean ? `${SITE.url}/${clean}` : `${SITE.url}/`;
}

/**
 * Canonical URL of a language's page (English at the root, others prefixed).
 * @param {string} lang
 * @returns {string}
 */
function localizedUrl(lang) {
  const locale = localeOf(lang);
  return absoluteUrl(locale.prefix ? `/${locale.prefix}/` : '/');
}

/**
 * Build all head metadata for a page in the given language.
 * @param {string} lang - internal language code
 * @param {object} [options]
 * @param {boolean} [options.noindex] - true for error pages (404): ask crawlers not to index, drop canonical/hreflang/JSON-LD
 * @returns {object} title, description, canonical, alternates, OG/Twitter, JSON-LD
 */
export function buildSeo(lang, { noindex = false } = {}) {
  const locale = localeOf(lang);
  const meta = SEO[lang] || SEO.en;
  const canonical = localizedUrl(lang);

  const alternates = [
    ...LANGS.map((l) => ({ hreflang: l.hreflang, href: localizedUrl(l.code) })),
    { hreflang: 'x-default', href: localizedUrl('en') },
  ];

  const image = {
    url: absoluteUrl('/og-image.png'),
    width: 1200,
    height: 630,
    type: 'image/png',
    alt: meta.imageAlt,
  };

  const jsonLd = {
    '@context': JSONLD['@context'],
    '@type': JSONLD['@type'],
    url: canonical,
    inLanguage: locale.hreflang,
    name: JSONLD.name,
  };
  if (JSONLD.alternateName) jsonLd.alternateName = JSONLD.alternateName;
  jsonLd.description = meta.jsonDesc || meta.description;
  jsonLd.image = image.url;
  jsonLd.author = { '@type': 'Organization', name: SITE.author, url: SITE.github };
  jsonLd.sameAs = [SITE.github];
  for (const key of Object.keys(JSONLD)) {
    if (
      [
        '@context',
        '@type',
        'url',
        'inLanguage',
        'name',
        'alternateName',
        'description',
        'image',
        'author',
        'sameAs',
      ].includes(key)
    )
      continue;
    jsonLd[key] = JSONLD[key];
  }

  return {
    lang,
    htmlLang: locale.htmlLang,
    dir: locale.dir,
    title: meta.title,
    description: meta.description,
    keywords: meta.keywords,
    author: SITE.author,
    robots: noindex ? 'noindex, follow' : 'index, follow',
    canonical: noindex ? null : canonical,
    alternates: noindex ? [] : alternates,
    siteName: SITE.name,
    ogTitle: meta.ogTitle,
    ogLocale: locale.ogLocale,
    ogLocaleAlternates: LANGS.map((l) => l.ogLocale),
    ogDescription: meta.ogDescription,
    twitterTitle: meta.twitterTitle,
    twitterDescription: meta.twitterDescription,
    image,
    jsonLd: noindex ? null : jsonLd,
  };
}
