/*
 * Client-side helpers for localized built-in secrets.
 *
 * src/lib/puzzles.js holds the canonical English pool. Astro embeds only the
 * current page locale's translations as a JSON script tag (#puzzleOverrides,
 * built from src/data/puzzles/<lang>.json by src/lib/puzzles-i18n.js), and
 * app.js merges them over the English pool before showing the daily secret.
 * Keeping the JSON out of this module means the client bundle only carries
 * the one locale that is actually on the page.
 */

/**
 * Read the current page's embedded secret translations.
 * @param {Document} [doc] - document to query (defaults to the global document)
 * @returns {Object<string, object>|null} translations keyed by puzzle id, or null when absent/invalid
 */
export function readPuzzleOverrides(doc = document) {
  const el = doc.getElementById('puzzleOverrides');
  if (!el || !el.textContent.trim()) return null;
  try {
    return JSON.parse(el.textContent);
  } catch {
    return null;
  }
}

/**
 * Merge a puzzle's translated fields over the English record. Missing entries
 * or fields fall back to the English text so the game never shows a blank
 * secret. English names and aliases are kept so guesses in either language
 * still match; id, emoji and answers always come from the English record.
 * @param {object} puzzle - canonical English puzzle
 * @param {Object<string, object>|null} overrides - translations keyed by puzzle id
 * @returns {object} puzzle in the page language
 */
export function localizePuzzle(puzzle, overrides) {
  const o = overrides && puzzle && overrides[puzzle.id];
  if (!o) return puzzle;
  const englishAliases = [puzzle.name, ...(puzzle.aliases || [])];
  const localizedAliases = Array.isArray(o.aliases) ? o.aliases : [];
  const aliases = [...new Set([...localizedAliases, ...englishAliases].map((a) => String(a).trim()).filter(Boolean))];
  return {
    ...puzzle,
    name: typeof o.name === 'string' && o.name.trim() ? o.name : puzzle.name,
    article: typeof o.article === 'string' ? o.article : puzzle.article,
    aliases,
    category: typeof o.category === 'string' && o.category.trim() ? o.category : puzzle.category,
    facts: Array.isArray(o.facts) && o.facts.length ? o.facts : puzzle.facts,
  };
}
