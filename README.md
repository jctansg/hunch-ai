# Hunch AI

A daily game of twenty questions. The host thinks of one secret thing; you
have twenty turns to find it by asking yes/no questions (each question and
each guess costs one turn). The built-in pool holds 36 secrets, and after you
finish the daily secret you can keep playing: **every retry asks your
connected AI for a fresh secret in the page's language**.

**Live:** https://jctansg.github.io/hunch-ai/

Static Astro site, npm only, vanilla JavaScript in the browser. No React, no
framework, no backend; progress and AI settings live in `localStorage`.

## Run

```sh
npm install
npm run dev       # local dev server
npm run build     # static site in dist/
npm run preview   # serve dist/
npm test          # node --test tests/*.test.js
```

Requires Node 22.23.4 or newer.

## How it works

- **Daily secret** — `secretFor(day)` picks from `src/lib/puzzles.js`
  (36 secrets, ported from the Hunch template). Day 1 is 2026-12-12 and the
  puzzle changes at 00:00 UTC. The canonical pool is English; each locale's
  translation (name, article, aliases, category, facts) lives in
  `src/data/puzzles/<lang>.json` and is merged over the English record at
  runtime by `src/lib/puzzles-localize.js`. English names and aliases stay
  accepted, so guesses in either language match.
- **Play** — ask chips (54 questions in five tabs) or open the guess sheet
  and type the answer with the device's native keyboard (any language or
  script). Answers come from the secret's `answers` map.
  A repeated question or a repeated wrong guess is free.
- **Fresh content** — after a round (solved or out of turns), "Play a new
  secret" calls the connected AI once for one complete secret: name, article,
  emoji, aliases, category, facts and an answer for all 54 chips, written in
  the page language (`languageName(document.documentElement.lang)`). With no
  AI connected, an unseen local secret is used. The model gets three attempts
  to return valid JSON; any gap falls back to an unseen local secret.
- **AI settings (BYOK)** — open the AI settings sheet from the header.
  Enter any OpenAI-compatible base URL, API key and model, test the
  connection, list models, set the temperature and save. Requests go from the
  browser straight to that endpoint; the key is stored only in this browser.
  A small local proxy works too: set the base URL to `http://127.0.0.1:8787/v1`
  and leave the key empty.
- **Languages** — 12 languages: English at `/`, the others at `/zh/`, `/hi/`,
  `/es/`, `/fr/`, `/id/`, `/pt/`, `/ru/`, `/ar/` (RTL), `/ja/`, `/ko/`,
  `/vi/`. Each page is fully static and indexable; the language selector
  moves between those pages. Built-in secrets are localized into all 12
  languages (in the same spirit as the other -ai games), AI-written secrets
  are in the page language, and the chips, answers and UI are translated.
- **Share, contact, stats** — share buttons in the header/footer share the
  page link; the result share copies a spoiler-free glyph grid. The contact
  icon opens the contact sheet and posts to the same shared endpoint as the
  other -ai tools. Streaks and statistics use local daily history.
- **SEO** — `src/layouts/Base.astro` renders per-language title, description,
  canonical, hreflang alternates (plus `x-default`), Open Graph, Twitter card
  (with image alt), JSON-LD `WebApplication` (`src/data/seo.js`) and PWA
  meta tags. 404 pages are `noindex, follow` with no canonical or JSON-LD.
  `/sitemap.xml` (all 12 languages with hreflang alternates) and
  `/robots.txt` are generated at build time (`src/lib/sitemap.js`).
- **PWA / offline** — `public/manifest.webmanifest` provides standalone
  install icons (192/512 PNG, maskable and SVG), the Apple touch icon and
  app meta tags. `public/sw.js` is registered only in production
  (`src/layouts/Base.astro`), caches the core shell and icons, serves
  network-first with an offline fallback, and skips dev modules and
  cross-origin/AI requests. Dev clears any old registration and cache.

## Source map

| Path | Purpose |
| --- | --- |
| `src/lib/game.js` | pure rules: day math, guess matching, share text, stats |
| `src/lib/ai.js` | endpoint helpers, prompt, reply parsing, validation, retries |
| `src/lib/chips.js` | the 54 chips and their 5 groups |
| `src/lib/puzzles.js` | the 36 built-in secrets (canonical English) |
| `src/lib/puzzles-i18n.js` | picks the current locale's built-in translations at build time |
| `src/lib/puzzles-localize.js` | client-side merge of localized fields over the English pool |
| `src/data/puzzles/` | translated built-in secrets (11 locale JSON files) |
| `src/lib/i18n.js` | UI strings for the 12 languages and `translate()` |
| `src/lib/locales.js` | language list, URL helpers |
| `src/lib/seo.js` | head metadata from `src/data/seo.js` |
| `src/lib/sitemap.js` | sitemap XML |
| `src/scripts/app.js` | browser game, AI settings, guess/contact sheets, language menu |
| `src/pageComponents/Hunch.astro` | page markup (translated at build) |
| `src/layouts/Base.astro` | HTML shell and meta |
| `src/styles/global.css` | full stylesheet (light/dark, RTL) |
| `public/` | favicon/icons, PWA manifest + service worker, OG image |
| `tests/` | unit tests for game, AI, localization and SEO/sitemap logic |

## Deploy

`npm run build`, then publish `dist/` (for example to GitHub Pages at
`/hunch-ai`). Canonical origin, base path, repository link and contact
endpoint are constants in `src/content.js`, `astro.config.mjs` and
`src/scripts/app.js`.
