/*
 * Pure game logic for Hunch AI: the daily schedule, the local secret pool,
 * guess matching, the shared result text and the local statistics. Nothing in
 * this module touches the DOM or fetch, so every rule here is covered by
 * tests/game.test.js and can be reused on the server and in the browser.
 */

import { CHIPS } from './chips.js';
import { PUZZLES } from './puzzles.js';

/** Every question and every guess takes one turn. */
export const MAX_TURNS = 20;

/** The four answers the host can give. */
export const ANSWERS = ['yes', 'no', 'sometimes', 'cant_say'];

/** Longest accepted guess, in characters. */
export const MAX_GUESS_CHARS = 40;

/** Day 1 is this UTC date; everyone moves to the next secret at 00:00 UTC. */
export const EPOCH_UTC = Date.UTC(2026, 11, 12);

export const DAY_MS = 86_400_000;

/** Glyphs in a shared result: one per turn, in order. Never the secret. */
export const SHARE_GLYPHS = {
  yes: '👍',
  no: '👎',
  sometimes: '🤏',
  cant_say: '🤷',
  miss: '❌',
  hit: '🎯',
};

/**
 * The secret number at a moment: 1 on EPOCH_UTC, 2 the day after.
 * @param {number} [nowMs] - epoch milliseconds, defaults to now
 * @returns {number} puzzle number (0 or less before launch)
 */
export function dayNumber(nowMs = Date.now()) {
  return Math.floor((nowMs - EPOCH_UTC) / DAY_MS) + 1;
}

/**
 * Midnight UTC that starts a secret's day.
 * @param {number} day - puzzle number
 * @returns {number} epoch milliseconds
 */
export function dayStartMs(day) {
  return EPOCH_UTC + (day - 1) * DAY_MS;
}

/**
 * The UTC calendar date of a secret, as YYYY-MM-DD.
 * @param {number} day
 * @returns {string}
 */
export function dayDate(day) {
  return new Date(dayStartMs(day)).toISOString().slice(0, 10);
}

/**
 * Milliseconds until the next secret opens at 00:00 UTC.
 * @param {number} [nowMs]
 * @returns {number}
 */
export function msUntilNext(nowMs = Date.now()) {
  return dayStartMs(dayNumber(nowMs) + 1) - nowMs;
}

/**
 * Format a duration as "HH:MM:SS".
 * @param {number} ms
 * @returns {string}
 */
export function formatCountdown(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return [h, m, s].map((n) => String(n).padStart(2, '0')).join(':');
}

/**
 * A short weekday + date label such as "Sat 12 Dec" (UTC, matching the day
 * number), localized for the page language.
 * @param {number} day - puzzle number
 * @param {string} [langTag] - BCP-47-ish language tag, e.g. "ja"
 * @returns {string}
 */
export function dayLabel(day, langTag = 'en') {
  const date = new Date(dayStartMs(day));
  try {
    return new Intl.DateTimeFormat(String(langTag || 'en').replace(/_/g, '-'), {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      timeZone: 'UTC',
    }).format(date);
  } catch {
    // Unknown language tag: fall back to a plain ISO date.
    return date.toISOString().slice(0, 10);
  }
}

/**
 * The built-in secret for a day number. Days run through PUZZLES in order;
 * after the last one the run starts again from the top, so a day is never
 * blank.
 * @param {number} day - puzzle number (1 or more)
 * @returns {object} secret record
 */
export function secretFor(day) {
  const count = PUZZLES.length;
  return PUZZLES[(((day - 1) % count) + count) % count];
}

/**
 * Normalize text for matching: lower case, no accents, no punctuation, single
 * spaces. Keeps the letters of every script (Latin, CJK, Arabic, Cyrillic,
 * Devanagari...) so guesses in the AI-generated page language still match.
 * "It’s a Café!" → "its a cafe".
 * @param {string} raw
 * @returns {string}
 */
export function normalizeText(raw) {
  return String(raw == null ? '' : raw)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’‘`]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

/** Leading phrases people put in front of a guess ("is it a ..."). */
const GUESS_LEAD = /^(is it|its|it is|it was|i think its|i think it is|i guess|my guess is|maybe|guess|answer)\s+/;

/** Articles and determiners stripped from a guess. */
const ARTICLE = /^(a|an|the|some|my|one)\s+/;

/**
 * The thing named in a guess: "Is it a pine-apple?" → "pine apple".
 * @param {string} raw
 * @returns {string}
 */
export function guessCore(raw) {
  let text = normalizeText(raw);
  for (let i = 0; i < 3; i++) {
    const next = text.replace(GUESS_LEAD, '').replace(ARTICLE, '');
    if (next === text) break;
    text = next;
  }
  return text;
}

/**
 * Edit distance between two strings, counting a swap of two neighbouring
 * letters as one edit (so "pinapple" → "pineapple" is cheap).
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
export function editDistance(a, b) {
  const rows = a.length + 1;
  const cols = b.length + 1;
  const d = Array.from({ length: rows }, (_, i) =>
    Array.from({ length: cols }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)),
  );
  for (let i = 1; i < rows; i++) {
    for (let j = 1; j < cols; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let best = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        best = Math.min(best, d[i - 2][j - 2] + 1);
      }
      d[i][j] = best;
    }
  }
  return d[a.length][b.length];
}

/**
 * How many typos a target of this length forgives. Short names must be exact
 * so a different real word never wins.
 * @param {number} length
 * @returns {number}
 */
export function allowedSlips(length) {
  if (length <= 4) return 0;
  if (length <= 7) return 1;
  return 2;
}

/**
 * Remove spaces from normalised text so "hot air balloon" and "hotairballoon"
 * compare as the same answer.
 * @param {string} text
 * @returns {string}
 */
const squash = (text) => text.replace(/ /g, '');

/**
 * True when `guess` (already a guess core) names `target` (a normalised name
 * or alias). Allows a plural form and a small spelling slip.
 * @param {string} guess
 * @param {string} target
 * @returns {boolean}
 */
export function sameWord(guess, target) {
  if (!guess || !target) return false;
  const forms = new Set([guess, guess.replace(/es$/, ''), guess.replace(/s$/, '')]);
  for (const form of forms) {
    if (form === target || squash(form) === squash(target)) return true;
  }
  const g = squash(guess);
  const t = squash(target);
  if (g[0] !== t[0]) return false;
  const slips = allowedSlips(t.length);
  if (slips === 0) return false;
  if (Math.abs(g.length - t.length) > slips) return false;
  return editDistance(g, t) <= slips;
}

/**
 * The normalised names a guess may use for a secret: its name and aliases.
 * @param {object} secret
 * @returns {string[]}
 */
export function targetsOf(secret) {
  return [secret.name, ...(secret.aliases || [])].map(guessCore).filter(Boolean);
}

/**
 * True when the guess names the secret.
 * @param {string} raw - what the player typed
 * @param {object} secret - current secret record
 * @returns {boolean}
 */
export function guessMatches(raw, secret) {
  const core = guessCore(raw);
  if (!core) return false;
  return targetsOf(secret).some((target) => sameWord(core, target));
}

/**
 * The stable key of a secret, used to avoid repeats across the built-in pool,
 * AI-written secrets and saved progress. Built-in secrets use their slug id so
 * the key survives language switches and localization; AI-written secrets use
 * their normalised name.
 * @param {object} secret
 * @returns {string}
 */
export function keyOfSecret(secret) {
  const id = secret && typeof secret.id === 'string' ? secret.id.trim() : '';
  return id || normalizeText(secret?.name || '');
}

/**
 * Look up a built-in secret by its slug id.
 * @param {string} id
 * @returns {object|null} English secret record, or null when unknown
 */
export function localPuzzleById(id) {
  return PUZZLES.find((puzzle) => puzzle.id === id) || null;
}

/**
 * Pick a built-in secret for a fresh round, avoiding secrets already played
 * in this browser. When every local secret has been seen, the pool is reused.
 * @param {Iterable<string>} [seenKeys] - keys already played
 * @param {function(): number} [random] - RNG returning [0, 1); injectable for tests
 * @returns {object} secret record from PUZZLES
 */
export function freshLocalPuzzle(seenKeys = [], random = Math.random) {
  const seen = new Set(seenKeys || []);
  const unseen = PUZZLES.filter((puzzle) => !seen.has(keyOfSecret(puzzle)));
  const pool = unseen.length ? unseen : PUZZLES;
  const index = Math.min(pool.length - 1, Math.floor(random() * pool.length));
  return pool[index];
}

/**
 * Check that a secret record is complete enough to play: a name, a category,
 * at least three facts, and a valid answer for every one of the fifty-four chips.
 * Used to validate AI replies (in ai.js) and saved AI/local rounds on reload.
 * @param {unknown} secret
 * @returns {boolean}
 */
export function isCompleteSecret(secret) {
  if (!secret || typeof secret !== 'object') return false;
  if (typeof secret.name !== 'string' || !secret.name.trim()) return false;
  if (typeof secret.category !== 'string' || !secret.category.trim()) return false;
  if (!Array.isArray(secret.facts) || secret.facts.length < 3) return false;
  const answers = secret.answers;
  if (!answers || typeof answers !== 'object') return false;
  return CHIPS.every((chip) => ANSWERS.includes(answers[chip.id]));
}

/**
 * The glyph for one turn in a shared result.
 * @param {{t: string, a?: string, ok?: boolean}} turn
 * @returns {string}
 */
export function glyphOf(turn) {
  if (turn.t === 'guess') return turn.ok ? SHARE_GLYPHS.hit : SHARE_GLYPHS.miss;
  return SHARE_GLYPHS[turn.a] || SHARE_GLYPHS.cant_say;
}

/**
 * The shared result: the puzzle number, turns used, one glyph per turn (rows
 * of ten) and the link. Never the secret, and never what the player typed.
 * @param {{day: number, status: string, turns: number, log: Array<object>}} result
 * @param {string} [url] - page link to append
 * @returns {string}
 */
export function shareText(result, url = '') {
  const { day, status, turns, log } = result;
  const score = status === 'solved' ? `${turns}/${MAX_TURNS}` : `X/${MAX_TURNS}`;
  const glyphs = (log || []).map(glyphOf);
  const rows = [];
  for (let i = 0; i < glyphs.length; i += 10) rows.push(glyphs.slice(i, i + 10).join(''));
  return [`Hunch AI #${day} · ${score}`, ...rows, url].filter(Boolean).join('\n');
}

/**
 * Local statistics from the saved daily history.
 *
 * `history` maps a day number to `{ solved: boolean, turns: number }`. The
 * streak counts consecutive solved days ending today, or ending yesterday
 * while today's secret is still unplayed; a missed day today breaks it.
 * @param {Object<string, {solved: boolean, turns: number}>} history
 * @param {number} today - current puzzle number
 * @returns {{played: number, solved: number, streak: number, maxStreak: number, avgTurns: number|null}}
 */
export function computeStats(history, today) {
  const records = history && typeof history === 'object' ? history : {};
  const days = Object.keys(records)
    .map(Number)
    .filter((d) => Number.isFinite(d))
    .sort((a, b) => a - b);

  let solved = 0;
  let turnsSum = 0;
  let maxStreak = 0;
  let run = 0;
  let prev = null;

  for (const day of days) {
    const rec = records[day] || records[String(day)];
    if (rec && rec.solved) {
      solved += 1;
      turnsSum += Number(rec.turns) || 0;
      run = prev !== null && day === prev + 1 ? run + 1 : 1;
      if (run > maxStreak) maxStreak = run;
      prev = day;
    } else {
      run = 0;
      prev = null;
    }
  }

  // Current streak: walk back from today (or yesterday when today is unplayed).
  let streak = 0;
  const todayRec = records[today] || records[String(today)];
  if (!(todayRec && !todayRec.solved)) {
    let cursor = todayRec && todayRec.solved ? today : today - 1;
    while (true) {
      const rec = records[cursor] || records[String(cursor)];
      if (!rec || !rec.solved) break;
      streak += 1;
      cursor -= 1;
    }
  }

  return {
    played: days.length,
    solved,
    streak,
    maxStreak,
    avgTurns: solved ? Math.round((turnsSum / solved) * 10) / 10 : null,
  };
}
