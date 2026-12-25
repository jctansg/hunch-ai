import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SITE } from '../src/content.js';
import { LANGS } from '../src/lib/locales.js';
import { buildSeo } from '../src/lib/seo.js';
import { buildSitemap } from '../src/lib/sitemap.js';

const appUrl = `${SITE.url}/`;

test('buildSeo produces localized head metadata for every language', () => {
  assert.equal(LANGS.length, 12);
  for (const locale of LANGS) {
    const seo = buildSeo(locale.code);
    assert.equal(seo.lang, locale.code);
    assert.equal(seo.htmlLang, locale.htmlLang);
    assert.equal(seo.dir, locale.dir);
    assert.ok(seo.title && seo.description && seo.keywords);
    assert.equal(seo.robots, 'index, follow');
    assert.equal(seo.canonical, locale.prefix ? `${SITE.url}/${locale.prefix}/` : appUrl);
    assert.equal(seo.alternates.length, 13); // 12 locales + x-default
    assert.ok(seo.alternates.some((a) => a.hreflang === 'x-default' && a.href === appUrl));
    assert.equal(seo.image.url, `${SITE.url}/og-image.png`);
    assert.equal(seo.image.width, 1200);
    assert.equal(seo.image.height, 630);
    assert.equal(seo.ogTitle, seo.title);
    assert.equal(seo.siteName, 'Hunch AI');

    // Schema.org WebApplication JSON-LD carries localized URL/description.
    assert.equal(seo.jsonLd['@context'], 'https://schema.org');
    assert.equal(seo.jsonLd['@type'], 'WebApplication');
    assert.equal(seo.jsonLd.url, seo.canonical);
    assert.equal(seo.jsonLd.inLanguage, locale.hreflang);
    assert.equal(seo.jsonLd.name, 'Hunch AI');
    assert.ok(seo.jsonLd.description);
    assert.equal(seo.jsonLd.image, seo.image.url);
    assert.equal(seo.jsonLd.isAccessibleForFree, true);
    assert.equal(seo.jsonLd.offers.price, '0');
    assert.equal(seo.jsonLd.sameAs[0], SITE.github);
    assert.ok(Array.isArray(seo.jsonLd.featureList) && seo.jsonLd.featureList.length > 0);
  }
});

test('buildSeo noindex omits canonical, alternates and JSON-LD for error pages', () => {
  const seo = buildSeo('en', { noindex: true });
  assert.equal(seo.robots, 'noindex, follow');
  assert.equal(seo.canonical, null);
  assert.deepEqual(seo.alternates, []);
  assert.equal(seo.jsonLd, null);
  assert.ok(seo.title && seo.description);
});

test('buildSitemap lists all 12 localized pages with hreflang alternates', () => {
  const xml = buildSitemap();
  assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>'));
  assert.ok(xml.includes('xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"'));
  assert.ok(xml.includes('xmlns:xhtml="http://www.w3.org/1999/xhtml"'));
  assert.equal((xml.match(/<url>/g) || []).length, LANGS.length);
  for (const locale of LANGS) {
    const loc = locale.prefix ? `${SITE.url}/${locale.prefix}/` : appUrl;
    assert.ok(xml.includes(`<loc>${loc}</loc>`), `${locale.code} loc`);
    assert.ok(xml.includes(`hreflang="${locale.hreflang}" href="${loc}"`), `${locale.code} alternate`);
  }
  assert.ok(xml.includes(`hreflang="x-default" href="${appUrl}"`));
  assert.ok(xml.includes('<changefreq>daily</changefreq>'));
  assert.ok(xml.includes('<lastmod>'));
});
