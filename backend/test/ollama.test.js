const assert = require('node:assert/strict');
const { test } = require('node:test');
const { z } = require('zod');

const { createOllamaGenerator } = require('../src/aiInsights');
const { createOllamaClient, toOllamaSchema } = require('../src/ollama');

/** A fake Ollama server that records requests and replies with `answer`. */
function fakeFetch(answer, { status = 200 } = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, headers: init.headers, body: JSON.parse(init.body) });
    return {
      ok: status < 400,
      status,
      json: async () => ({ message: { role: 'assistant', content: typeof answer === 'string' ? answer : JSON.stringify(answer) } }),
      text: async () => 'error body',
    };
  };
  return { fetchImpl, calls };
}

const Schema = z.object({ n: z.number().int(), label: z.string().nullable() });

test('sends a schema-constrained chat request and validates the answer', async () => {
  const { fetchImpl, calls } = fakeFetch({ n: 3, label: null });
  const client = createOllamaClient({ host: 'http://localhost:11434/', model: 'gemma3:4b', fetchImpl });
  const result = await client.chatJson({ system: 'sys', prompt: 'hi', images: ['QUJD'], schema: Schema });

  assert.deepEqual(result, { n: 3, label: null });
  const [call] = calls;
  assert.equal(call.url, 'http://localhost:11434/api/chat');
  assert.equal(call.body.model, 'gemma3:4b');
  assert.equal(call.body.stream, false);
  assert.deepEqual(call.body.messages[1].images, ['QUJD']);
  assert.equal(call.body.format.type, 'object');
  assert.equal(call.headers.Authorization, undefined, 'self-hosted needs no key');
});

test('sends the key for Ollama Cloud', async () => {
  const { fetchImpl, calls } = fakeFetch({ n: 1, label: 'x' });
  const client = createOllamaClient({ host: 'https://ollama.com', model: 'm', apiKey: 'k123', fetchImpl });
  await client.chatJson({ system: 's', prompt: 'p', schema: Schema });
  assert.equal(calls[0].headers.Authorization, 'Bearer k123');
});

test('rejects answers that are not JSON or do not match the schema', async () => {
  const notJson = createOllamaClient({ host: 'h', model: 'm', fetchImpl: fakeFetch('sorry, I cannot').fetchImpl });
  await assert.rejects(notJson.chatJson({ system: 's', prompt: 'p', schema: Schema }), /not JSON/);
  const wrongShape = createOllamaClient({ host: 'h', model: 'm', fetchImpl: fakeFetch({ n: 'three' }).fetchImpl });
  await assert.rejects(wrongShape.chatJson({ system: 's', prompt: 'p', schema: Schema }), /expected shape/);
});

test('reports HTTP errors with their status and unreachable servers clearly', async () => {
  const unauthorized = createOllamaClient({ host: 'h', model: 'm', fetchImpl: fakeFetch({}, { status: 401 }).fetchImpl });
  await assert.rejects(unauthorized.chatJson({ system: 's', prompt: 'p', schema: Schema }), (err) => err.status === 401);
  const down = createOllamaClient({
    host: 'http://localhost:1',
    model: 'm',
    fetchImpl: async () => {
      throw new TypeError('fetch failed');
    },
  });
  await assert.rejects(down.chatJson({ system: 's', prompt: 'p', schema: Schema }), /Can't reach Ollama/);
});

test('the schema drops the huge integer bounds zod adds', () => {
  const schema = toOllamaSchema(Schema);
  assert.equal(schema.$schema, undefined);
  assert.deepEqual(schema.properties.n, { type: 'integer' });
});

test('insights work through Ollama with the shared prompt', async () => {
  const insight = { kind: 'wellbeing', title: 't', body: 'b', factIds: ['F1'], metricValue: null, metricLabel: null };
  const { fetchImpl, calls } = fakeFetch({ insights: [insight] });
  const generate = createOllamaGenerator({ client: createOllamaClient({ host: 'h', model: 'm', fetchImpl }) });
  assert.deepEqual(await generate({ facts: [] }), [insight]);
  assert.equal(calls[0].body.messages[0].role, 'system');
});
