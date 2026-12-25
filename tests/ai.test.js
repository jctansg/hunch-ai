import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_ATTEMPTS,
  authHeaders,
  buildSecretMessages,
  chat,
  checkSecret,
  languageName,
  modelReady,
  modelsEndpoint,
  normalizeAnswer,
  parseSecretReply,
  requestSecret,
  resolveEndpoint,
} from '../src/lib/ai.js';
import { PUZZLES } from '../src/lib/puzzles.js';
import { CHIPS } from '../src/lib/chips.js';
import { keyOfSecret } from '../src/lib/game.js';

/* A valid raw AI reply built from the first built-in secret. */
function rawSecret(overrides = {}) {
  const p = PUZZLES[0];
  return {
    name: p.name,
    article: p.article,
    emoji: p.emoji,
    aliases: p.aliases,
    category: p.category,
    facts: p.facts,
    answers: { ...p.answers },
    ...overrides,
  };
}

/* Replace global fetch with a scripted list of reply texts (or errors). */
function mockFetch(replies) {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init, body: JSON.parse(init.body) });
    const next = replies[Math.min(calls.length - 1, replies.length - 1)];
    if (next instanceof Error) throw next;
    return {
      ok: true,
      status: 200,
      json: async () => ({ choices: [{ message: { content: next } }] }),
    };
  };
  return { calls, restore: () => (globalThis.fetch = original) };
}

test('normalizeAnswer maps spellings to the four tokens', () => {
  for (const v of ['yes', 'Y', 'true', ' YES ']) assert.equal(normalizeAnswer(v), 'yes');
  for (const v of ['no', 'N', 'false']) assert.equal(normalizeAnswer(v), 'no');
  for (const v of ['sometimes', 'maybe', 'S']) assert.equal(normalizeAnswer(v), 'sometimes');
  for (const v of ["can't say", 'cant_say', 'cannot_say', 'cantsay', 'unknown', 'unsure']) {
    assert.equal(normalizeAnswer(v), 'cant_say');
  }
  assert.equal(normalizeAnswer('perhaps'), null);
  assert.equal(normalizeAnswer(undefined), null);
});

test('resolveEndpoint and modelsEndpoint normalize base URLs', () => {
  assert.equal(resolveEndpoint(''), '');
  assert.equal(resolveEndpoint('  https://api.openai.com/v1/ '), 'https://api.openai.com/v1/chat/completions');
  assert.equal(resolveEndpoint('https://api.openai.com/v1/chat/completions'), 'https://api.openai.com/v1/chat/completions');
  assert.equal(resolveEndpoint('https://openrouter.ai/api'), 'https://openrouter.ai/api/v1/chat/completions');
  assert.equal(modelsEndpoint('https://api.openai.com/v1'), 'https://api.openai.com/v1/models');
});

test('modelReady, authHeaders and languageName', () => {
  assert.equal(modelReady({ baseUrl: '', apiKey: '', model: '' }), false);
  assert.equal(modelReady({ baseUrl: 'https://api.openai.com/v1', apiKey: '', model: 'gpt-4o-mini' }), false);
  assert.equal(modelReady({ baseUrl: 'https://api.openai.com/v1', apiKey: 'sk-x', model: 'gpt-4o-mini' }), true);
  assert.equal(modelReady({ baseUrl: 'http://localhost:11434/v1', apiKey: '', model: 'llama3' }), true);
  assert.equal(authHeaders({ apiKey: ' sk-1 ' }).Authorization, 'Bearer sk-1');
  assert.equal(authHeaders({}).Authorization, undefined);
  assert.equal(languageName('ja'), 'Japanese');
  assert.equal(languageName('vi'), 'Vietnamese');
  assert.equal(languageName('vn'), 'Vietnamese');
  assert.equal(languageName('ar'), 'Arabic');
  assert.equal(languageName('xx'), 'English');
});

test('parseSecretReply reads bare, fenced and prose-wrapped JSON', () => {
  assert.deepEqual(parseSecretReply('{"secret":{"name":"x"}}'), { secret: { name: 'x' } });
  assert.deepEqual(parseSecretReply('```json\n{"name":"x"}\n```'), { name: 'x' });
  assert.deepEqual(parseSecretReply('Here it is: {"name":"x"} hope that helps'), { name: 'x' });
  assert.equal(parseSecretReply('not json at all'), null);
  assert.equal(parseSecretReply('[1,2]'), null);
});

test('checkSecret accepts a complete secret and reports each problem', () => {
  const ok = checkSecret({ secret: rawSecret() }, new Set());
  assert.deepEqual(ok.problems, []);
  assert.equal(ok.secret.source, 'ai');
  assert.equal(ok.secret.name, 'Umbrella');
  assert.equal(Object.keys(ok.secret.answers).length, CHIPS.length);

  const badJson = checkSecret(null);
  assert.equal(badJson.secret, null);
  assert.ok(badJson.problems.length > 0);

  const tooShort = checkSecret(rawSecret({ name: '', facts: ['short'] }));
  assert.equal(tooShort.secret, null);
  assert.ok(tooShort.problems.some((p) => p.includes('"name"')));
  assert.ok(tooShort.problems.some((p) => p.includes('facts')));

  const missingChip = { ...rawSecret().answers };
  delete missingChip.living;
  const missing = checkSecret(rawSecret({ answers: missingChip }));
  assert.equal(missing.secret, null);
  assert.ok(missing.problems.some((p) => p.includes('living')));

  const badAnswer = checkSecret(rawSecret({ answers: { ...rawSecret().answers, sky: 'perhaps' } }));
  assert.equal(badAnswer.secret, null);
  assert.ok(badAnswer.problems.some((p) => p.includes('sky')));

  const seen = new Set([keyOfSecret(PUZZLES[0])]);
  const repeat = checkSecret(rawSecret(), seen);
  assert.equal(repeat.secret, null);
  assert.ok(repeat.problems.some((p) => p.includes('already played')));

  // Emoji and aliases are normalized rather than rejected.
  const light = checkSecret(rawSecret({ emoji: 'x'.repeat(40), aliases: ['  ', 'brolly', 'Brolly', 'rain umbrella'] }));
  assert.equal(light.secret.emoji, '❓');
  assert.deepEqual(light.secret.aliases, ['brolly', 'rain umbrella']);
});

test('buildSecretMessages asks for the page language and lists the played secrets', () => {
  const [system, user] = buildSecretMessages(['Umbrella', 'Pineapple'], 'Japanese');
  assert.equal(system.role, 'system');
  assert.ok(system.content.includes('in Japanese'));
  for (const chip of CHIPS) assert.ok(system.content.includes(`- ${chip.id}: ${chip.text}`));
  assert.ok(user.content.includes('- Umbrella'));
  assert.ok(user.content.includes('- Pineapple'));
  const [, noAvoid] = buildSecretMessages([], 'Arabic');
  assert.ok(!noAvoid.content.includes('already played'));
});

test('requestSecret retries an invalid reply and returns the valid one', async () => {
  const valid = JSON.stringify({ secret: rawSecret() });
  const mock = mockFetch(['not json', '{"secret":{"name":"x"}}', valid]);
  try {
    const secret = await requestSecret(
      { baseUrl: 'https://example.test/v1', apiKey: 'k', model: 'm', temperature: 0.4 },
      { exclude: ['Brolly'], langName: 'Japanese', t: (key) => key },
    );
    assert.equal(mock.calls.length, 3);
    assert.equal(secret.name, 'Umbrella');
    assert.equal(secret.source, 'ai');
    const first = mock.calls[0].body;
    assert.equal(first.model, 'm');
    assert.equal(first.temperature, 0.4);
    assert.equal(first.messages.length, 2);
    assert.ok(mock.calls[0].url.endsWith('/v1/chat/completions'));
    // The retry prompt shows the refused reply and the reason.
    const third = mock.calls[2].body.messages;
    assert.equal(third[third.length - 1].role, 'user');
    assert.ok(third[third.length - 1].content.includes('rejected'));
  } finally {
    mock.restore();
  }
});

test('requestSecret gives up after MAX_ATTEMPTS and returns null', async () => {
  const mock = mockFetch(['{}']);
  try {
    const secret = await requestSecret(
      { baseUrl: 'https://example.test/v1', apiKey: 'k', model: 'm', temperature: 0.7 },
      { exclude: [], langName: 'English', t: (key) => key },
    );
    assert.equal(secret, null);
    assert.equal(mock.calls.length, MAX_ATTEMPTS);
  } finally {
    mock.restore();
  }
});

test('chat reports HTTP errors with status and an empty endpoint', async () => {
  await assert.rejects(
    () => chat([{ role: 'user', content: 'hi' }], { baseUrl: '', model: 'm' }, { t: (key) => key }),
    /err\.noEndpoint/,
  );
  const original = globalThis.fetch;
  globalThis.fetch = async () => ({
    ok: false,
    status: 401,
    text: async () => JSON.stringify({ error: { message: 'bad key' } }),
  });
  try {
    await assert.rejects(
      () => chat([{ role: 'user', content: 'hi' }], { baseUrl: 'https://example.test/v1', apiKey: 'k', model: 'm' }, { t: (k, v) => `${k}:${v?.status ?? ''}`, timeoutMs: 500 }),
      (err) => err.status === 401 && err.message.includes('401') && err.message.includes('bad key'),
    );
  } finally {
    globalThis.fetch = original;
  }
});
