import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ANSWERS,
  DAY_MS,
  EPOCH_UTC,
  MAX_TURNS,
  computeStats,
  dayDate,
  dayNumber,
  dayStartMs,
  editDistance,
  formatCountdown,
  freshLocalPuzzle,
  glyphOf,
  guessCore,
  guessMatches,
  isCompleteSecret,
  keyOfSecret,
  msUntilNext,
  normalizeText,
  secretFor,
  shareText,
} from '../src/lib/game.js';
import { PUZZLES } from '../src/lib/puzzles.js';
import { CHIPS } from '../src/lib/chips.js';

test('day numbering and countdown follow UTC midnight', () => {
  assert.equal(dayNumber(EPOCH_UTC), 1);
  assert.equal(dayNumber(EPOCH_UTC + DAY_MS), 2);
  assert.equal(dayStartMs(1), EPOCH_UTC);
  assert.equal(dayDate(1), '2026-12-12');
  assert.equal(msUntilNext(EPOCH_UTC), DAY_MS);
  assert.equal(formatCountdown(3_661_000), '01:01:01');
  assert.equal(formatCountdown(-5), '00:00:00');
});

test('the pool cycles and every built-in secret is complete', () => {
  assert.equal(PUZZLES.length, 36);
  assert.equal(secretFor(1), PUZZLES[0]);
  assert.equal(secretFor(37), PUZZLES[0]);
  assert.equal(secretFor(0), PUZZLES[PUZZLES.length - 1]);
  for (const puzzle of PUZZLES) {
    assert.ok(isCompleteSecret(puzzle), `${puzzle.name} must be complete`);
    assert.ok(puzzle.facts.length >= 3, `${puzzle.name} needs facts`);
    assert.ok(puzzle.emoji && puzzle.category && puzzle.name);
    assert.deepEqual(Object.keys(puzzle.answers).sort(), CHIPS.map((c) => c.id).sort());
    for (const a of Object.values(puzzle.answers)) assert.ok(ANSWERS.includes(a));
  }
});

test('guess matching accepts the name, aliases and small slips, rejects other things', () => {
  const umbrella = PUZZLES[0];
  assert.equal(guessMatches('umbrella', umbrella), true);
  assert.equal(guessMatches('An Umbrella!', umbrella), true);
  assert.equal(guessMatches('Is it an umbrella?', umbrella), true);
  assert.equal(guessMatches('umbrellas', umbrella), true);
  assert.equal(guessMatches('brolly', umbrella), true);
  assert.equal(guessMatches('banana', umbrella), false);
  assert.equal(guessMatches('   ', umbrella), false);
});

test('normalizeText, guessCore and editDistance handle scripts and typos', () => {
  assert.equal(normalizeText('It’s a Café!'), 'its a cafe');
  assert.equal(guessCore('  Is it a  Pine-Apple? '), 'pine apple');
  assert.equal(guessCore('東京'), '東京');
  assert.equal(editDistance('pinapple', 'pineapple'), 1);
  assert.equal(editDistance('kitten', 'sitting'), 3);
});

test('freshLocalPuzzle avoids seen secrets and falls back when all are seen', () => {
  const seen = PUZZLES.map(keyOfSecret);
  assert.equal(freshLocalPuzzle(seen, () => 0), PUZZLES[0]);
  const oneLeft = seen.filter((key) => key !== keyOfSecret(PUZZLES[5]));
  assert.equal(freshLocalPuzzle(oneLeft, () => 0.99), PUZZLES[5]);
  // With only one unseen secret left it is the only possible answer.
  const withoutFirst = seen.slice(1);
  for (const r of [0, 0.5, 0.99]) {
    assert.equal(keyOfSecret(freshLocalPuzzle(withoutFirst, () => r)), keyOfSecret(PUZZLES[0]));
  }
  // Otherwise the pick is never one of the seen secrets.
  const someSeen = seen.slice(0, 30);
  for (const r of [0, 0.25, 0.5, 0.75, 0.99]) {
    assert.ok(!someSeen.includes(keyOfSecret(freshLocalPuzzle(someSeen, () => r))));
  }
});

test('shareText has the puzzle number, score, glyph rows and never the secret', () => {
  const solved = shareText(
    {
      day: 5,
      status: 'solved',
      turns: 2,
      log: [
        { t: 'ask', chip: 'living', a: 'yes' },
        { t: 'guess', g: 'Umbrella', ok: true },
      ],
    },
    'https://jctansg.github.io/hunch-ai/',
  );
  assert.equal(solved, 'Hunch AI #5 · 2/20\n👍🎯\nhttps://jctansg.github.io/hunch-ai/');

  const log = Array.from({ length: MAX_TURNS }, () => ({ t: 'ask', chip: 'living', a: 'no' }));
  const out = shareText({ day: 9, status: 'out', turns: 20, log });
  assert.ok(out.startsWith('Hunch AI #9 · X/20\n'));
  assert.equal(out.split('\n')[1], '👎'.repeat(10));
  assert.equal(glyphOf({ t: 'guess', ok: false }), '❌');
  assert.equal(out.includes('Umbrella'), false);
});

test('computeStats counts streak, best and average from daily results', () => {
  const history = {
    1: { solved: true, turns: 5 },
    2: { solved: true, turns: 7 },
    3: { solved: false, turns: 20 },
  };
  const atFour = computeStats(history, 4);
  assert.equal(atFour.played, 3);
  assert.equal(atFour.solved, 2);
  assert.equal(atFour.streak, 0);
  assert.equal(atFour.maxStreak, 2);
  assert.equal(atFour.avgTurns, 6);

  const atTwo = computeStats({ 1: history[1], 2: history[2] }, 2);
  assert.equal(atTwo.streak, 2);
  assert.equal(computeStats({}, 1).avgTurns, null);
  assert.equal(computeStats({ 1: history[1], 2: history[2] }, 3).streak, 2);
});
