import { describe, it, expect } from 'vitest';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { JsonStorage } from '../server/storage.js';
import { JobQueue } from '../server/jobs.js';
import { samples } from '../samples/index.js';
import { hash, codeHash } from '../server/validation.js';
import type { PlanRecord, Revision, Run } from '../shared/schema.js';
async function queueFixture(runMs = 120000) {
  const root = await mkdtemp(path.resolve('work/lifecycle-'));
  const store = new JsonStorage(root);
  const queue = new JobQueue(store, runMs);
  const token = randomBytes(32).toString('hex');
  const data = await store.get(token);
  const revision: Revision = {
    id: randomUUID(),
    createdAt: new Date().toISOString(),
    label: '내장 버그',
    files: samples[0].bug,
    requirements: samples[0].requirements,
    requirementsVersion: hash(samples[0].requirements),
    codeHash: codeHash(samples[0].bug),
    builtin: { id: 'memo', variant: 'bug' },
    findings: [],
  };
  const plan: PlanRecord = {
    id: randomUUID(),
    revisionId: revision.id,
    requirementsVersion: revision.requirementsVersion,
    plan: samples[0].plan,
    planHash: hash(samples[0].plan),
    approved: true,
    warnings: [],
    provider: 'demo',
    createdAt: new Date().toISOString(),
  };
  const run: Run = {
    id: randomUUID(),
    revisionId: revision.id,
    planId: plan.id,
    codeHash: revision.codeHash,
    planHash: plan.planHash,
    requirementsVersion: revision.requirementsVersion,
    environment: 'pending',
    state: 'queued',
    createdAt: new Date().toISOString(),
    results: [],
    events: [],
  };
  data.revisions.push(revision);
  data.plans.push(plan);
  data.runs.push(run);
  await store.save(token, data);
  return {
    root,
    store,
    queue,
    token,
    data,
    revision,
    plan,
    run,
    task: { token, data, run, revision, plan, kind: 'builtin' as const },
  };
}
async function waitIdle(queue: JobQueue) {
  const deadline = Date.now() + 15000;
  while (queue.size && Date.now() < deadline)
    await new Promise((resolve) => setTimeout(resolve, 60));
  expect(queue.size).toBe(0);
}
describe('real worker lifecycle', () => {
  it('whole-job timeout terminates process tree and removes input files', async () => {
    const f = await queueFixture(40);
    try {
      f.queue.enqueue(f.task);
      await waitIdle(f.queue);
      expect(f.run.results.every((r) => r.status === 'not_run')).toBe(true);
      expect(f.run.events.some((e) => e.message.includes('시간 제한'))).toBe(true);
      expect(await readdir(path.join(f.store.dir(f.token), f.run.id))).not.toContain('input');
    } finally {
      await f.queue.close();
      await rm(f.root, { recursive: true, force: true });
    }
  });
  it('missing browser yields not_run instead of reusing successful results', async () => {
    const f = await queueFixture();
    const previous = process.env.PLAYWRIGHT_BROWSERS_PATH;
    try {
      process.env.PLAYWRIGHT_BROWSERS_PATH = path.join(f.root, 'no-installed-browser');
      f.queue.enqueue(f.task);
      await waitIdle(f.queue);
      expect(f.run.results.map((r) => r.status)).toEqual(['not_run', 'not_run', 'not_run']);
      expect(
        f.run.events.some(
          (e) => e.message.includes('Chromium') || e.message.includes('브라우저 실행 실패'),
        ),
      ).toBe(true);
    } finally {
      if (previous === undefined) delete process.env.PLAYWRIGHT_BROWSERS_PATH;
      else process.env.PLAYWRIGHT_BROWSERS_PATH = previous;
      await f.queue.close();
      await rm(f.root, { recursive: true, force: true });
    }
  });
  it('immediate cancellation and data deletion cannot resurrect session contents', async () => {
    const f = await queueFixture();
    try {
      f.queue.enqueue(f.task);
      await f.queue.cancelSession(f.token);
      await f.store.delete(f.token);
      expect(f.run.state).toBe('cancelled');
      expect(await readdir(f.root)).toEqual([]);
      await expect(f.store.save(f.token, f.data)).rejects.toThrow(/삭제/);
    } finally {
      await f.queue.close();
      await rm(f.root, { recursive: true, force: true });
    }
  });
});
