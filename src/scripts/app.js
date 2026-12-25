/**
 * Hunch AI — game + application logic (vanilla JS, bundled by Astro).
 *
 * Game: find the secret thing with yes/no questions. The daily secret comes
 * from the built-in pool (src/lib/puzzles.js). When the player finishes it
 * and presses "Play a new secret" (retry / continue beyond the initial set),
 * the app asks the connected AI for ONE fresh secret in the page's language:
 * name, article, emoji, aliases, category, facts and an answer for all
 * fifty-four chips. Every reply is validated; an invalid one is refused, the model is
 * asked again, and an unseen local secret fills any gap.
 *
 * AI: bring your own key (BYOK). Any OpenAI-compatible chat completions
 * endpoint configured in the AI settings sheet can write secrets; the key
 * stays in this browser's localStorage. See src/lib/ai.js for the API helpers.
 *
 * Storage: localStorage key `hunch-ai:state:v1` keeps the current round
 * (including any AI-written secret), `hunch-ai:history:v1` keeps daily results
 * for the local streak, and `hunch-ai:settings` keeps the AI settings.
 *
 * @module app
 */

import { t } from '../lib/i18n.js';
import { CHIPS, CHIP_GROUPS, isChipId } from '../lib/chips.js';
import {
  ANSWERS,
  MAX_GUESS_CHARS,
  MAX_TURNS,
  computeStats,
  dayLabel,
  dayNumber,
  formatCountdown,
  freshLocalPuzzle,
  guessCore,
  guessMatches,
  isCompleteSecret,
  keyOfSecret,
  localPuzzleById,
  msUntilNext,
  secretFor,
  shareText,
} from '../lib/game.js';
import { localizePuzzle, readPuzzleOverrides } from '../lib/puzzles-localize.js';
import {
  DEFAULT_CFG,
  authHeaders,
  chat,
  describeFetchError,
  languageName,
  modelReady as cfgReady,
  modelsEndpoint,
  requestSecret,
  resolveEndpoint,
} from '../lib/ai.js';

/* ------------------------------------------------------------------ *
 * Small helpers
 * ------------------------------------------------------------------ */

/** @param {string} selector @param {ParentNode} [root] @returns {Element|null} */
const $ = (selector, root) => (root || document).querySelector(selector);
/** @param {string} selector @param {ParentNode} [root] @returns {Array<Element>} */
const $$ = (selector, root) => Array.from((root || document).querySelectorAll(selector));

/**
 * Escape a value for safe interpolation into HTML.
 * @param {*} value
 * @returns {string}
 */
const esc = (value) =>
  String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const BRAND_NAME = 'Hunch AI';
const STATE_KEY = 'hunch-ai:state:v1';
const CFG_KEY = 'hunch-ai:settings';
const HISTORY_KEY = 'hunch-ai:history:v1';

/* Today's puzzle number in UTC. Clamped to day 1 before the first launch. */
const today = Math.max(1, dayNumber());
const htmlLang = document.documentElement.lang || 'en';
/* This page's built-in secret translations, embedded by Hunch.astro. */
const puzzleOverrides = readPuzzleOverrides();

/* ------------------------------------------------------------------ *
 * Inline SVG glyphs (no icon library, so the page stays framework-free)
 * ------------------------------------------------------------------ */

const ICON = {
  yes: '<path d="M20 6 9 17l-5-5"/>',
  no: '<path d="M18 6 6 18"/><path d="M6 6l12 12"/>',
  sometimes: '<path d="M3.5 14c2.2-3.6 4.4-3.6 6.6-1.2s4.4 2.4 6.6-1.2c1.2-1.9 2.4-2.6 3.8-2.1"/>',
  cant_say: '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><path d="M12 17h.01"/>',
  hit: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>',
  miss: '<circle cx="12" cy="12" r="10"/><line x1="22" y1="12" x2="18" y2="12"/><line x1="6" y1="12" x2="2" y2="12"/><line x1="12" y1="6" x2="12" y2="2"/><line x1="12" y1="22" x2="12" y2="18"/>',
};

/**
 * Inline SVG markup for one UI glyph.
 * @param {string} name - key of ICON
 * @param {number} [size]
 * @returns {string}
 */
function icon(name, size = 15) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[name] || ''}</svg>`;
}

/**
 * The coloured mark for one turn: a shape as well as a colour, so it reads
 * without colour. Shows a check, cross, tilde, question mark, target or
 * crosshair depending on the turn.
 * @param {{t: string, a?: string, ok?: boolean}} turn
 * @param {'sm'|'md'} [size]
 * @returns {string} HTML
 */
function markHtml(turn, size = 'md') {
  if (turn.t === 'guess') {
    const cls = turn.ok ? 'hit' : 'miss';
    const label = turn.ok ? t('host.gotIt') : t('host.nope');
    return `<span class="mark ${size} ${cls}" aria-label="${esc(label)}">${icon(cls, size === 'sm' ? 13 : 16)}</span>`;
  }
  const a = ANSWERS.includes(turn.a) ? turn.a : 'cant_say';
  return `<span class="mark ${size} a-${a}" aria-label="${esc(t('answer.' + a))}">${icon(a, size === 'sm' ? 13 : 16)}</span>`;
}

/**
 * The host: a speech-bubble creature who nods, shakes, tilts or shrugs.
 * @param {string} mood - idle | thinking | yes | no | sometimes | cant_say | win
 * @param {number} [size] - width/height in px
 * @returns {string} SVG markup
 */
function hostFace(mood, size = 64) {
  const mouth =
    mood === 'yes' || mood === 'win'
      ? 'M38 62 Q50 74 62 62'
      : mood === 'no'
        ? 'M39 68 Q50 60 61 68'
        : mood === 'sometimes'
          ? 'M39 65 Q45 61 50 65 T61 65'
          : mood === 'thinking'
            ? 'M44 66 L56 66'
            : 'M41 64 Q50 70 59 64';
  const look = mood === 'cant_say' || mood === 'thinking' ? -4 : 0;
  return `<svg class="host mood-${mood}" width="${size}" height="${size}" viewBox="0 0 100 100" aria-hidden="true">
    <g class="host-body">
      <path class="host-tail" d="M30 80 L22 96 L44 84 Z"/>
      <rect class="host-shell" x="8" y="10" width="84" height="74" rx="30"/>
      <g class="host-eyes">
        <ellipse cx="36" cy="42" rx="9" ry="${mood === 'win' ? 4 : 10}" fill="#fff"/>
        <ellipse cx="64" cy="42" rx="9" ry="${mood === 'win' ? 4 : 10}" fill="#fff"/>
        ${mood !== 'win' ? `<circle class="host-pupil" cx="37" cy="${44 + look}" r="4.5"/><circle class="host-pupil" cx="65" cy="${44 + look}" r="4.5"/>` : ''}
      </g>
      <path d="${mouth}" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round"/>
      ${mood === 'sometimes' ? '<path d="M24 26 L44 30" stroke="#fff" stroke-width="4" stroke-linecap="round"/>' : ''}
    </g>
  </svg>`;
}

/* ------------------------------------------------------------------ *
 * AI settings (BYOK) — persisted separately from game progress
 * ------------------------------------------------------------------ */

const S = { cfg: Object.assign({}, DEFAULT_CFG) };

/** Persist AI endpoint settings to localStorage; storage errors are ignored. */
function saveCfg() {
  try {
    localStorage.setItem(CFG_KEY, JSON.stringify({ cfg: S.cfg }));
  } catch {
    /* private mode or full storage: the session still works */
  }
}

/** Load persisted AI settings into S.cfg, merged over DEFAULT_CFG. */
function loadCfg() {
  let data = null;
  try {
    data = JSON.parse(localStorage.getItem(CFG_KEY) || 'null');
  } catch {
    data = null;
  }
  if (data && data.cfg) S.cfg = Object.assign({}, DEFAULT_CFG, data.cfg);
  S.cfg.temperature = Number(S.cfg.temperature);
  if (!Number.isFinite(S.cfg.temperature)) S.cfg.temperature = DEFAULT_CFG.temperature;
}

/* ------------------------------------------------------------------ *
 * Local daily history (for the streak and statistics)
 * ------------------------------------------------------------------ */

/**
 * Read the saved daily history: day number → { solved, turns }.
 * @returns {Object<string, {solved: boolean, turns: number}>}
 */
function loadHistory() {
  try {
    const parsed = JSON.parse(localStorage.getItem(HISTORY_KEY) || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/** @param {object} history */
function saveHistory(history) {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
  } catch {
    /* ignore storage errors */
  }
}

let history = loadHistory();

/** Record today's daily result once, so the streak/stats update. */
function recordDaily(status) {
  history[String(today)] = { solved: status === 'solved', turns: st.turns };
  saveHistory(history);
}

/* ------------------------------------------------------------------ *
 * Saved progress
 * ------------------------------------------------------------------ */

/** A fresh day: ready to start the built-in daily secret. */
function freshState() {
  return {
    day: today,
    mode: 'daily',
    custom: null,
    status: 'ready',
    turns: 0,
    log: [],
    seen: [],
    seenNames: [],
    setNo: 1,
    setModel: '',
  };
}

/**
 * Whether one stored log entry is well-formed.
 * @param {*} turn
 * @returns {boolean}
 */
function validTurn(turn) {
  if (!turn || typeof turn !== 'object') return false;
  if (turn.t === 'ask') return isChipId(turn.chip) && ANSWERS.includes(turn.a);
  if (turn.t === 'guess') return typeof turn.g === 'string' && turn.g.length > 0 && typeof turn.ok === 'boolean';
  return false;
}

/**
 * Whether a parsed saved state is still valid for today: same day, a known
 * status/mode, a sensible log, and (for a custom round) a complete secret.
 * @param {*} s - parsed localStorage value
 * @returns {boolean}
 */
function validState(s) {
  if (!s || typeof s !== 'object') return false;
  if (s.day !== today) return false;
  if (!['daily', 'ai', 'local'].includes(s.mode)) return false;
  if (!['ready', 'playing', 'solved', 'out'].includes(s.status)) return false;
  if (!Number.isInteger(s.turns) || s.turns < 0 || s.turns > MAX_TURNS) return false;
  if (!Array.isArray(s.log) || s.log.length > MAX_TURNS || !s.log.every(validTurn)) return false;
  if (s.mode === 'daily') {
    if (s.custom) return false;
  } else if (!isCompleteSecret(s.custom)) {
    return false;
  }
  if (!Array.isArray(s.seen) || !s.seen.every((x) => typeof x === 'string')) return false;
  if (s.seenNames !== undefined && (!Array.isArray(s.seenNames) || !s.seenNames.every((x) => typeof x === 'string'))) return false;
  return true;
}

/** Read today's progress from localStorage, or start a fresh daily round. */
function loadState() {
  try {
    const s = JSON.parse(localStorage.getItem(STATE_KEY));
    if (validState(s)) {
      s.seenNames = s.seenNames || [];
      return s;
    }
  } catch {
    /* fall through to a fresh state */
  }
  return freshState();
}

/** Write today's progress to localStorage; storage errors are ignored. */
function saveState() {
  try {
    localStorage.setItem(STATE_KEY, JSON.stringify(st));
  } catch {
    /* ignore storage errors */
  }
}

let st = loadState();
let countdownTimer = 0;
let group = CHIP_GROUPS[0].id;
let bubble = null; // { mood, big, small } shown in the host's speech bubble
let setBusy = false; // true while the AI / local pool is preparing a new secret

/**
 * The secret of the current round (built-in daily secret or a custom one) in
 * the page language. Built-in secrets are localized from their canonical
 * English record by slug id, so a saved local round follows a language switch;
 * AI-written secrets have no id and are returned as written.
 */
function curSecret() {
  if (st.mode === 'daily') return localizePuzzle(secretFor(today), puzzleOverrides);
  if (st.mode === 'local' && st.custom) {
    const base = localPuzzleById(st.custom.id) || st.custom;
    return { ...localizePuzzle(base, puzzleOverrides), source: 'local' };
  }
  return st.custom;
}
/** The normalised key of the current secret, for repeat avoidance. */
const curKey = () => keyOfSecret(curSecret());

/** Localized label for an answer token. @param {string} a @returns {string} */
const answerLabel = (a) => t('answer.' + (ANSWERS.includes(a) ? a : 'cant_say'));

/** The bubble shown when a round begins. @returns {{mood: string, big: string, small: string}} */
function introBubble() {
  return { mood: 'idle', big: t('ready.title'), small: t('host.askAway') };
}

/* ------------------------------------------------------------------ *
 * Rendering
 * ------------------------------------------------------------------ */

/** Paint the host face and the speech bubble from `bubble` (or the intro). */
function paintBubble() {
  const shown = bubble || introBubble();
  const face = $('#hostFace');
  if (face) face.innerHTML = hostFace(shown.mood, 64);
  const box = $('#bubble');
  if (box) box.className = `bubble mood-${shown.mood}`;
  $('#bubbleBig').textContent = shown.big;
  $('#bubbleSmall').textContent = shown.small || '';
}

/** Set the current speech bubble and paint it. */
function setBubble(mood, big, small) {
  bubble = { mood, big, small };
}

/** Refresh the four local stat tiles from the saved history. */
function renderStats() {
  const stats = computeStats(history, today);
  $('#stStreak').textContent = String(stats.streak);
  $('#stBest').textContent = String(stats.maxStreak);
  $('#stPlayed').textContent = String(stats.played);
  $('#stAvg').textContent = stats.avgTurns == null ? '–' : String(stats.avgTurns);
}

/** Highlight the active chip tab. */
function renderTabs() {
  $$('#tabs .tab').forEach((btn) => {
    const on = btn.dataset.group === group;
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-selected', on ? 'true' : 'false');
  });
}

/**
 * Show the turn log, oldest first; an empty hint when nothing is asked yet.
 * The log is capped in height and scrolls, so pin it to the newest turn after
 * every render (including resuming a saved round) to keep the last item visible.
 */
function renderLog() {
  const items = st.log.map((turn) => {
    if (turn.t === 'guess') {
      const verdict = turn.ok ? t('answer.yes') : t('answer.no');
      return `<li>${markHtml(turn)}<span class="log-text">${esc(t('play.guessSubmit'))}: ${esc(turn.g)}</span><span class="log-answer">${esc(verdict)}</span></li>`;
    }
    return `<li>${markHtml(turn)}<span class="log-text">${esc(t('chip.' + turn.chip))}</span><span class="log-answer">${esc(answerLabel(turn.a))}</span></li>`;
  });
  const log = $('#log');
  log.innerHTML = items.length ? items.join('') : `<li class="log-empty">${esc(t('host.askAway'))}</li>`;
  log.scrollTop = log.scrollHeight;
}

/**
 * Draw the chips of the active tab. Chips already asked carry their answer
 * mark; clicking one again repeats the answer for free (no turn is used).
 */
function renderChips() {
  const asked = new Map();
  for (const turn of st.log) {
    if (turn.t === 'ask') asked.set(turn.chip, turn.a);
  }
  $('#chips').innerHTML = CHIPS.filter((chip) => chip.group === group)
    .map((chip) => {
      const a = asked.get(chip.id);
      return `<button type="button" class="chip${a ? ' asked' : ''}" data-chip="${chip.id}">${a ? markHtml({ t: 'ask', a }, 'sm') : ''}${esc(t('chip.' + chip.id))}</button>`;
    })
    .join('');
}

/** Repaint the whole play screen from st (turn meter, category hint, log, chips, bubble). */
function renderPlay() {
  const secret = curSecret();
  $('#playDay').textContent = `#${today}`;
  $('#playDate').textContent = dayLabel(today, htmlLang);
  $('#turnsUsed').textContent = String(st.turns);
  $('#pips').innerHTML = Array.from({ length: MAX_TURNS }, (_, i) => `<i${i < st.turns ? ' class="used"' : ''}></i>`).join('');
  $('#hintCat').textContent = secret.category;
  const left = Math.max(0, MAX_TURNS - st.turns);
  $('#turnsLeft').textContent = t(left === 1 ? 'play.turnsLeftOne' : 'play.turnsLeftMany', { n: left });
  renderTabs();
  renderLog();
  renderChips();
  paintBubble();
}

/** Repaint the done screen: reveal, facts, turn strip, source line and buttons. */
function renderDone() {
  const secret = curSecret();
  const solved = st.status === 'solved';
  $('#revealEmoji').textContent = secret.emoji || '❓';
  // "It was" + optional article as the small kicker; the name is the big word.
  const kicker = t('reveal.itWas', { thing: '' }).replace(/\s+/g, ' ').trim();
  $('#revealKicker').textContent = secret.article ? `${kicker} ${secret.article}` : kicker;
  $('#revealName').textContent = secret.name;
  $('#revealVerdict').textContent = solved ? t('reveal.solved', { turns: st.turns, max: MAX_TURNS }) : t('reveal.out');
  $('#strip').innerHTML = st.log.map((turn) => markHtml(turn, 'sm')).join('');
  $('#facts').innerHTML = (secret.facts || []).map((fact) => `<li>${esc(fact)}</li>`).join('');
  $('#setBy').textContent =
    st.mode === 'daily' ? t('reveal.dailyNote') : st.mode === 'ai' ? t('reveal.aiBy', { model: st.setModel || 'AI' }) : t('reveal.localBy');
  const btn = $('#newSecret');
  btn.textContent = setBusy ? t('reveal.newSecretBusy') : t('reveal.newSecret');
  btn.disabled = setBusy;
}

/** Re-render every screen region (ready / play / done) from st. */
function render() {
  const status = st.status;
  $('#ready').hidden = status !== 'ready';
  $('#play').hidden = status !== 'playing';
  $('#done').hidden = status !== 'solved' && status !== 'out';
  $('#countdown').hidden = status === 'playing';
  $('#day').textContent = `#${today}`;

  if (status === 'ready') {
    const secret = curSecret();
    $('#readyKicker').textContent = `#${today} · ${dayLabel(today, htmlLang)}`;
    $('#readyCat').textContent = secret.category;
    $('#readyHost').innerHTML = hostFace('idle', 84);
    renderStats();
  } else if (status === 'playing') {
    renderPlay();
  } else {
    renderDone();
  }
  // A screen change starts at the top of the card, clear of the sticky header.
  window.scrollTo(0, 0);
}

/** Tick the "next secret" countdown once a second; reload at UTC midnight. */
function tickCountdown() {
  const ms = msUntilNext(Date.now());
  const el = $('#wait');
  if (el) el.textContent = formatCountdown(ms);
  if (ms <= 1000) {
    // The new UTC day has started: reload to open the next daily secret.
    if (ms <= 0) {
      location.reload();
      return;
    }
  }
  clearTimeout(countdownTimer);
  countdownTimer = setTimeout(tickCountdown, 1000);
}

/* ------------------------------------------------------------------ *
 * Toast
 * ------------------------------------------------------------------ */

let toastTimer = null;

/**
 * Show a transient toast message, replacing any currently shown one.
 * @param {string} msg
 * @param {number} [ms]
 */
function toast(msg, ms) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms || 2800);
}

/* ------------------------------------------------------------------ *
 * Game actions
 * ------------------------------------------------------------------ */

/** Start today's daily secret from the ready screen. */
function startDaily() {
  if (st.status !== 'ready') return;
  st.status = 'playing';
  bubble = introBubble();
  saveState();
  render();
}

/**
 * Ask one question chip. A first ask uses a turn and records the answer from
 * the current secret; repeating a question is free and just shows the answer
 * again.
 * @param {string} chipId
 */
function askChip(chipId) {
  if (st.status !== 'playing' || setBusy || !isChipId(chipId)) return;
  const question = t('chip.' + chipId);
  const earlier = st.log.find((turn) => turn.t === 'ask' && turn.chip === chipId);
  if (earlier) {
    // Repeating a question is free: no turn is used.
    setBubble(earlier.a, answerLabel(earlier.a), t('host.askedBefore', { q: question }));
    paintBubble();
    return;
  }
  const secret = curSecret();
  const answer = secret.answers[chipId];
  st.log.push({ t: 'ask', chip: chipId, a: answer });
  st.turns += 1;
  setBubble(answer, answerLabel(answer), question);
  if (st.turns >= MAX_TURNS) {
    // The twentieth question was used without a correct guess: out of turns.
    finish('out');
  } else {
    saveState();
    renderPlay();
  }
}

/**
 * Submit the guess from the guess sheet. A wrong guess uses a turn; guessing
 * the same wrong thing again is free. A correct guess wins the round.
 */
function submitGuess() {
  if (st.status !== 'playing' || setBusy) return;
  const input = $('#guessInput');
  const text = input.value.replace(/\s+/g, ' ').trim().slice(0, MAX_GUESS_CHARS);
  if (!text) return;
  const core = guessCore(text);
  if (!core) return;
  closeGuessSheet();
  input.value = '';

  const earlier = st.log.find((turn) => turn.t === 'guess' && !turn.ok && guessCore(turn.g) === core);
  if (earlier) {
    // Already guessed this wrong: no turn is used.
    setBubble('no', t('host.stillNo'), t('host.alreadyGuessed', { guess: text }));
    paintBubble();
    return;
  }

  const ok = guessMatches(text, curSecret());
  st.log.push({ t: 'guess', g: text, ok });
  st.turns += 1;
  if (ok) {
    setBubble('win', t('host.gotIt'), text);
    finish('solved');
  } else {
    setBubble('no', t('host.nope'), t('host.notIt', { guess: text }));
    if (st.turns >= MAX_TURNS) finish('out');
    else {
      saveState();
      renderPlay();
    }
  }
}

/**
 * End the round as solved or out. Daily results update the saved history
 * (and so the streak/stats); custom AI/local rounds do not count for streaks.
 * @param {'solved'|'out'} status
 */
function finish(status) {
  st.status = status;
  saveState();
  if (st.mode === 'daily') recordDaily(status);
  render();
}

/* ------------------------------------------------------------------ *
 * Fresh content for every retry / continue beyond the initial set
 * ------------------------------------------------------------------ */

/**
 * Start a brand-new secret. Every press generates fresh content: when an AI
 * endpoint is configured, the model writes a new secret in the page's
 * language (validated, with retries); otherwise the local pool supplies an
 * unseen secret. If the AI fails, an unseen local secret fills the gap. The
 * new secret starts playing right away.
 */
async function newSecret() {
  if (setBusy) return;
  setBusy = true;
  renderDone();

  // Everything already played (plus the secret just finished) is off limits.
  const current = curSecret();
  const seenKeys = new Set([...(st.seen || []), curKey()]);
  const seenNames = [...new Set([...(st.seenNames || []), current.name])].slice(-60);
  const model = S.cfg.model;
  const hadAi = cfgReady(S.cfg);
  let secret = null;
  let aiUsed = false;

  if (hadAi) {
    toast(t('note.asking', { model }));
    try {
      const res = await requestSecret(S.cfg, {
        exclude: seenNames,
        langName: languageName(htmlLang),
        t,
      });
      if (res) {
        secret = res;
        aiUsed = true;
      } else {
        toast(t('toast.newSecretFail'));
      }
    } catch (err) {
      toast(t('toast.newSecretFail') + ' (' + describeFetchError(err, t) + ')');
    }
  }

  // No AI, or the model could not write a valid secret: use the local pool.
  if (!secret) {
    secret = Object.assign({}, localizePuzzle(freshLocalPuzzle(seenKeys), puzzleOverrides), { source: 'local' });
    if (!hadAi) toast(t('toast.newSecretLocal'));
  } else {
    toast(t('toast.newSecretAI', { model }));
  }

  // Build the new round: save the custom secret so a reload continues it.
  st.mode = aiUsed ? 'ai' : 'local';
  st.custom = secret;
  st.status = 'playing';
  st.turns = 0;
  st.log = [];
  st.seen = [...seenKeys].slice(-80);
  st.seenNames = [...new Set([...seenNames, secret.name])].slice(-60);
  st.setNo = (st.setNo || 1) + 1;
  st.setModel = aiUsed ? model : '';
  setBusy = false;
  saveState();
  bubble = introBubble();
  render();
}

/* ------------------------------------------------------------------ *
 * AI settings sheet
 * ------------------------------------------------------------------ */

/** Populate the settings form from S.cfg and show the sheet. */
function openSettings() {
  $('#cfgUrl').value = S.cfg.baseUrl || '';
  $('#cfgKey').value = S.cfg.apiKey || '';
  $('#cfgModel').value = S.cfg.model || '';
  $('#cfgTemp').value = String(S.cfg.temperature);
  $('#cfgTempVal').textContent = Number(S.cfg.temperature).toFixed(2);
  $('#cfgResolved').textContent = resolveEndpoint(S.cfg.baseUrl) || '—';
  $('#testResult').textContent = '';
  $('#testResult').className = 'testResult';
  $('#modelChips').hidden = true;
  $('#modelChips').innerHTML = '';
  $('#cfgKey').type = 'password';
  $('#toggleKey').textContent = t('settings.show');
  $('#settingsSheet').hidden = false;
  $('#cfgUrl').focus();
}

/** Hide the AI settings sheet. */
function closeSettings() {
  $('#settingsSheet').hidden = true;
}

/** Read the settings form into S.cfg, save it, refresh labels and close the sheet. */
function saveSettings() {
  S.cfg = {
    baseUrl: $('#cfgUrl').value.trim() || DEFAULT_CFG.baseUrl,
    apiKey: $('#cfgKey').value,
    model: $('#cfgModel').value.trim() || DEFAULT_CFG.model,
    temperature: Number($('#cfgTemp').value),
  };
  saveCfg();
  syncAiLabels();
  closeSettings();
  toast(cfgReady(S.cfg) ? t('toast.savedAI', { model: S.cfg.model }) : t('toast.savedLocal'));
}

/** Show or hide the API key text. */
function toggleKey() {
  const input = $('#cfgKey');
  const show = input.type === 'password';
  input.type = show ? 'text' : 'password';
  $('#toggleKey').textContent = show ? t('settings.hide') : t('settings.show');
}

/**
 * Ping the endpoint with a trivial "ready" request and report the outcome
 * in the sheet.
 */
async function testConnection() {
  const btn = $('#testConn');
  const out = $('#testResult');
  const cfg = {
    baseUrl: $('#cfgUrl').value.trim(),
    apiKey: $('#cfgKey').value,
    model: $('#cfgModel').value.trim(),
    temperature: 0.2,
  };
  if (!cfg.baseUrl || !cfg.model) {
    out.textContent = t('settings.testNeedBoth');
    out.className = 'testResult bad';
    return;
  }
  btn.disabled = true;
  out.textContent = t('settings.testing');
  out.className = 'testResult';
  try {
    await chat([{ role: 'user', content: 'Reply with the single word: ready' }], cfg, { maxTokens: 12, temperature: 0, t });
    out.textContent = t('settings.connected');
    out.className = 'testResult ok';
  } catch (err) {
    out.textContent = describeFetchError(err, t);
    out.className = 'testResult bad';
  } finally {
    btn.disabled = false;
  }
}

/** Fetch /models from the endpoint and show up to 60 ids as clickable chips. */
async function fetchModels() {
  const btn = $('#fetchModels');
  const box = $('#modelChips');
  btn.disabled = true;
  try {
    const res = await fetch(modelsEndpoint($('#cfgUrl').value.trim()), {
      headers: authHeaders({ apiKey: $('#cfgKey').value }),
    });
    if (!res.ok) throw new Error(t('err.requestFailed', { status: res.status }));
    const data = await res.json();
    const ids = (data && data.data ? data.data : []).map((m) => m && m.id).filter(Boolean).slice(0, 60);
    if (!ids.length) {
      toast(t('toast.noModels'));
      return;
    }
    box.innerHTML = ids.map((id) => `<button type="button" data-model="${esc(id)}">${esc(id)}</button>`).join('');
    box.hidden = false;
    $$('#modelChips button').forEach((b) => {
      b.onclick = () => {
        $('#cfgModel').value = b.dataset.model;
      };
    });
  } catch (err) {
    toast(describeFetchError(err, t));
  } finally {
    btn.disabled = false;
  }
}

/** Refresh AI labels and header buttons to match modelReady(). */
function syncAiLabels() {
  const ready = cfgReady(S.cfg);
  const name = ready ? String(S.cfg.model || 'AI') : t('status.local');
  $('#statusText').textContent = name;
  $('#statusPill').classList.toggle('on', ready);
  $('#statusPill').hidden = !ready;
  $('#settingsBtn').hidden = !ready;
  $('#connectBtn').hidden = ready;
  $('#aiBadge').textContent = ready ? t('ai.badgeModel') : t('ai.badgeLocal');
  $('#aiLine').textContent = ready ? t('ai.lineModel', { name }) : t('ai.lineLocal');
}

/* ------------------------------------------------------------------ *
 * Guess sheet
 * ------------------------------------------------------------------ */

/**
 * Open the guess sheet and focus its input. The device's native keyboard is
 * used so any language and script can be typed (an on-screen alphabet
 * keyboard could only enter Latin letters).
 */
function openGuessSheet() {
  if (st.status !== 'playing' || setBusy) return;
  $('#guessSheet').hidden = false;
  const input = $('#guessInput');
  input.value = '';
  input.focus();
}

/** Hide the guess sheet. */
function closeGuessSheet() {
  $('#guessSheet').hidden = true;
}

/* ------------------------------------------------------------------ *
 * Share
 * ------------------------------------------------------------------ */

/** The link to put in a shared result: the current page without any hash. */
function shareUrl() {
  return location.href.split('#')[0];
}

/**
 * Copy text to the clipboard with a fallback for older browsers.
 * @param {string} text
 * @returns {Promise<boolean>} true when the text was copied
 */
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const area = document.createElement('textarea');
      area.value = text;
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand('copy');
      area.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

/** Share the page link with the system sheet, else copy it. */
async function shareLink() {
  const url = shareUrl();
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({ title: BRAND_NAME, url });
      return;
    } catch (err) {
      if (err && err.name === 'AbortError') return;
    }
  }
  toast((await copyText(url)) ? t('nav.copied') : t('toast.copyFail'));
}

/** Share the result text (never the secret) with the system sheet, else copy it. */
async function shareResultText() {
  const text = shareText({ day: today, status: st.status, turns: st.turns, log: st.log }, shareUrl());
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({ title: BRAND_NAME, text });
      return;
    } catch (err) {
      if (err && err.name === 'AbortError') return;
    }
  }
  toast((await copyText(text)) ? t('toast.copyOk') : t('toast.copyFail'));
}

/* ------------------------------------------------------------------ *
 * Contact sheet
 * ------------------------------------------------------------------ */

const contactSheet = $('#contactSheet');

/** Show the contact sheet. */
function openContact() {
  if (!contactSheet) return;
  contactSheet.hidden = false;
  setTimeout(() => $('#cfName')?.focus(), 30);
}

/** Hide the contact sheet. */
function closeContact() {
  if (contactSheet) contactSheet.hidden = true;
}

/** Wire the contact form: validate, post to the shared endpoint, report status. */
function wireContact() {
  const form = $('#contactForm');
  if (!form) return;
  const send = $('#cfSend');
  const status = $('#contactStatus');
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (send.disabled) return;
    /**
     * Show a validation/success message in the contact sheet status area.
     * @param {string} msg @param {boolean} ok
     */
    const showStatus = (msg, ok) => {
      status.hidden = false;
      status.textContent = msg;
      status.className = 'cStatus ' + (ok ? 'ok' : 'err');
    };
    const name = $('#cfName').value.trim();
    const email = $('#cfEmail').value.trim();
    const message = $('#cfMessage').value.trim();
    if (!name) return showStatus(t('contact.errName'), false);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return showStatus(t('contact.errEmail'), false);
    if (message.length < 10) return showStatus(t('contact.errMessage'), false);
    send.disabled = true;
    const sendLabel = send.querySelector('span');
    const oldLabel = sendLabel ? sendLabel.textContent : '';
    if (sendLabel) sendLabel.textContent = t('contact.sending');
    try {
      // Same shared contact endpoint as the other -ai tools.
      const body = new URLSearchParams({
        name,
        email,
        message,
        website: form.querySelector('[name="website"]').value || '',
      });
      const res = await fetch('https://jctansg.alwaysdata.net/contact/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
        body,
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        form.reset();
        showStatus(t('contact.success'), true);
        setTimeout(closeContact, 2200);
      } else {
        showStatus(t('contact.error'), false);
      }
    } catch {
      showStatus(t('contact.error'), false);
    } finally {
      send.disabled = false;
      if (sendLabel) sendLabel.textContent = oldLabel;
    }
  });
}

/* ------------------------------------------------------------------ *
 * Language selector
 * ------------------------------------------------------------------ */

/** Wire the language menu: it switches to the chosen language's static page. */
function wireLangSelect() {
  const langSelect = $('#langSelect');
  if (!langSelect) return;
  const langBtn = langSelect.querySelector('.lang-btn');
  const langMenu = langSelect.querySelector('.lang-menu');
  const langItems = [...langMenu.querySelectorAll('li')];
  const langFull = langBtn.querySelector('.lang-full');
  const langCode = langBtn.querySelector('.lang-code');
  const curLang = document.documentElement.dataset.lang || 'en';

  /** Highlight the item matching the current page language. */
  const mark = () => {
    langItems.forEach((li) => {
      const on = li.dataset.lang === curLang;
      li.setAttribute('aria-selected', on ? 'true' : 'false');
      if (on) {
        langFull.textContent = li.dataset.full;
        langCode.textContent = li.dataset.code;
      }
    });
  };
  /** Close the language menu and reset aria-expanded. */
  const closeLang = () => {
    langMenu.hidden = true;
    langBtn.setAttribute('aria-expanded', 'false');
  };
  mark();
  langBtn.addEventListener('click', () => {
    const open = langMenu.hidden;
    langMenu.hidden = !open;
    langBtn.setAttribute('aria-expanded', String(open));
  });
  langItems.forEach((li) => li.addEventListener('click', () => (location.href = li.dataset.value)));
  document.addEventListener('click', (e) => {
    if (!langSelect.contains(e.target)) closeLang();
  });
}

/* ------------------------------------------------------------------ *
 * Wiring & boot
 * ------------------------------------------------------------------ */

/** Bind all game, sheet, language, share and contact handlers. */
function wire() {
  // AI settings open from the header button, connect button, status pill and card link.
  $('#settingsBtn').onclick = openSettings;
  $('#connectBtn').onclick = openSettings;
  $('#statusPill').onclick = openSettings;
  $('#aiSettingsBtn').onclick = openSettings;

  $('#start').onclick = startDaily;
  $('#openGuess').onclick = openGuessSheet;
  $('#guessForm').addEventListener('submit', (e) => {
    e.preventDefault();
    submitGuess();
  });
  $('#newSecret').addEventListener('click', newSecret);
  $('#shareResult').addEventListener('click', shareResultText);
  $('#shareBtn').addEventListener('click', shareLink);
  $('#footShare').addEventListener('click', shareLink);

  $('#tabs').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-group]');
    if (!btn) return;
    group = btn.dataset.group;
    renderTabs();
    renderChips();
  });
  $('#chips').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-chip]');
    if (!btn) return;
    askChip(btn.dataset.chip);
  });

  $$('[data-close-guess]').forEach((el) => el.addEventListener('click', closeGuessSheet));
  $$('[data-close-settings]').forEach((el) => el.addEventListener('click', closeSettings));
  $$('[data-close-contact]').forEach((el) => el.addEventListener('click', closeContact));
  $$('[data-contact-open]').forEach((el) => el.addEventListener('click', openContact));

  $('#settingsForm').addEventListener('submit', (e) => {
    e.preventDefault();
    saveSettings();
  });
  $('#toggleKey').addEventListener('click', toggleKey);
  $('#testConn').addEventListener('click', testConnection);
  $('#fetchModels').addEventListener('click', fetchModels);
  $('#cfgUrl').addEventListener('input', () => {
    $('#cfgResolved').textContent = resolveEndpoint($('#cfgUrl').value) || '—';
  });
  $('#cfgTemp').addEventListener('input', () => {
    $('#cfgTempVal').textContent = Number($('#cfgTemp').value).toFixed(2);
  });

  wireLangSelect();
  wireContact();

  // Escape closes the open sheet (guess, contact, settings, language menu).
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!$('#guessSheet').hidden) closeGuessSheet();
    else if (!$('#settingsSheet').hidden) closeSettings();
    else if (contactSheet && !contactSheet.hidden) closeContact();
    else {
      const menu = document.querySelector('#langSelect .lang-menu');
      if (menu && !menu.hidden) {
        menu.hidden = true;
        document.querySelector('#langSelect .lang-btn')?.setAttribute('aria-expanded', 'false');
      }
    }
  });
}

loadCfg();
syncAiLabels();
wire();

// Resume an in-progress round: show the last answer in the host's bubble.
if (st.status === 'playing' && st.log.length) {
  const last = st.log[st.log.length - 1];
  if (last.t === 'ask') bubble = { mood: last.a, big: answerLabel(last.a), small: t('chip.' + last.chip) };
  else bubble = { mood: last.ok ? 'win' : 'no', big: last.ok ? t('host.gotIt') : t('host.nope'), small: last.g };
} else if (st.status === 'playing') {
  bubble = introBubble();
}

render();
tickCountdown();
