import path from 'node:path';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import type { PlanRecord, Revision, Run, SessionData } from '../shared/schema.js';
import { limits } from '../shared/schema.js';
import type { EngineEvent } from '../runner/engine.js';
import { launchWorker } from './adapters.js';
import { JsonStorage } from './storage.js';
type Task = {
  token: string;
  data: SessionData;
  run: Run;
  revision: Revision;
  plan: PlanRecord;
  kind: 'builtin' | 'browser' | 'docker';
};
export class JobQueue {
  private queue: Task[] = [];
  private active?: { task: Task; kill: () => Promise<void>; done: Promise<void> };
  private pumping = false;
  private current?: { task: Task; done: Promise<void> };
  constructor(
    private store: JsonStorage,
    private runMs: number = limits.runMs,
  ) {}
  enqueue(task: Task) {
    this.queue.push(task);
    void this.pump();
  }
  get size() {
    return this.queue.length + (this.pumping ? 1 : 0);
  }
  private event(task: Task, message: string, type = 'event', testId?: string) {
    task.run.events.push({
      time: new Date().toISOString(),
      type,
      message,
      ...(testId ? { testId } : {}),
    });
  }
  private fillMissing(task: Task, message: string) {
    for (const t of task.plan.plan.tests)
      if (!task.run.results.some((r) => r.testId === t.testId))
        task.run.results.push({
          testId: t.testId,
          requirementId: t.requirementId,
          title: t.title,
          status: 'not_run',
          message,
          durationMs: 0,
          assertions: 0,
          steps: [],
          console: [],
        });
    for (const r of task.plan.plan.requirements)
      if (!task.plan.plan.tests.some((t) => t.requirementId === r.id))
        task.run.results.push({
          testId: 'NONE-' + r.id,
          requirementId: r.id,
          title: r.behavior,
          status: 'not_run',
          message: r.reason || '연결된 검사가 없습니다.',
          durationMs: 0,
          assertions: 0,
          steps: [],
          console: [],
        });
  }
  private async pump() {
    if (this.pumping) return;
    this.pumping = true;
    try {
      while (this.queue.length) {
        const task = this.queue.shift()!;
        if (task.run.state === 'cancelled') continue;
        let finish!: () => void;
        this.current = {
          task,
          done: new Promise<void>((resolve) => {
            finish = resolve;
          }),
        };
        try {
          await this.perform(task);
        } catch {
          this.event(task, '실행 환경 또는 저장 오류로 검사를 완료하지 못했습니다.');
          this.fillMissing(task, '실행 환경 오류');
          task.run.state = 'completed';
          task.run.finishedAt = new Date().toISOString();
          await this.store.save(task.token, task.data).catch(() => {});
        } finally {
          this.current = undefined;
          finish();
        }
      }
    } finally {
      this.pumping = false;
    }
  }
  private async perform(task: Task) {
    const dir = path.join(this.store.dir(task.token), task.run.id);
    const inputDir = path.join(dir, 'input');
    await mkdir(inputDir, { recursive: true });
    await writeFile(
      path.join(inputDir, 'job.json'),
      JSON.stringify({
        files: task.revision.files,
        requirements: task.revision.requirements,
        plan: task.plan.plan,
      }),
      { mode: 0o644 },
    );
    if (task.run.state === 'cancelled') {
      this.fillMissing(task, '실행 준비 중 취소');
      task.run.finishedAt = new Date().toISOString();
      await this.store.save(task.token, task.data);
      await rm(inputDir, { recursive: true, force: true });
      return;
    }
    task.run.state = 'running';
    this.event(task, '실행 프로세스 시작 · 동시 실행 1개');
    await this.store.save(task.token, task.data);
    if ((task.run as Run).state === 'cancelled') {
      this.fillMissing(task, '실행 준비 중 취소');
      task.run.finishedAt = new Date().toISOString();
      await this.store.save(task.token, task.data);
      await rm(inputDir, { recursive: true, force: true });
      return;
    }
    const { child, kill } = launchWorker(task.kind, inputDir, task.run.id);
    let finish!: () => void;
    const done = new Promise<void>((resolve) => {
      finish = resolve;
    });
    this.active = { task, kill, done };
    let timedOut = false;
    let buffer = '';
    let bytes = 0;
    let operations = Promise.resolve();
    const timer = setTimeout(() => {
      timedOut = true;
      this.event(task, '작업 전체 시간 제한에 도달하여 프로세스를 종료합니다.');
      void kill();
    }, this.runMs);
    const handle = async (event: EngineEvent) => {
      if (
        event.type === 'screenshot' &&
        /^TEST-\d{3}-(before|after|step-\d{1,2})\.png$/.test(event.name) &&
        event.data.length <= 3 * 1024 * 1024
      ) {
        const image = Buffer.from(event.data, 'base64');
        if (image.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])))
          await writeFile(path.join(dir, event.name), image);
      }
      if (
        event.type === 'result' &&
        task.plan.plan.tests.some((t) => t.testId === event.result.testId) &&
        !task.run.results.some((r) => r.testId === event.result.testId)
      ) {
        task.run.results.push(event.result);
        this.event(
          task,
          `${event.result.title}: ${event.result.status}`,
          'result',
          event.result.testId,
        );
      }
      if (event.type === 'event')
        this.event(task, event.message.slice(0, 2000), 'step', event.testId);
      if (event.type === 'environment') task.run.environment = event.value + ` · ${task.kind}`;
      if (event.type !== 'screenshot') await this.store.save(task.token, task.data);
    };
    child.stdout.on('data', (chunk: Buffer) => {
      bytes += chunk.length;
      if (bytes > 48 * 1024 * 1024) {
        void kill();
        return;
      }
      buffer += chunk.toString('utf8');
      let index: number;
      while ((index = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, index);
        buffer = buffer.slice(index + 1);
        try {
          const event = JSON.parse(line) as EngineEvent;
          operations = operations.then(() => handle(event));
        } catch {
          /* Non-protocol output is never rendered. */
        }
      }
    });
    child.stderr.on('data', () => {
      /* No secrets or untrusted raw process logs are persisted. */
    });
    try {
      const exit = await new Promise<number | null>((resolve) => {
        child.once('error', () => resolve(-1));
        child.once('close', (code) => resolve(code));
      });
      await operations;
      const cancelled = (task.run as Run).state === 'cancelled';
      const message = cancelled
        ? '사용자 취소로 실행하지 못했습니다.'
        : timedOut
          ? '작업 시간 제한으로 실행하지 못했습니다.'
          : exit !== 0
            ? 'Chromium 미설치 또는 실행 환경 오류로 실행하지 못했습니다.'
            : '검사하지 않음';
      this.fillMissing(task, message);
      if (!cancelled) task.run.state = 'completed';
      task.run.finishedAt = new Date().toISOString();
      this.event(
        task,
        message === '검사하지 않음' ? '모든 예약 검사 처리가 완료되었습니다.' : message,
        'finished',
      );
      await this.store.save(task.token, task.data);
    } finally {
      clearTimeout(timer);
      await kill();
      await rm(inputDir, { recursive: true, force: true });
      this.active = undefined;
      finish();
    }
  }
  async cancel(token: string, id: string) {
    const queued = this.queue.find((t) => t.token === token && t.run.id === id);
    if (queued) {
      queued.run.state = 'cancelled';
      queued.run.finishedAt = new Date().toISOString();
      this.fillMissing(queued, '대기 중 취소');
      this.event(queued, '대기 중 취소', 'cancelled');
      this.queue = this.queue.filter((t) => t !== queued);
      await this.store.save(token, queued.data);
      return;
    }
    const current = this.current;
    if (current?.task.token === token && current.task.run.id === id) {
      current.task.run.state = 'cancelled';
      this.event(current.task, '사용자가 취소했습니다.', 'cancelled');
      await this.active?.kill();
      await current.done;
    }
  }
  async cancelSession(token: string) {
    for (const task of [...this.queue])
      if (task.token === token) await this.cancel(token, task.run.id);
    if (this.current?.task.token === token) await this.cancel(token, this.current.task.run.id);
  }
  async close() {
    for (const task of [...this.queue]) await this.cancel(task.token, task.run.id);
    if (this.current) await this.cancel(this.current.task.token, this.current.task.run.id);
  }
}
