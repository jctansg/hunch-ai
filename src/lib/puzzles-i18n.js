/*
 * Localized built-in secret pools, keyed by locale code.
 *
 * src/lib/puzzles.js is the canonical English pool; each JSON file in
 * src/data/puzzles/ translates one locale's name, article, aliases, category
 * and facts, keyed by puzzle id. Hunch.astro imports puzzleOverridesFor(lang)
 * at build time, embeds only that locale's table in the page as
 * #puzzleOverrides, and app.js merges it at runtime with localizePuzzle()
 * from puzzles-localize.js.
 */

import zh from '../data/puzzles/zh.json';
import hi from '../data/puzzles/hi.json';
import es from '../data/puzzles/es.json';
import fr from '../data/puzzles/fr.json';
import id from '../data/puzzles/id.json';
import pt from '../data/puzzles/pt.json';
import ru from '../data/puzzles/ru.json';
import ar from '../data/puzzles/ar.json';
import ja from '../data/puzzles/ja.json';
import ko from '../data/puzzles/ko.json';
import vn from '../data/puzzles/vn.json';

const OVERRIDES = { zh, hi, es, fr, id, pt, ru, ar, ja, ko, vn };

/**
 * Return the built-in secret translations for one locale.
 * @param {string} lang - internal language code from locales.js (e.g. 'zh', 'vn')
 * @returns {Object<string, object>|null} puzzle overrides keyed by puzzle id, or null for English/unknown
 */
export function puzzleOverridesFor(lang) {
  return OVERRIDES[lang] || null;
}
