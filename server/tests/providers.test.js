import test from 'node:test';
import assert from 'node:assert/strict';
import { generateWithGemini } from '../src/services/ai/gemini.js';
import { generateWithGroq } from '../src/services/ai/groq.js';
import { generateWithOpenRouter } from '../src/services/ai/openrouter.js';

test('Gemini sends the current prompt and returns the provider response', async () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.GEMINI_API_KEY;
  let requestUrl;
  let requestBody;
  process.env.GEMINI_API_KEY = 'test-gemini-key';
  globalThis.fetch = async (url, options) => {
    requestUrl = String(url);
    requestBody = JSON.parse(options.body);
    return {
      ok: true,
      async json() {
        return { candidates: [{ content: { parts: [{ text: 'Current Gemini response' }] } }] };
      },
    };
  };

  try {
    const response = await generateWithGemini({
      prompt: 'Explain reverse swing in cricket.',
      systemPrompt: 'Answer as a cricket expert.',
    });
    assert.equal(response, 'Current Gemini response');
    assert.match(requestUrl, /generateContent\?key=test-gemini-key/);
    assert.equal(
      requestBody.contents[0].parts[0].text,
      'Explain reverse swing in cricket.'
    );
    assert.equal(
      requestBody.systemInstruction.parts[0].text,
      'Answer as a cricket expert.'
    );
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalKey;
  }
});

test('Gemini reports provider failures instead of returning a fallback response', async () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'test-gemini-key';
  globalThis.fetch = async () => ({ ok: false, status: 429 });

  try {
    await assert.rejects(
      generateWithGemini({ prompt: 'What is LBW?' }),
      /Gemini HTTP 429/
    );
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalKey;
  }
});

test('Gemini aborts a stalled provider request at the configured timeout', async () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'test-gemini-key';
  globalThis.fetch = async (_url, { signal }) =>
    new Promise((_resolve, reject) => {
      signal.addEventListener(
        'abort',
        () => reject(new DOMException('The operation was aborted', 'AbortError')),
        { once: true }
      );
    });

  try {
    await assert.rejects(
      generateWithGemini({ prompt: 'What is LBW?', timeoutMs: 1 }),
      /aborted/i
    );
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalKey;
  }
});

test('Groq and OpenRouter send the current prompt to their configured provider endpoints', async () => {
  const originalFetch = globalThis.fetch;
  const originalGroqKey = process.env.GROQ_API_KEY;
  const originalOpenRouterKey = process.env.OPENROUTER_API_KEY;
  const requests = [];
  process.env.GROQ_API_KEY = 'test-groq-key';
  process.env.OPENROUTER_API_KEY = 'test-openrouter-key';
  globalThis.fetch = async (url, options) => {
    requests.push({ url: String(url), body: JSON.parse(options.body) });
    return {
      ok: true,
      async json() {
        return { choices: [{ message: { content: 'Provider response' } }] };
      },
    };
  };

  try {
    await generateWithGroq({ prompt: 'Why is strike rate important?' });
    await generateWithOpenRouter({ prompt: 'What is the DLS method?' });
    assert.match(requests[0].url, /api\.groq\.com/);
    assert.match(requests[1].url, /openrouter\.ai/);
    assert.equal(requests[0].body.messages.at(-1).content, 'Why is strike rate important?');
    assert.equal(requests[1].body.messages.at(-1).content, 'What is the DLS method?');
  } finally {
    globalThis.fetch = originalFetch;
    if (originalGroqKey === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = originalGroqKey;
    if (originalOpenRouterKey === undefined) delete process.env.OPENROUTER_API_KEY;
    else process.env.OPENROUTER_API_KEY = originalOpenRouterKey;
  }
});
