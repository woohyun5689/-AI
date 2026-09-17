import { mkdir, readFile, writeFile, rename, rm, readdir } from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import type { SessionData } from '../shared/schema.js';
export const retentionMs = 24 * 60 * 60 * 1000;
export interface Storage {
  get(token: string): Promise<SessionData>;
  save(token: string, data: SessionData): Promise<void>;
  delete(token: string): Promise<void>;
}
export class JsonStorage implements Storage {
  private cache = new Map<string, SessionData>();
  private writes = new Map<string, Promise<void>>();
  private deleted = new Set<string>();
  constructor(readonly root: string) {}
  isDeleted(token: string) {
    return this.deleted.has(token);
  }
  dir(token: string) {
    if (!/^[a-f0-9]{64}$/.test(token)) throw new Error('잘못된 세션');
    return path.join(this.root, createHash('sha256').update(token).digest('hex'));
  }
  async get(token: string) {
    const cached = this.cache.get(token);
    if (cached) return cached;
    let data: SessionData;
    try {
      data = JSON.parse(await readFile(path.join(this.dir(token), 'session.json'), 'utf8'));
    } catch {
      data = {
        createdAt: new Date().toISOString(),
        revisions: [],
        plans: [],
        runs: [],
        aiCalls: 0,
      };
    }
    // Processes from a previous server lifetime are never reported as still running.
    for (const run of data.runs)
      if (['queued', 'running'].includes(run.state)) {
        run.state = 'cancelled';
        run.finishedAt = new Date().toISOString();
        run.events.push({
          time: run.finishedAt,
          type: 'interrupted',
          message: '서버 재시작으로 실행이 중단되었습니다.',
        });
        const plan = data.plans.find((p) => p.id === run.planId);
        for (const t of plan?.plan.tests ?? [])
          if (!run.results.some((r) => r.testId === t.testId))
            run.results.push({
              testId: t.testId,
              requirementId: t.requirementId,
              title: t.title,
              status: 'not_run',
              message: '서버 재시작으로 미실행',
              durationMs: 0,
              assertions: 0,
              steps: [],
              console: [],
            });
      }
    this.cache.set(token, data);
    return data;
  }
  async save(token: string, data: SessionData) {
    if (this.deleted.has(token))
      throw new Error('이미 삭제된 세션입니다. 페이지를 새로고침하세요.');
    this.cache.set(token, data);
    const serialized = JSON.stringify(data);
    const dir = this.dir(token);
    const previous = this.writes.get(token) ?? Promise.resolve();
    const pending = previous
      .catch(() => {})
      .then(async () => {
        await mkdir(dir, { recursive: true, mode: 0o700 });
        const temp = path.join(dir, 'session-' + randomBytes(8).toString('hex') + '.tmp');
        await writeFile(temp, serialized, { mode: 0o600 });
        try {
          // Windows antivirus/indexers can briefly hold the destination open. Keep the old
          // complete snapshot until atomic replacement succeeds; never truncate it in place.
          for (let attempt = 0; ; attempt++) {
            try {
              await rename(temp, path.join(dir, 'session.json'));
              break;
            } catch (error) {
              if (
                attempt >= 6 ||
                !['EPERM', 'EACCES', 'EBUSY'].includes((error as NodeJS.ErrnoException).code ?? '')
              )
                throw error;
              await new Promise((resolve) => setTimeout(resolve, 20 * 2 ** attempt));
            }
          }
        } finally {
          await rm(temp, { force: true }).catch(() => {});
        }
      });
    this.writes.set(token, pending);
    await pending;
    if (this.writes.get(token) === pending) this.writes.delete(token);
  }
  async delete(token: string) {
    this.deleted.add(token);
    await this.writes.get(token)?.catch(() => {});
    this.cache.delete(token);
    await rm(this.dir(token), { recursive: true, force: true });
  }
  async cleanup(now = Date.now()) {
    await mkdir(this.root, { recursive: true, mode: 0o700 });
    for (const entry of await readdir(this.root, { withFileTypes: true })) {
      if (!entry.isDirectory() || !/^[a-f0-9]{64}$/.test(entry.name)) continue;
      const dir = path.join(this.root, entry.name);
      try {
        const data = JSON.parse(
          await readFile(path.join(dir, 'session.json'), 'utf8'),
        ) as SessionData;
        if (
          now - Date.parse(data.createdAt) > retentionMs &&
          !data.runs.some((r) => r.state === 'running' || r.state === 'queued')
        ) {
          await rm(dir, { recursive: true, force: true });
          for (const [token] of this.cache) if (this.dir(token) === dir) this.cache.delete(token);
        }
      } catch {
        /* Unreadable sessions are not served. */
      }
    }
  }
}
