import { describe, it, expect } from 'vitest';
import { execute, type EngineEvent } from '../runner/engine.js';
import { samples } from '../samples/index.js';
import { validatePlan, hash } from '../server/validation.js';
import type { Plan, TestResult } from '../shared/schema.js';
async function inspect(id: string, variant: 'bug' | 'fixed', plan?: Plan) {
  const s = samples.find((s) => s.id === id)!;
  const events: EngineEvent[] = [];
  await execute({ files: s[variant], plan: plan ?? s.plan }, (e) => events.push(e), undefined, {
    // Allow normal Chromium startup/actions on a Windows host also serving a local model.
    // The dedicated timeout test below still uses a deliberately short 250 ms deadline.
    stepMs: 1500,
  });
  return {
    events,
    results: events
      .filter((e): e is Extract<EngineEvent, { type: 'result' }> => e.type === 'result')
      .map((e) => e.result),
  };
}
describe('real Chromium execution', () => {
  it('memo bug: save passes, refresh fails, empty/whitespace passes with real evidence', async () => {
    const { results, events } = await inspect('memo', 'bug');
    expect(results.map((r) => r.status)).toEqual(['passed', 'failed', 'passed']);
    expect(results[1].steps.at(-1)).toMatchObject({
      expected: '테스트 메모',
      actual: '',
      status: 'failed',
    });
    expect(events.filter((e) => e.type === 'screenshot')).toHaveLength(7);
    expect(results[1].checkpoints?.[0].label).toBe('새로고침 직전');
    expect(results.every((r) => r.durationMs > 0)).toBe(true);
  });
  it('fixed memo passes identical plan and separates storage between tests', async () => {
    const p = samples[0].plan;
    const before = hash(p);
    const { results } = await inspect('memo', 'fixed');
    expect(hash(p)).toBe(before);
    expect(results.map((r) => r.status)).toEqual(['passed', 'passed', 'passed']);
    expect(results[2].steps.filter((s) => s.op === 'assertCount').map((s) => s.actual)).toEqual([
      0, 0,
    ]);
    expect(results[1].steps.at(-1)?.actual).toBe('테스트 메모');
  });
  it.each(['cart', 'form'])('%s verdicts come from behavior for both versions', async (id) => {
    expect((await inspect(id, 'bug')).results[0].status).toBe('failed');
    expect((await inspect(id, 'fixed')).results[0].status).toBe('passed');
  });
  it('unknown action and text targets are inconclusive; explicit existence mismatch fails', async () => {
    const p = structuredClone(samples[0].plan);
    p.tests = [p.tests[0]];
    p.tests[0].steps = [
      { op: 'openApp' },
      {
        op: 'assertText',
        target: { by: 'css', value: '#does-not-exist' },
        value: 'hello',
        match: 'exact',
      },
    ];
    expect((await inspect('memo', 'fixed', p)).results[0].status).toBe('inconclusive');
    p.tests[0].steps[1] = { op: 'assertVisible', target: { by: 'css', value: '#does-not-exist' } };
    expect((await inspect('memo', 'fixed', p)).results[0].status).toBe('failed');
  });
  it('zero assertions cannot be approved or reported as passed', async () => {
    const p = structuredClone(samples[0].plan);
    p.tests = [p.tests[0]];
    p.tests[0].steps = [{ op: 'openApp' }, { op: 'reload' }];
    expect(() => validatePlan(p, samples[0].requirements)).toThrow(/assertion/);
    expect((await inspect('memo', 'fixed', p)).results[0].status).toBe('inconclusive');
  });
  it('test timeout closes contexts; a following run still succeeds', async () => {
    const p = structuredClone(samples[0].plan);
    p.tests = [p.tests[0]];
    p.tests[0].steps[1] = { op: 'fill', target: { by: 'css', value: '#absent' }, value: 'x' };
    const results: TestResult[] = [];
    await execute(
      { files: samples[0].bug, plan: p },
      (e) => {
        if (e.type === 'result') results.push(e.result);
      },
      undefined,
      { testMs: 250, stepMs: 1000 },
    );
    expect(results[0].status).toBe('inconclusive');
    expect((await inspect('cart', 'fixed')).results[0].status).toBe('passed');
  });
  it('AbortSignal cleans up a running browser and never reports a partial pass', async () => {
    const p = structuredClone(samples[0].plan);
    p.tests = [p.tests[0]];
    p.tests[0].steps[1] = { op: 'fill', target: { by: 'css', value: '#absent' }, value: 'x' };
    const controller = new AbortController();
    const results: TestResult[] = [];
    let timer: ReturnType<typeof setTimeout> | undefined;
    await execute(
      { files: samples[0].bug, plan: p },
      (e) => {
        if (e.type === 'event' && e.message.includes('fill'))
          timer = setTimeout(() => controller.abort(), 70);
        if (e.type === 'result') results.push(e.result);
      },
      controller.signal,
    );
    clearTimeout(timer);
    expect(results.every((r) => r.status !== 'passed')).toBe(true);
  });
});
