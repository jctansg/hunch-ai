import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { PUZZLES } from '../src/lib/puzzles.js';
import { guessMatches, keyOfSecret, localPuzzleById } from '../src/lib/game.js';
import { localizePuzzle, readPuzzleOverrides } from '../src/lib/puzzles-localize.js';

const dataDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../src/data/puzzles');
const LOCALES = readdirSync(dataDir)
  .filter((f) => f.endsWith('.json'))
  .map((f) => f.slice(0, -5));
const tableFor = (lang) => JSON.parse(readFileSync(path.join(dataDir, `${lang}.json`), 'utf8'));
const FIELDS = ['aliases', 'article', 'category', 'facts', 'name'];

test('every built-in secret has a stable slug id', () => {
  const ids = PUZZLES.map((puzzle) => puzzle.id);
  assert.ok(ids.every((id) => typeof id === 'string' && /^[a-z0-9-]+$/.test(id)));
  assert.equal(new Set(ids).size, PUZZLES.length);
  assert.equal(localPuzzleById('umbrella'), PUZZLES[0]);
  assert.equal(localPuzzleById('missing'), null);
  assert.equal(keyOfSecret(PUZZLES[0]), 'umbrella');
  assert.equal(keyOfSecret({ name: 'AI Thing' }), 'ai thing');
});

test('every non-English locale translates all 36 built-in secrets completely', () => {
  assert.deepEqual([...LOCALES].sort(), ['ar', 'es', 'fr', 'hi', 'id', 'ja', 'ko', 'pt', 'ru', 'vn', 'zh']);
  for (const lang of LOCALES) {
    const overrides = tableFor(lang);
    assert.deepEqual(Object.keys(overrides), PUZZLES.map((p) => p.id), `${lang} ids and order`);
    for (const puzzle of PUZZLES) {
      const entry = overrides[puzzle.id];
      assert.deepEqual(Object.keys(entry).sort(), FIELDS, `${lang}/${puzzle.id} fields`);
      assert.ok(typeof entry.name === 'string' && entry.name.trim(), `${lang}/${puzzle.id} name`);
      assert.ok(typeof entry.category === 'string' && entry.category.trim(), `${lang}/${puzzle.id} category`);
      assert.ok(typeof entry.article === 'string', `${lang}/${puzzle.id} article`);
      assert.ok(Array.isArray(entry.aliases) && entry.aliases.length >= 3, `${lang}/${puzzle.id} aliases`);
      assert.ok(entry.aliases.every((a) => typeof a === 'string' && a.trim()), `${lang}/${puzzle.id} alias text`);
      assert.ok(Array.isArray(entry.facts), `${lang}/${puzzle.id} facts`);
      assert.equal(entry.facts.length, puzzle.facts.length, `${lang}/${puzzle.id} fact count`);
      assert.ok(entry.facts.every((f) => typeof f === 'string' && f.trim()), `${lang}/${puzzle.id} fact text`);
    }
  }
});

test('localizePuzzle merges translated fields and keeps English aliases', () => {
  const umbrella = PUZZLES[0];
  const zh = tableFor('zh');
  const localized = localizePuzzle(umbrella, zh);
  assert.equal(localized.id, umbrella.id);
  assert.equal(localized.emoji, umbrella.emoji);
  assert.equal(localized.name, zh.umbrella.name);
  assert.equal(localized.category, zh.umbrella.category);
  assert.equal(localized.facts, zh.umbrella.facts);
  assert.equal(localized.article, zh.umbrella.article);
  assert.ok(localized.aliases.includes('umbrella'));
  assert.ok(localized.aliases.includes('Umbrella'));
  assert.ok(localized.aliases.includes(zh.umbrella.name));
  assert.notEqual(localized.name, umbrella.name);
  assert.equal(guessMatches(localized.name, localized), true);
  assert.equal(guessMatches('Umbrella', localized), true);
  assert.equal(guessMatches('brolly', localized), true);
  assert.equal(guessMatches('banana', localized), false);

  // Missing overrides or fields fall back to the English record.
  assert.equal(localizePuzzle(umbrella, null), umbrella);
  assert.equal(localizePuzzle(umbrella, {}) , umbrella);
  const partial = localizePuzzle(umbrella, { umbrella: { name: 'X' } });
  assert.equal(partial.name, 'X');
  assert.equal(partial.category, umbrella.category);
  assert.equal(partial.facts, umbrella.facts);
});

test('readPuzzleOverrides parses the embedded JSON and tolerates missing or bad data', () => {
  assert.equal(readPuzzleOverrides({ getElementById: () => null }), null);
  assert.equal(readPuzzleOverrides({ getElementById: () => ({ textContent: '  ' }) }), null);
  assert.equal(readPuzzleOverrides({ getElementById: () => ({ textContent: '{bad' }) }), null);
  const doc = { getElementById: () => ({ textContent: JSON.stringify({ umbrella: { name: 'X' } }) }) };
  assert.deepEqual(readPuzzleOverrides(doc), { umbrella: { name: 'X' } });
});
