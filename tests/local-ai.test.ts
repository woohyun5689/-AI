import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  LocalAiProvider,
  compileLocalPlan,
  localAiOrigin,
  localAiStatus,
} from '../server/local-ai.js';
import { config } from '../server/config.js';
import type { Revision, Run } from '../shared/schema.js';
const requirements = '버튼을 누르면 숫자가 1이 된다.';
const revision = {
  requirements,
  files: [
    { path: 'index.html', content: '<button id="add">증가</button><output id="count">0</output>' },
  ],
} as Revision;
const valid = {
  requirements: [
    {
      index: 1,
      status: 'testable',
      reason: '',
      questions: [],
      tests: [
        {
          title: '증가',
          expected: '1',
          steps: [
            { op: 'openApp', selector: '', value: '' },
            { op: 'click', selector: '#add', value: '' },
            { op: 'assertText', selector: '#count', value: '1' },
          ],
        },
      ],
    },
  ],
};
const reply = (data: unknown = valid) =>
  new Response(
    JSON.stringify({ done: true, done_reason: 'stop', message: { content: JSON.stringify(data) } }),
  );
afterEach(() => vi.unstubAllGlobals());
describe('local service AI', () => {
  it('keeps observations tied to runner evidence and rejects invented result references', async () => {
    const run = {
      results: [
        {
          testId: 'TEST-001',
          title: '증가',
          status: 'failed',
          message: '기대값 불일치',
          steps: [{ status: 'failed', expected: '1', actual: '2' }],
        },
      ],
    } as Run;
    vi.stubGlobal('fetch', async () =>
      reply({
        causes: [
          {
            testId: 'TEST-001',
            hypothesis: '증가량이 잘못된 것으로 추정됩니다.',
            suggestion: '증가량을 확인하세요.',
          },
        ],
      }),
    );
    const explanation = await new LocalAiProvider().explain(revision, run);
    expect(explanation.observations).toEqual([
      { testId: 'TEST-001', text: '증가: 기대값 불일치 기대값 "1" / 실제값 "2"' },
    ]);
    expect(explanation.causes[0]).toMatchObject({ file: null, line: null });
    expect(run.results[0].status).toBe('failed');
    vi.stubGlobal('fetch', async () =>
      reply({ causes: [{ testId: 'TEST-999', hypothesis: '원인', suggestion: '제안' }] }),
    );
    await expect(new LocalAiProvider().explain(revision, run)).rejects.toMatchObject({
      code: 'AI_REFERENCE',
    });
  });
  it('converts constrained output into an unapproved canonical plan preserving the requirement verbatim', async () => {
    const fetch = vi.fn(async () => reply());
    vi.stubGlobal('fetch', fetch);
    const plan = await new LocalAiProvider().analyze(revision);
    expect(plan.requirements[0].source).toBe(requirements);
    expect(plan.tests[0].steps.at(-1)).toMatchObject({ op: 'assertText', value: '1' });
    const request = JSON.parse(
      (fetch.mock.calls as unknown as [string, RequestInit][])[0][1].body as string,
    );
    expect(request.stream).toBe(false);
    expect(request.format.type).toBe('object');
    expect(request.messages[0].content).toContain('UNTRUSTED DATA');
    expect(request).not.toHaveProperty('tools');
    expect((fetch.mock.calls as unknown as [string][])[0][0]).toBe(
      config.LOCAL_AI_URL + '/api/chat',
    );
  });
  it('rejects remote or credential-bearing endpoints', () => {
    for (const url of [
      'http://example.com',
      'https://127.0.0.1',
      'http://user:pass@localhost',
      'http://localhost/api',
      'http://localhost?x=1',
    ])
      expect(() => localAiOrigin(url)).toThrow();
    expect(localAiOrigin('http://127.0.0.1:11434/')).toBe('http://127.0.0.1:11434');
  });
  it('rejects omissions, invalid references, missing assertions and executable operations', () => {
    expect(() => compileLocalPlan(valid, requirements + '\n두 번째 요구사항')).toThrow();
    const unsafe = structuredClone(valid);
    unsafe.requirements[0].tests[0].steps[2].op = 'eval';
    expect(() => compileLocalPlan(unsafe, requirements)).toThrow();
    const noAssertions = structuredClone(valid);
    noAssertions.requirements[0].tests[0].steps.pop();
    expect(() => compileLocalPlan(noAssertions, requirements)).toThrow();
    const missing = structuredClone(valid);
    missing.requirements[0].tests = [];
    expect(() => compileLocalPlan(missing, requirements)).toThrow();
    const unknown = structuredClone(valid);
    unknown.requirements[0].index = 2;
    expect(() => compileLocalPlan(unknown, requirements)).toThrow();
  });
  it('preserves explicit clarification instead of inventing tests', () => {
    const plan = compileLocalPlan(
      {
        requirements: [
          {
            index: 1,
            status: 'needs_clarification',
            reason: '기대 동작 불명확',
            questions: ['어떤 값이 나와야 하나요?'],
            tests: [],
          },
        ],
      },
      requirements,
    );
    expect(plan.tests).toEqual([]);
    expect(plan.requirements[0].status).toBe('needs_clarification');
  });
  it('blocks overlapping requests and releases the slot after completion', async () => {
    let resolve!: (response: Response) => void;
    vi.stubGlobal(
      'fetch',
      vi.fn(
        () =>
          new Promise<Response>((r) => {
            resolve = r;
          }),
      ),
    );
    const pending = new LocalAiProvider().analyze(revision);
    await expect(new LocalAiProvider().analyze(revision)).rejects.toMatchObject({
      code: 'AI_BUSY',
    });
    resolve(reply());
    await pending;
    vi.stubGlobal('fetch', async () => reply());
    await expect(new LocalAiProvider().analyze(revision)).resolves.toHaveProperty('tests');
  });
  it('handles offline, absent model, timeout and truncated replies without fallback to demo', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('offline');
    });
    expect((await localAiStatus()).aiAvailable).toBe(false);
    await expect(new LocalAiProvider().analyze(revision)).rejects.toMatchObject({
      code: 'AI_NETWORK',
    });
    vi.stubGlobal('fetch', async () => new Response('{}', { status: 404 }));
    await expect(new LocalAiProvider().analyze(revision)).rejects.toMatchObject({
      code: 'AI_MODEL_MISSING',
    });
    vi.stubGlobal('fetch', async () => {
      throw new DOMException('timeout', 'TimeoutError');
    });
    await expect(new LocalAiProvider().analyze(revision)).rejects.toMatchObject({
      code: 'AI_TIMEOUT',
    });
    vi.stubGlobal(
      'fetch',
      async () => new Response(JSON.stringify({ done: true, done_reason: 'length' })),
    );
    await expect(new LocalAiProvider().analyze(revision)).rejects.toMatchObject({
      code: 'AI_TRUNCATED',
    });
    vi.stubGlobal('fetch', async () => new Response('bad json'));
    await expect(new LocalAiProvider().analyze(revision)).rejects.toMatchObject({
      code: 'AI_INVALID_JSON',
    });
  });
  it('rejects oversize input before contacting the model', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    await expect(
      new LocalAiProvider().analyze({
        ...revision,
        files: [{ path: 'index.html', content: 'x'.repeat(config.LOCAL_AI_MAX_INPUT_BYTES) }],
      }),
    ).rejects.toMatchObject({ code: 'AI_INPUT_LIMIT' });
    expect(fetch).not.toHaveBeenCalled();
  });
});
