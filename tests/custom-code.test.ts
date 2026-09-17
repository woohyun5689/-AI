import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import type { Server } from 'node:http';
import { createApp } from '../server/app.js';
import { config } from '../server/config.js';
import { executionAvailability } from '../server/adapters.js';
import { JsonStorage } from '../server/storage.js';
import type { Plan, PlanRecord, Revision, Run } from '../shared/schema.js';

const requirements = '증가 버튼을 누르면 숫자가 1 증가해야 한다.';
const files = (increment = 1) => [
  {
    path: 'index.html',
    content: `<!doctype html><html><body><button id="increment">증가</button><output id="count">0</output><script>document.querySelector('#increment').onclick=()=>document.querySelector('#count').textContent=Number(document.querySelector('#count').textContent)+${increment};</script></body></html>`,
  },
];
const plan: Plan = {
  requirements: [
    {
      id: 'REQ-001',
      source: requirements,
      behavior: requirements,
      status: 'testable',
      reason: '',
      questions: [],
    },
  ],
  tests: [
    {
      testId: 'TEST-001',
      requirementId: 'REQ-001',
      title: '업로드한 카운터 증가',
      preconditions: ['fresh_context'],
      inputs: [],
      expected: '숫자 1 표시',
      steps: [
        { op: 'openApp' },
        { op: 'click', target: { by: 'css', value: '#increment' } },
        { op: 'assertText', target: { by: 'css', value: '#count' }, value: '1', match: 'exact' },
      ],
    },
  ],
};
let instance: Awaited<ReturnType<typeof createApp>>;
let server: Server;
let root: string;
let base: string;
let cookie = '';
const saved = { enabled: config.customEnabled, mode: config.CUSTOM_EXECUTION_MODE };
async function request<T>(url: string, body?: unknown, session = cookie) {
  const response = await fetch(base + url, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', 'X-CodeCheck': '1', Cookie: session },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (session === cookie) cookie = response.headers.get('set-cookie')?.split(';')[0] ?? cookie;
  return { status: response.status, data: (await response.json()) as T };
}
async function finish(run: Run) {
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    const current = (await request<Run>('/runs/' + run.id)).data;
    if (['completed', 'cancelled'].includes(current.state)) return current;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error('Custom browser worker timed out');
}
beforeAll(async () => {
  config.customEnabled = true;
  config.CUSTOM_EXECUTION_MODE = 'browser';
  root = await mkdtemp(path.resolve('work/custom-code-'));
  const capabilities = await executionAvailability();
  expect(capabilities.custom, capabilities.customReason).toBe(true);
  expect(capabilities.docker).toBe(false);
  instance = await createApp({
    store: new JsonStorage(path.join(root, '.private-data')),
    publicMode: true,
    capabilities,
  });
  server = instance.app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('No address');
  base = `http://127.0.0.1:${address.port}/api`;
});
afterAll(async () => {
  await instance?.close();
  server?.closeAllConnections();
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  config.customEnabled = saved.enabled;
  config.CUSTOM_EXECUTION_MODE = saved.mode;
  if (root) await rm(root, { recursive: true, force: true });
});
describe('public custom web code without Docker', () => {
  it('uploads non-builtin code, approves its own plan and executes the actual browser; an edit fails the same plan', async () => {
    expect((await request<{ custom: boolean }>('/health')).data.custom).toBe(true);
    const revision = (
      await request<Revision>('/revisions', {
        files: files(),
        requirements,
        label: '사용자 카운터',
      })
    ).data;
    expect(revision.builtin).toBeUndefined();
    const p = (await request<PlanRecord>('/plans', { revisionId: revision.id, plan })).data;
    const body = { revisionId: revision.id, planId: p.id, planHash: p.planHash };
    expect((await request('/runs', body)).status).toBe(409);
    expect((await request(`/plans/${p.id}/approve`, { planHash: p.planHash })).status).toBe(200);
    const queued = await request<Run>('/runs', body);
    expect(queued.status).toBe(202);
    const passed = await finish(queued.data);
    expect(passed.results.map((r) => r.status)).toEqual(['passed']);
    expect(passed.environment).toContain('browser');
    expect(passed.results[0].steps.at(-1)?.actual).toBe('1');
    const evidence = await fetch(`${base}/runs/${passed.id}/evidence/${passed.results[0].after}`, {
      headers: { Cookie: cookie },
    });
    expect(evidence.status).toBe(200);
    expect(evidence.headers.get('content-type')).toContain('image/png');
    expect(
      (await request(`/runs/${passed.id}`, undefined, 'cc_session=' + 'f'.repeat(64))).status,
    ).toBe(404);
    const edited = (
      await request<Revision>('/revisions', { files: files(2), requirements, label: '2 증가 결함' })
    ).data;
    const failed = await finish(
      (await request<Run>('/runs', { ...body, revisionId: edited.id })).data,
    );
    expect(failed.results.map((r) => r.status)).toEqual(['failed']);
    expect(failed.results[0].steps.at(-1)?.actual).toBe('2');
    expect(failed.planHash).toBe(passed.planHash);
  });
  it('operator can still disable uploads execution while built-ins remain available', async () => {
    config.customEnabled = false;
    try {
      expect((await request<{ custom: boolean }>('/health')).data.custom).toBe(false);
      const revision = (
        await request<Revision>('/revisions', { files: files(), requirements, label: '차단 확인' })
      ).data;
      const p = (await request<PlanRecord>('/plans', { revisionId: revision.id, plan })).data;
      await request(`/plans/${p.id}/approve`, { planHash: p.planHash });
      expect(
        (await request('/runs', { revisionId: revision.id, planId: p.id, planHash: p.planHash }))
          .status,
      ).toBe(403);
    } finally {
      config.customEnabled = true;
    }
  });
  it('rejects server executable uploads', async () => {
    expect(
      (
        await request('/revisions', {
          files: [{ path: 'app.py', content: 'print(1)' }],
          requirements,
          label: 'Python',
        })
      ).status,
    ).toBe(400);
  });
  it('cancels a user script stuck in an infinite loop and releases the execution slot', async () => {
    const stuckFiles = files();
    stuckFiles[0].content =
      '<!doctype html><button id="increment">증가</button><output id="count">0</output><script>document.querySelector("#increment").onclick=()=>{while(true){}};</script>';
    const revision = (
      await request<Revision>('/revisions', {
        files: stuckFiles,
        requirements,
        label: '무한 반복 취소',
      })
    ).data;
    const p = (await request<PlanRecord>('/plans', { revisionId: revision.id, plan })).data;
    await request(`/plans/${p.id}/approve`, { planHash: p.planHash });
    const queued = (
      await request<Run>('/runs', { revisionId: revision.id, planId: p.id, planHash: p.planHash })
    ).data;
    const deadline = Date.now() + 15000;
    let executing = false;
    while (Date.now() < deadline) {
      const status = await request<Run>('/runs/' + queued.id);
      expect(status.status).toBe(200);
      const run = status.data;
      if (run.events.some((e) => e.message.includes('click 시작'))) {
        executing = true;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    expect(executing).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 200));
    const cancelled = await request<Run>(`/runs/${queued.id}/cancel`, {});
    expect(cancelled.data.state).toBe('cancelled');
    expect(cancelled.data.results.every((r) => r.status !== 'passed')).toBe(true);
    expect(instance.queue.size).toBe(0);
    expect((await request('/health')).status).toBe(200);
  });
});
