import { afterEach, describe, expect, it, vi } from 'vitest';
import OpenAI from 'openai';
import { LiveAiProvider, aiError } from '../server/ai.js';
import { samples } from '../samples/index.js';
import type { Revision, Run } from '../shared/schema.js';
const revision = { files: samples[0].bug, requirements: samples[0].requirements } as Revision;
const provider = () =>
  new LiveAiProvider('mock-only-not-a-real-key', 'mock-model-not-sent-to-network');
function reply(payload: unknown, status = 'completed') {
  return {
    id: 'resp_mock',
    object: 'response',
    status,
    output: [
      {
        type: 'message',
        id: 'msg_mock',
        role: 'assistant',
        status: 'completed',
        content: [{ type: 'output_text', annotations: [], text: JSON.stringify(payload) }],
      },
    ],
  };
}
function mockResponse(body: unknown, status = 200) {
  const fn = vi.fn(
    async () =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      }),
  );
  vi.stubGlobal('fetch', fn);
  return fn;
}
afterEach(() => vi.unstubAllGlobals());
describe('official SDK Responses integration with mocked HTTP, no real API calls', () => {
  it('sends structured schema and validates the plan through the SDK', async () => {
    const fetch = mockResponse(reply(samples[0].plan));
    expect(await provider().analyze(revision)).toEqual(samples[0].plan);
    expect(fetch).toHaveBeenCalledTimes(1);
    const init = (fetch.mock.calls as unknown as [string, RequestInit][])[0][1];
    const request = JSON.parse(init.body as string);
    expect(request.store).toBe(false);
    expect(request.model).toBe('mock-model-not-sent-to-network');
    expect(request.text.format.type).toBe('json_schema');
    expect(request.text.format.strict).toBe(true);
    expect(request.instructions).toContain('untrusted DATA');
  });
  it.each([
    [401, 'AI_AUTH'],
    [403, 'AI_AUTH'],
    [404, 'AI_MODEL'],
    [400, 'AI_MODEL'],
    [429, 'AI_RATE_LIMIT'],
    [500, 'AI_NETWORK'],
  ])('separates HTTP %s errors without automatic retries', async (status, code) => {
    const fetch = mockResponse({ error: { message: 'mock failure' } }, Number(status));
    await expect(provider().analyze(revision)).rejects.toMatchObject({ code });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it('distinguishes refusal, truncation, malformed JSON and invalid semantic references', async () => {
    mockResponse({
      status: 'completed',
      output: [{ type: 'message', content: [{ type: 'refusal', refusal: 'mock refusal' }] }],
    });
    await expect(provider().analyze(revision)).rejects.toMatchObject({ code: 'AI_REFUSAL' });
    mockResponse(reply({}, 'incomplete'));
    await expect(provider().analyze(revision)).rejects.toMatchObject({ code: 'AI_TRUNCATED' });
    const invalid = reply({});
    invalid.output[0].content[0].text = '{invalid';
    mockResponse(invalid);
    await expect(provider().analyze(revision)).rejects.toMatchObject({ code: 'AI_INVALID_JSON' });
    const bad = structuredClone(samples[0].plan);
    bad.tests[0].requirementId = 'REQ-999';
    mockResponse(reply(bad));
    await expect(provider().analyze(revision)).rejects.toThrow(/ID/);
  });
  it('drops unverified source line references and rejects unknown test IDs in explanations', async () => {
    const run = { results: [{ testId: 'TEST-002' }] } as Run;
    const cause = {
      testId: 'TEST-002',
      hypothesis: '저장 처리 확인 필요',
      file: 'not-found.js',
      line: 999,
      suggestion: '저장 경로를 확인하세요.',
    };
    mockResponse(reply({ observations: [], causes: [cause] }));
    const explanation = await provider().explain(revision, run);
    expect(explanation.causes[0]).toMatchObject({ file: null, line: null });
    mockResponse(reply({ observations: [{ testId: 'TEST-999', text: 'invalid' }], causes: [] }));
    await expect(provider().explain(revision, run)).rejects.toMatchObject({ code: 'AI_REFERENCE' });
  });
  it('distinguishes SDK timeout and connection failures', () => {
    expect(aiError(new OpenAI.APIConnectionTimeoutError()).code).toBe('AI_TIMEOUT');
    expect(aiError(new OpenAI.APIConnectionError({ message: 'mock connection' })).code).toBe(
      'AI_NETWORK',
    );
  });
});
