/*
 * AI helpers — bring your own key (BYOK).
 *
 * The browser talks straight to any OpenAI-compatible chat completions
 * endpoint configured in AI settings. Nothing is sent to a server of ours.
 * The same conventions as the other -ai tools:
 *   resolveEndpoint()  — normalizes a base URL to …/chat/completions
 *   chat()             — one request with a timeout and friendly errors
 *   requestSecret()    — asks the model for a fresh secret in the page
 *                        language, validates every field and asks again (up to
 *                        3 attempts) when a reply is unusable. The local pool
 *                        fills any gap in app.js.
 */

import { CHIPS } from './chips.js';
import { ANSWERS, isCompleteSecret, keyOfSecret, normalizeText } from './game.js';

/* Default endpoint settings; stored in localStorage by app.js. */
export const DEFAULT_CFG = { baseUrl: '', apiKey: '', model: '', temperature: 0.7 };

/** How many times the model is asked to fix an invalid secret. */
export const MAX_ATTEMPTS = 3;

/**
 * Normalize a user-entered base URL into a full chat-completions endpoint:
 * keeps an explicit …/chat/completions URL, appends /chat/completions to a
 * versioned base (…/v1), and prefixes /v1/ otherwise.
 * @param {string} raw - user-entered base URL or endpoint
 * @returns {string} resolved endpoint URL, or '' when input is empty
 */
export function resolveEndpoint(raw) {
  let u = String(raw || '').trim().replace(/\s+/g, '');
  if (!u) return '';
  u = u.replace(/\/+$/, '');
  if (/\/chat\/completions$/i.test(u)) return u;
  if (/\/v\d+[a-z0-9]*$/i.test(u)) return u + '/chat/completions';
  return u + '/v1/chat/completions';
}

/**
 * Derive the OpenAI-compatible /models listing URL from the configured base URL.
 * @param {string} baseUrl - configured base URL
 * @returns {string}
 */
export function modelsEndpoint(baseUrl) {
  return resolveEndpoint(baseUrl).replace(/\/chat\/completions$/i, '') + '/models';
}

/**
 * Build request headers for a chat call: JSON content type plus a Bearer
 * Authorization header when apiKey is set.
 * @param {{apiKey?: string}} cfg - settings object
 * @returns {Object<string, string>} headers map
 */
export function authHeaders(cfg) {
  const h = { 'Content-Type': 'application/json' };
  if (cfg.apiKey && cfg.apiKey.trim()) h.Authorization = 'Bearer ' + cfg.apiKey.trim();
  return h;
}

/**
 * Whether the settings can serve model calls: baseUrl and model must be set,
 * and an API key is required unless the endpoint is not api.openai.com
 * (self-hosted gateways may be open).
 * @param {{baseUrl?: string, apiKey?: string, model?: string}} cfg - settings object
 * @returns {boolean}
 */
export function modelReady(cfg) {
  if (!String(cfg.baseUrl || '').trim() || !String(cfg.model || '').trim()) return false;
  if (cfg.apiKey && cfg.apiKey.trim()) return true;
  return !/api\.openai\.com/i.test(cfg.baseUrl);
}

/**
 * Map a thrown fetch/chat error to a friendly localized message.
 * AbortError → timeout, TypeError → unreachable, errors carrying a status keep
 * their message, anything else falls back to err.message or a generic string.
 * @param {*} err - error thrown by fetch() or chat()
 * @param {function(string, object=): string} t - translator
 * @returns {string}
 */
export function describeFetchError(err, t) {
  if (err && err.name === 'AbortError') return t('err.timeout');
  if (err && err.status) return err.message;
  if (err instanceof TypeError) return t('err.unreachable');
  return (err && err.message) || t('err.generic');
}

/**
 * POST one chat-completions request to the configured endpoint.
 * Aborts after 30 s and unwraps array-shaped content parts (some providers
 * return content as [{type:'text', text:…}] rather than a plain string).
 * @param {Array<{role: string, content: string}>} messages - OpenAI-style messages
 * @param {{baseUrl: string, apiKey?: string, model: string, temperature?: number}} cfg - endpoint settings
 * @param {{temperature?: number, maxTokens?: number, timeoutMs?: number, t: function(string, object=): string}} [opts] - overrides and translator
 * @returns {Promise<string>} the assistant's text content, trimmed
 * @throws {Error} localized message on missing endpoint, network failure,
 *   HTTP error (err.status set), non-JSON response, or empty reply
 */
export async function chat(messages, cfg, opts = {}) {
  const { t = (key) => key } = opts;
  const url = resolveEndpoint(cfg.baseUrl);
  if (!url) throw new Error(t('err.noEndpoint'));
  const body = {
    model: cfg.model,
    messages,
    temperature: opts.temperature != null ? opts.temperature : Number(cfg.temperature),
    max_tokens: opts.maxTokens || 1600,
    stream: false,
  };
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutMs = opts.timeoutMs || 30000;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: authHeaders(cfg),
      body: JSON.stringify(body),
      signal: ctrl ? ctrl.signal : undefined,
    });
  } catch (err) {
    if (timer) clearTimeout(timer);
    throw new Error(describeFetchError(err, t));
  }
  if (timer) clearTimeout(timer);
  if (!res.ok) {
    let detail = '';
    try {
      const txt = await res.text();
      try {
        const j = JSON.parse(txt);
        detail = (j && j.error && (j.error.message || j.error)) || j.message || '';
      } catch {
        detail = txt;
      }
    } catch {
      /* ignore: the status code below is enough */
    }
    const err = new Error(t('err.requestFailed', { status: res.status }) + (detail ? ': ' + String(detail).slice(0, 240) : ''));
    err.status = res.status;
    throw err;
  }
  let data;
  try {
    data = await res.json();
  } catch {
    throw new Error(t('err.notJson'));
  }
  const msg = data && data.choices && data.choices[0] && data.choices[0].message;
  let content = msg ? msg.content : '';
  if (Array.isArray(content)) content = content.map((c) => (c && (c.text || c.content)) || '').join('');
  content = String(content || '').trim();
  if (!content) throw new Error(t('err.emptyReply'));
  return content;
}

/**
 * Pull the human language name for the AI prompt from the page's html lang
 * attribute (e.g. "ja" → "Japanese", "vi" → "Vietnamese").
 * @param {string} tag - BCP-47-ish language tag
 * @returns {string}
 */
export function languageName(tag) {
  const names = {
    en: 'English',
    zh: 'Chinese',
    hi: 'Hindi',
    es: 'Spanish',
    fr: 'French',
    id: 'Indonesian',
    pt: 'Portuguese',
    ru: 'Russian',
    ar: 'Arabic',
    ja: 'Japanese',
    ko: 'Korean',
    vi: 'Vietnamese',
    vn: 'Vietnamese',
  };
  const code = String(tag || 'en').slice(0, 2).toLowerCase();
  return names[code] || 'English';
}

/**
 * Map the different spellings a model may use for an answer onto the four
 * tokens the game understands. Returns null for anything else.
 * @param {unknown} value - raw answer from the model
 * @returns {'yes'|'no'|'sometimes'|'cant_say'|null}
 */
export function normalizeAnswer(value) {
  const text = String(value == null ? '' : value)
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[\s-]+/g, '_')
    .replace(/[^a-z_]/g, '')
    .replace(/^_+|_+$/g, '');
  if (text === 'yes' || text === 'y' || text === 'true') return 'yes';
  if (text === 'no' || text === 'n' || text === 'false') return 'no';
  if (text === 'sometimes' || text === 'maybe' || text === 's') return 'sometimes';
  if (['cant_say', 'cannot_say', 'cant', 'cantsay', 'unsure', 'unknown'].includes(text)) return 'cant_say';
  return null;
}

/**
 * Build the chat messages that ask the model for one fresh secret for the
 * game. The instructions stay English; the model is told to write every text
 * field in the page's language. The previous secrets are listed as "do not
 * choose again" so each retry brings something new.
 * @param {Array<string>} exclude - names of secrets already played
 * @param {string} langName - human name of the page language (e.g. "Japanese")
 * @returns {Array<{role: string, content: string}>}
 */
export function buildSecretMessages(exclude, langName) {
  const avoid = (exclude || []).filter(Boolean).slice(-40);
  const chips = CHIPS.map((chip) => `- ${chip.id}: ${chip.text}`).join('\n');
  const system = [
    'You are the secret writer for Hunch, a game of twenty questions.',
    'Choose ONE secret thing for the host to think of: a common, concrete, widely known thing — an animal, a food, an object, a place, a natural thing or an invention. Never a real living person, never something offensive, and never something too obscure to guess.',
    'Write the "name", "article", "category", "aliases" and every fact in ' + langName + '. The JSON keys and the answer tokens stay in English exactly as listed.',
    'The player asks yes/no questions using fixed chips. For every chip give one answer token: "yes" (true of it), "no" (false), "sometimes" (true of some of them or in some cases) or "cant_say" (nobody can judge). Every answer must agree with the facts.',
    'Answer rules so the answers are consistent: things that come in every colour answer "sometimes" to the colour chips; things nobody invented answer "no" to "Was it invented after 1800?"; things that are not food answer "no" to "Does it taste sweet?"; size compares the usual one; "vehicle" means it carries people or goods; "flat" means wide and thin rather than round or bulky; "usually found in a city" means typical of towns and cities rather than wild places.',
    '"article" is the article to put before the name in ' + langName + ' (like "a", "an" or "the"), or "" when the language does not use one.',
    '',
    'The fifty-four chips (id: question):',
    chips,
    '',
    'Reply with one JSON object and nothing else, in this shape:',
    '{"secret":{"name":"<the answer>","article":"<article or empty>","emoji":"<one emoji>","aliases":["<other accepted names>"],"category":"<short hint shown before asking>","facts":["<five to seven plain facts>"],"answers":{"living":"yes","animal":"no","plant":"no","manmade":"no","electric":"no","food":"no","fruitveg":"no","place":"no","building":"no","vehicle":"no","after1800":"no","in1500":"no","hand":"no","pocket":"no","person":"no","car":"no","house":"no","round":"no","long":"no","heavier":"no","flat":"no","metal":"no","wood":"no","glass":"no","soft":"no","sharp":"no","hot":"no","green":"no","yellow":"no","white":"no","black":"no","smell":"no","sweet":"no","legs":"no","fly":"no","swim":"no","fur":"no","moves":"no","wheels":"no","sound":"no","light":"no","hunts":"no","home":"no","kitchen":"no","outdoors":"no","water":"no","snow":"no","shop":"no","hurt":"no","pet":"no","fun":"no","night":"no","sky":"no","city":"no"}}}',
  ].join('\n');

  const user = [
    'Write one fresh secret with five to seven facts and an answer for all fifty-four chips.',
    'Every chip id from the list must be present in "answers".',
    avoid.length ? 'Do not choose any of these secrets that were already played:\n' + avoid.map((name) => '- ' + String(name).slice(0, 80)).join('\n') : '',
    'Reply with JSON only.',
  ]
    .filter(Boolean)
    .join('\n');

  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}

/**
 * Take the JSON object out of a model reply: the bare object, or the object
 * inside a ``` fence or surrounded by stray prose.
 * @param {string} text
 * @returns {Record<string, unknown>|null}
 */
export function parseSecretReply(text) {
  let trimmed = String(text || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  if (!trimmed.startsWith('{')) {
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start >= 0 && end > start) trimmed = trimmed.slice(start, end + 1);
  }
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) return null;
  try {
    const value = JSON.parse(trimmed);
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

/**
 * Make one model-supplied text value safe for display: strip control
 * characters, collapse whitespace and cap the length so a runaway reply cannot
 * bloat the card or inject line breaks.
 * @param {*} value - raw value from the parsed JSON reply
 * @param {number} max - maximum number of characters to keep
 * @returns {string}
 */
const cleanLine = (value, max) =>
  String(value == null ? '' : value)
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);

/**
 * Validate and normalize one raw secret object from a model reply.
 *
 * A reply is accepted only when it has a name, a category, at least three
 * facts, and a valid answer token for every one of the fifty-four chips. Problems
 * are returned as short English sentences so the retry prompt can tell the
 * model exactly what to fix. `seen` holds the keys of secrets already played
 * to keep each retry fresh.
 * @param {*} raw - parsed JSON object from the model
 * @param {Set<string>} [seen] - keys of secrets that must not be reused
 * @returns {{secret: object|null, problems: string[]}}
 */
export function checkSecret(raw, seen) {
  const problems = [];
  const data = raw && typeof raw === 'object' && raw.secret && typeof raw.secret === 'object' ? raw.secret : raw;
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { secret: null, problems: ['The reply was not a JSON object with a secret.'] };
  }

  const name = cleanLine(data.name, 48);
  if (name.length < 2) problems.push('"name" is missing or too short.');
  else if (seen && seen.has(keyOfSecret({ name }))) problems.push('The secret must be different from secrets already played.');

  const article = cleanLine(data.article, 12);
  const emojiRaw = cleanLine(data.emoji, 16);
  const emoji = Array.from(emojiRaw).length > 0 && Array.from(emojiRaw).length <= 6 ? emojiRaw : '❓';

  const aliases = [];
  if (Array.isArray(data.aliases)) {
    for (const alias of data.aliases) {
      const text = cleanLine(alias, 48);
      if (text.length >= 2 && text.toLowerCase() !== name.toLowerCase() && !aliases.some((a) => a.toLowerCase() === text.toLowerCase())) aliases.push(text);
      if (aliases.length >= 8) break;
    }
  }

  const category = cleanLine(data.category, 80);
  if (category.length < 2) problems.push('"category" is missing.');

  const facts = [];
  if (Array.isArray(data.facts)) {
    for (const fact of data.facts) {
      const text = cleanLine(fact, 240);
      if (text.length >= 8 && !facts.includes(text)) facts.push(text);
      if (facts.length >= 10) break;
    }
  }
  if (facts.length < 3) problems.push('Give at least three facts (five to seven is best).');

  const answers = {};
  const bad = [];
  const rawAnswers = data.answers && typeof data.answers === 'object' && !Array.isArray(data.answers) ? data.answers : {};
  for (const chip of CHIPS) {
    const value = normalizeAnswer(rawAnswers[chip.id]);
    if (value) answers[chip.id] = value;
    else bad.push(chip.id);
  }
  if (bad.length) {
    problems.push('Missing or invalid answers for chips: ' + bad.slice(0, 60).join(', ') + '.');
  }

  if (problems.length) return { secret: null, problems };

  const secret = {
    name,
    article,
    emoji,
    aliases,
    category,
    facts,
    answers,
    source: 'ai',
  };
  if (!isCompleteSecret(secret)) {
    return { secret: null, problems: ['The secret was incomplete. Answer all fifty-four chips with yes, no, sometimes or cant_say.'] };
  }
  return { secret, problems: [] };
}

/**
 * Ask the model for one fresh secret for the game.
 *
 * Every reply goes through checkSecret(); an invalid reply is refused, the
 * model is told what was wrong, and it is asked again (up to MAX_ATTEMPTS).
 * Valid secrets are never collected partially: one bad field rejects the whole
 * secret, because a game needs a consistent answer for every chip. Returns
 * null when no valid secret could be written (the caller falls back to the
 * local pool).
 * @param {{baseUrl: string, apiKey?: string, model: string, temperature?: number}} cfg - endpoint settings
 * @param {object} opts - request options
 * @param {Iterable<string>} [opts.exclude] - names of secrets already played
 * @param {string} opts.langName - page language name for the model to write in
 * @param {function(string, object=): string} opts.t - translator for errors
 * @returns {Promise<object|null>} accepted secret, or null when none was valid
 * @throws {Error} endpoint/network errors from chat()
 */
export async function requestSecret(cfg, opts) {
  const { exclude = [], langName, t } = opts;
  const seen = new Set([...exclude].map((name) => keyOfSecret({ name })));
  const messages = buildSecretMessages([...exclude], langName);
  let lastRaw = '';
  let lastProblems = [];

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    if (attempt > 1) {
      // Show the model its refused reply and the exact problems to fix.
      messages.push({ role: 'assistant', content: String(lastRaw).slice(0, 4000) });
      messages.push({
        role: 'user',
        content:
          'Your previous JSON was rejected: ' +
          lastProblems.join(' ') +
          ' Reply with the corrected JSON object only, with all fifty-four chip ids in "answers".',
      });
    }
    lastRaw = await chat(messages, cfg, { temperature: cfg.temperature, maxTokens: 1600, t });
    const raw = parseSecretReply(lastRaw);
    if (!raw) {
      lastProblems = ['The reply was not valid JSON.'];
      continue;
    }
    const result = checkSecret(raw, seen);
    if (result.secret) return result.secret;
    lastProblems = result.problems;
  }
  return null;
}
