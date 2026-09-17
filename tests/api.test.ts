import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../server/app.js';
import { JsonStorage } from '../server/storage.js';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Server } from 'node:http';
import { randomBytes } from 'node:crypto';
import { samples } from '../samples/index.js';
import type { Revision, PlanRecord, Run, SessionData } from '../shared/schema.js';
import { config } from '../server/config.js';
let instance: Awaited<ReturnType<typeof createApp>>;
let server: Server;
let root: string;
let base: string;
class Client {
  cookie = '';
  async request<T>(
    url: string,
    body?: unknown,
    method = body ? 'POST' : 'GET',
    extra: Record<string, string> = {},
  ) {
    const response = await fetch(base + url, {
      method,
      headers: {
        'Content-Type': 'application/json',
        'X-CodeCheck': '1',
        Cookie: this.cookie,
        ...extra,
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const cookie = response.headers.get('set-cookie');
    if (cookie) this.cookie = cookie.split(';')[0];
    const text = await response.text();
    let data: T;
    try {
      data = JSON.parse(text) as T;
    } catch {
      data = text as T;
    }
    return { response, data };
  }
  async revision(variant: 'bug' | 'fixed' = 'bug') {
    const r = await this.request<Revision>('/revisions', {
      files: samples[0][variant],
      requirements: samples[0].requirements,
      label: variant,
    });
    expect(r.response.ok, JSON.stringify(r.data)).toBe(true);
    return r.data;
  }
  async plan(revisionId: string) {
    const a = await this.request<PlanRecord>('/analyze', { revisionId, provider: 'demo' });
    expect(a.response.ok, JSON.stringify(a.data)).toBe(true);
    const p = a.data;
    const approved = await this.request<PlanRecord>(`/plans/${p.id}/approve`, {
      planHash: p.planHash,
    });
    expect(approved.response.ok, JSON.stringify(approved.data)).toBe(true);
    return approved.data;
  }
  async run(revisionId: string, plan: PlanRecord) {
    return (
      await this.request<Run>('/runs', { revisionId, planId: plan.id, planHash: plan.planHash })
    ).data;
  }
  async finish(run: Run) {
    const deadline = Date.now() + 30000;
    while (Date.now() < deadline) {
      const r = (await this.request<Run>('/runs/' + run.id)).data;
      if (r.state === 'completed' || r.state === 'cancelled') return r;
      await new Promise((resolve) => setTimeout(resolve, 350));
    }
    throw new Error('Run timed out in test');
  }
}
beforeAll(async () => {
  root = await mkdtemp(path.resolve('work/api-test-'));
  instance = await createApp({
    store: new JsonStorage(root),
    publicMode: true,
    capabilities: { browser: true, docker: false, custom: false, customReason: 'Docker 없음' },
  });
  server = instance.app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.on('listening', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('server');
  base = `http://127.0.0.1:${address.port}/api`;
});
afterAll(async () => {
  await instance.close();
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await rm(root, { recursive: true, force: true });
});
describe('API acceptance and isolation', () => {
  it('executes demo without key, persists real evidence, compares fixed revision with same planHash, exports current data', async () => {
    const client = new Client();
    const before = await client.revision();
    const p = await client.plan(before.id);
    const first = await client.finish(await client.run(before.id, p));
    expect(first.results.map((r) => r.status)).toEqual(['passed', 'failed', 'passed']);
    expect(first.environment).toContain('Chromium');
    const after = await client.revision('fixed');
    const second = await client.finish(await client.run(after.id, p));
    expect(second.results.map((r) => r.status)).toEqual(['passed', 'passed', 'passed']);
    expect(second.planHash).toBe(first.planHash);
    expect(second.codeHash).not.toBe(first.codeHash);
    const comparison = await client.request<{ change: string }[]>(
      `/compare?before=${first.id}&after=${second.id}`,
    );
    expect(comparison.data.map((c) => c.change)).toContain('해결된 실패');
    const exported = await client.request<{ run: Run; revision: Revision }>(
      `/runs/${first.id}/report`,
    );
    expect(exported.data.run).toEqual(first);
    expect(exported.data.revision).not.toHaveProperty('files');
    const md = await client.request<string>(`/runs/${first.id}/report?format=md`);
    expect(md.data).toContain(first.planHash);
    expect(md.data).toContain('TEST-002');
    expect(md.data).toContain('테스트 메모');
    const evidence = await fetch(`${base}/runs/${first.id}/evidence/${first.results[1].after}`, {
      headers: { Cookie: client.cookie },
    });
    expect(evidence.status).toBe(200);
    expect(evidence.headers.get('content-type')).toContain('image/png');
    const stranger = new Client();
    expect((await stranger.request(`/runs/${first.id}`)).response.status).toBe(404);
    expect((await stranger.request(`/runs/${first.id}/report`)).response.status).toBe(404);
    expect(
      (await stranger.request(`/runs/${first.id}/evidence/${first.results[1].after}`)).response
        .status,
    ).toBe(404);
    await client.request('/data', {}, 'DELETE');
    expect((await client.request<SessionData>('/state')).data.runs).toEqual([]);
    expect((await client.request(`/runs/${first.id}`)).response.status).toBe(404);
  });
  it('blocks edited code and forged demoId on the server in public mode', async () => {
    const client = new Client();
    const original = await client.revision();
    const p = await client.plan(original.id);
    const files = structuredClone(samples[0].bug);
    files[2].content += '\n// edited';
    expect(
      (
        await client.request('/revisions', {
          files,
          requirements: samples[0].requirements,
          label: 'forged',
          demoId: 'memo',
        })
      ).response.status,
    ).toBe(400);
    expect(
      (
        await client.request('/revisions', {
          files: samples[0].bug,
          requirements: samples[0].requirements,
          label: 'forged',
          demoId: 'other',
        })
      ).response.status,
    ).toBe(400);
    const edited = (
      await client.request<Revision>('/revisions', {
        files,
        requirements: samples[0].requirements,
        label: 'edited',
      })
    ).data;
    expect(edited.builtin).toBeUndefined();
    expect(
      (await client.request('/runs', { revisionId: edited.id, planId: p.id, planHash: p.planHash }))
        .response.status,
    ).toBe(403);
    const changedReq = (
      await client.request<Revision>('/revisions', {
        files: samples[0].bug,
        requirements: samples[0].requirements + '\n추가 기준',
        label: 'new requirements',
      })
    ).data;
    expect(
      (
        await client.request('/runs', {
          revisionId: changedReq.id,
          planId: p.id,
          planHash: p.planHash,
        })
      ).response.status,
    ).toBe(409);
  });
  it('rejects path traversal, unapproved plans, wrong hashes and cross-site writes', async () => {
    const client = new Client();
    const r = await client.revision();
    const p = (await client.request<PlanRecord>('/analyze', { revisionId: r.id, provider: 'demo' }))
      .data;
    expect(
      (await client.request('/runs', { revisionId: r.id, planId: p.id, planHash: p.planHash }))
        .response.status,
    ).toBe(409);
    expect(
      (await client.request(`/plans/${p.id}/approve`, { planHash: 'a'.repeat(64) })).response
        .status,
    ).toBe(409);
    expect(
      (
        await client.request('/revisions', {
          files: [{ path: '../index.html', content: '' }],
          requirements: 'a',
          label: 'a',
        })
      ).response.status,
    ).toBe(400);
    expect(
      (await client.request('/revisions', {}, 'POST', { Origin: 'https://attacker.example' }))
        .response.status,
    ).toBe(403);
    expect(
      (await client.request('/revisions', {}, 'POST', { 'X-CodeCheck': '' })).response.status,
    ).toBe(403);
    expect(
      (await client.request('/analyze', { revisionId: r.id, provider: 'live', consent: false }))
        .response.status,
    ).toBe(400);
  });
  it('rejects approval and execution of empty plans, including previously approved stored plans', async () => {
    const client = new Client();
    const revision = (
      await client.request<Revision>('/revisions', {
        files: samples[0].bug,
        requirements: '공백만 입력해도 제출됨',
        label: '빈 검사 재현',
      })
    ).data;
    const plan = (
      await client.request<PlanRecord>('/analyze', { revisionId: revision.id, provider: 'demo' })
    ).data;
    expect(plan.plan.tests).toHaveLength(0);
    const approval = await client.request<{ error: string }>(`/plans/${plan.id}/approve`, {
      planHash: plan.planHash,
    });
    expect(approval.response.status).toBe(409);
    expect(approval.data.error).toContain('실행할 검사 항목이 없습니다');
    // Historical records from before this fix may already have approved=true.
    const token = client.cookie.slice('cc_session='.length);
    const data = await instance.store.get(token);
    data.plans.find((p) => p.id === plan.id)!.approved = true;
    await instance.store.save(token, data);
    const execution = await client.request<{ error: string }>('/runs', {
      revisionId: revision.id,
      planId: plan.id,
      planHash: plan.planHash,
    });
    expect(execution.response.status).toBe(409);
    expect(execution.data.error).toContain('실행할 검사 항목이 없습니다');
    expect((await client.request<SessionData>('/state')).data.runs).toHaveLength(0);
    expect(instance.queue.size).toBe(0);
  });
  it('serializes jobs, cancels both queued/running work and cleans temporary inputs', async () => {
    const client = new Client();
    const r = await client.revision();
    const p = await client.plan(r.id);
    const first = await client.run(r.id, p);
    const second = await client.run(r.id, p);
    expect(second.state).toBe('queued');
    const cancelledQueue = await client.request<Run>(`/runs/${second.id}/cancel`, {});
    expect(cancelledQueue.data.state).toBe('cancelled');
    expect(cancelledQueue.data.results.every((t) => t.status === 'not_run')).toBe(true);
    const cancelled = await client.request<Run>(`/runs/${first.id}/cancel`, {});
    expect(cancelled.data.state).toBe('cancelled');
    const token = client.cookie.slice('cc_session='.length);
    const dir = path.join(instance.store.dir(token), first.id);
    expect(await readdir(dir)).not.toContain('input');
    expect(instance.queue.size).toBe(0);
  });
  it('new expectation becomes a new unapproved plan and same-basis comparison is refused', async () => {
    const client = new Client();
    const r = await client.revision();
    const p = await client.plan(r.id);
    const modified = structuredClone(p.plan);
    modified.tests[0].expected = '새 기대 기준';
    const newPlan = (
      await client.request<PlanRecord>('/plans', { revisionId: r.id, plan: modified })
    ).data;
    expect(newPlan.approved).toBe(false);
    expect(newPlan.planHash).not.toBe(p.planHash);
    // Inject only historical records to exercise comparison API validation, not demo verdict generation.
    const token = client.cookie.slice('cc_session='.length);
    const data = await instance.store.get(token);
    const fake = {
      id: randomBytes(16).toString('hex'),
      planHash: p.planHash,
      requirementsVersion: r.requirementsVersion,
      state: 'completed',
      results: [],
    } as unknown as Run;
    data.runs.push(fake, { ...fake, id: 'other', planHash: newPlan.planHash });
    await instance.store.save(token, data);
    expect((await client.request(`/compare?before=${fake.id}&after=other`)).response.status).toBe(
      400,
    );
  });
  it('24-hour retention removes expired on-disk data', async () => {
    const storage = new JsonStorage(path.join(root, 'retention'));
    const token = randomBytes(32).toString('hex');
    await storage.save(token, {
      createdAt: new Date(Date.now() - 25 * 3600000).toISOString(),
      revisions: [],
      plans: [],
      runs: [],
      aiCalls: 0,
    });
    await writeFile(path.join(storage.dir(token), 'evidence.png'), 'expired');
    await storage.cleanup();
    expect(await readdir(storage.root)).toEqual([]);
  });
  it('configuration keeps custom execution disabled by default', () => {
    expect(config.customEnabled).toBe(false);
  });
});
