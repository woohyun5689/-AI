import express from 'express';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { randomBytes, randomUUID } from 'node:crypto';
import path from 'node:path';
import { z } from 'zod';
import { createTwoFilesPatch } from 'diff';
import {
  RevisionInputSchema,
  EMPTY_PLAN_MESSAGE,
  compareRuns,
  type Revision,
  type PlanRecord,
  type Run,
  type SessionData,
} from '../shared/schema.js';
import { samples } from '../samples/index.js';
import { config } from './config.js';
import { JsonStorage, retentionMs } from './storage.js';
import {
  codeHash,
  hash,
  staticAnalysis,
  targetWarnings,
  validateFiles,
  validatePlan,
} from './validation.js';
import { JobQueue } from './jobs.js';
import { AiError, DemoPlanProvider, LiveAiProvider } from './ai.js';
import { LocalAiProvider, localAiStatus } from './local-ai.js';
import { executionAvailability } from './adapters.js';
import { markdown, report } from './report.js';

class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export type Capabilities = Awaited<ReturnType<typeof executionAvailability>>;
type Locals = { token: string; data: SessionData };
export async function createApp(
  options: {
    store?: JsonStorage;
    capabilities?: Capabilities;
    publicMode?: boolean;
    runMs?: number;
  } = {},
) {
  const app = express();
  const store = options.store ?? new JsonStorage(config.DATA_DIR);
  const queue = new JobQueue(store, options.runMs);
  const capabilities = options.capabilities ?? (await executionAvailability());
  const publicMode = options.publicMode ?? config.APP_MODE === 'public';
  await store.cleanup();
  app.disable('x-powered-by');
  const development = import.meta.url.endsWith('.ts');
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", ...(development ? ["'unsafe-inline'"] : [])],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:'],
          connectSrc: ["'self'", ...(development ? ['ws://127.0.0.1:*', 'ws://localhost:*'] : [])],
          objectSrc: ["'none'"],
          frameSrc: ["'none'"],
          baseUri: ["'none'"],
          upgradeInsecureRequests: null,
        },
      },
      crossOriginEmbedderPolicy: false,
    }),
  );
  const api = express.Router();
  api.use(
    rateLimit({
      windowMs: 60000,
      limit: 180,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      message: { error: '요청이 너무 많습니다. 잠시 후 다시 시도하세요.' },
    }),
  );
  api.use((req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    const host = req.headers.host;
    const allowedHosts = new Set([
      new URL(config.origin).host,
      `127.0.0.1:${config.PORT}`,
      `localhost:${config.PORT}`,
    ]);
    // Ephemeral HTTP test servers opt out of host binding, not Origin checks.
    if (!options.store && (!host || !allowedHosts.has(host))) {
      res.status(403).json({ error: '허용되지 않은 Host입니다.' });
      return;
    }
    const origin = req.headers.origin;
    const localOrigin = origin === `http://localhost:${config.PORT}` && !publicMode;
    if (
      (origin && origin !== config.origin && !localOrigin) ||
      req.headers['sec-fetch-site'] === 'cross-site'
    ) {
      res.status(403).json({ error: '허용되지 않은 Origin입니다.' });
      return;
    }
    if (!['GET', 'HEAD'].includes(req.method) && req.headers['x-codecheck'] !== '1') {
      res.status(403).json({ error: '요청 검증 헤더가 필요합니다.' });
      return;
    }
    next();
  });
  api.use(express.json({ limit: '7mb', strict: true }));
  api.use(async (req, res, next) => {
    let token = (req.headers.cookie ?? '')
      .split(';')
      .map((s) => s.trim())
      .find((s) => s.startsWith('cc_session='))
      ?.slice(11);
    if (!token || !/^[a-f0-9]{64}$/.test(token) || store.isDeleted(token))
      token = randomBytes(32).toString('hex');
    let data = await store.get(token);
    if (Date.now() - Date.parse(data.createdAt) > retentionMs) {
      await queue.cancelSession(token);
      await store.delete(token);
      token = randomBytes(32).toString('hex');
      data = await store.get(token);
    }
    res.cookie('cc_session', token, {
      httpOnly: true,
      sameSite: 'strict',
      secure: config.origin.startsWith('https:'),
      maxAge: retentionMs,
      path: '/api',
    });
    res.locals = { token, data };
    next();
  });
  const state = (res: express.Response): Locals => res.locals as Locals;
  const findRevision = (data: SessionData, id: string) => {
    const r = data.revisions.find((r) => r.id === id);
    if (!r) throw new HttpError(404, '리비전을 찾을 수 없습니다.');
    return r;
  };
  const findPlan = (data: SessionData, id: string) => {
    const p = data.plans.find((p) => p.id === id);
    if (!p) throw new HttpError(404, '계획을 찾을 수 없습니다.');
    return p;
  };
  const findRun = (data: SessionData, id: string) => {
    const r = data.runs.find((r) => r.id === id);
    if (!r) throw new HttpError(404, '실행을 찾을 수 없습니다.');
    return r;
  };
  const savePlan = async (
    res: express.Response,
    revision: Revision,
    input: unknown,
    provider: string,
  ) => {
    const { token, data } = state(res);
    if (data.plans.length >= 100)
      throw new HttpError(429, '세션 계획 한도에 도달했습니다. 데이터를 삭제하고 다시 시작하세요.');
    const plan = validatePlan(input, revision.requirements);
    const record: PlanRecord = {
      id: randomUUID(),
      revisionId: revision.id,
      requirementsVersion: revision.requirementsVersion,
      plan,
      planHash: hash(plan),
      approved: false,
      warnings: targetWarnings(plan, revision.files),
      provider,
      createdAt: new Date().toISOString(),
    };
    data.plans.push(record);
    await store.save(token, data);
    return record;
  };
  const authorizeAI = async (res: express.Response, consent: boolean, payload: unknown) => {
    const { token, data } = state(res);
    if (!consent)
      throw new HttpError(400, '코드·요구사항·실행 근거의 외부 AI 전송 동의가 필요합니다.');
    if (JSON.stringify(payload).length > config.MAX_AI_INPUT_CHARS)
      throw new HttpError(413, 'AI 입력 길이 한도를 초과했습니다.');
    if (data.aiCalls >= config.MAX_AI_CALLS)
      throw new HttpError(429, '세션 AI 호출 한도에 도달했습니다.');
    data.aiCalls++;
    await store.save(token, data);
  };
  api.get('/health', async (_req, res) =>
    res.json({
      appMode: publicMode ? 'public' : 'local',
      aiMode: config.AI_MODE,
      aiAvailable:
        config.AI_MODE === 'live' &&
        Boolean(process.env.OPENAI_API_KEY && process.env.OPENAI_MODEL),
      aiReason:
        config.AI_MODE === 'demo'
          ? '예제 계획 모드: AI 분석 없이 준비된 검사 계획 사용'
          : !process.env.OPENAI_API_KEY
            ? 'OPENAI_API_KEY가 없습니다.'
            : !process.env.OPENAI_MODEL
              ? 'OPENAI_MODEL이 없습니다.'
              : '서버 AI 설정 완료 · 실제 연결은 요청 시 확인',
      ...capabilities,
      custom: config.customEnabled && capabilities.custom,
      limits: { files: config.MAX_FILES, bytes: config.MAX_CODE_BYTES },
      retentionHours: 24,
      ...(config.AI_MODE === 'local' ? await localAiStatus() : {}),
    }),
  );
  api.get('/samples', (_req, res) => res.json(samples));
  api.get('/state', (_req, res) => res.json(state(res).data));
  api.post('/revisions', async (req, res) => {
    const input = RevisionInputSchema.parse(req.body);
    validateFiles(input.files, config.MAX_FILES, config.MAX_CODE_BYTES);
    const { token, data } = state(res);
    if (data.revisions.length >= 60) throw new HttpError(429, '세션 리비전 한도에 도달했습니다.');
    const digest = codeHash(input.files);
    let builtin: Revision['builtin'];
    for (const s of samples)
      for (const variant of ['bug', 'fixed'] as const)
        if (digest === codeHash(s[variant])) builtin = { id: s.id, variant };
    // demoId is advisory only: exact content is independently matched to server-owned files.
    if (input.demoId && (!builtin || input.demoId !== builtin.id))
      throw new HttpError(400, '내장 예제 원본 해시와 일치하지 않는 demoId입니다.');
    const revision: Revision = {
      id: randomUUID(),
      createdAt: new Date().toISOString(),
      label: input.label,
      files: input.files,
      requirements: input.requirements,
      requirementsVersion: hash(input.requirements),
      codeHash: digest,
      builtin,
      findings: staticAnalysis(input.files),
    };
    data.revisions.push(revision);
    await store.save(token, data);
    res.status(201).json(revision);
  });
  api.post('/analyze', async (req, res) => {
    const body = z
      .object({
        revisionId: z.string().uuid(),
        provider: z.enum(['demo', 'live', 'local']),
        consent: z.boolean().default(false),
      })
      .strict()
      .parse(req.body);
    const revision = findRevision(state(res).data, body.revisionId);
    if (body.provider === 'live') {
      if (config.AI_MODE !== 'live')
        throw new HttpError(400, '실제 AI 모드가 비활성화되어 있습니다.');
      await authorizeAI(res, body.consent, {
        files: revision.files,
        requirements: revision.requirements,
      });
    }
    if (body.provider === 'local') {
      if (config.AI_MODE !== 'local')
        throw new HttpError(400, '서버 AI 모드가 비활성화되어 있습니다.');
      await authorizeAI(res, true, { files: revision.files, requirements: revision.requirements });
    }
    const provider =
      body.provider === 'local'
        ? new LocalAiProvider()
        : body.provider === 'live'
          ? new LiveAiProvider(process.env.OPENAI_API_KEY, process.env.OPENAI_MODEL)
          : new DemoPlanProvider();
    res.json(
      await savePlan(
        res,
        revision,
        await provider.analyze(revision),
        body.provider === 'local' ? `local:${config.LOCAL_AI_MODEL}` : body.provider,
      ),
    );
  });
  api.post('/plans', async (req, res) => {
    const b = z
      .object({ revisionId: z.string().uuid(), plan: z.unknown() })
      .strict()
      .parse(req.body);
    res
      .status(201)
      .json(await savePlan(res, findRevision(state(res).data, b.revisionId), b.plan, 'manual'));
  });
  api.post('/plans/:id/approve', async (req, res) => {
    const b = z
      .object({ planHash: z.string().length(64) })
      .strict()
      .parse(req.body);
    const { token, data } = state(res);
    const p = findPlan(data, String(req.params.id));
    if (p.planHash !== b.planHash || hash(p.plan) !== p.planHash)
      throw new HttpError(409, '계획이 변경되었습니다. 다시 확인하세요.');
    if (p.plan.tests.length === 0) throw new HttpError(409, EMPTY_PLAN_MESSAGE);
    p.approved = true;
    await store.save(token, data);
    res.json(p);
  });
  api.post('/runs', async (req, res) => {
    const b = z
      .object({
        revisionId: z.string().uuid(),
        planId: z.string().uuid(),
        planHash: z.string().length(64),
      })
      .strict()
      .parse(req.body);
    const { token, data } = state(res);
    const revision = findRevision(data, b.revisionId);
    const plan = findPlan(data, b.planId);
    if (
      !plan.approved ||
      plan.planHash !== b.planHash ||
      hash(plan.plan) !== plan.planHash ||
      plan.requirementsVersion !== revision.requirementsVersion
    )
      throw new HttpError(409, '승인된 계획과 요구사항 버전이 일치하지 않습니다. 다시 승인하세요.');
    validatePlan(plan.plan, revision.requirements);
    if (plan.plan.tests.length === 0) throw new HttpError(409, EMPTY_PLAN_MESSAGE);
    const source =
      revision.builtin &&
      samples.find((s) => s.id === revision.builtin!.id)?.[revision.builtin.variant];
    const trusted =
      !!source &&
      codeHash(source) === revision.codeHash &&
      codeHash(revision.files) === revision.codeHash;
    if (!trusted && (!config.customEnabled || !capabilities.custom))
      throw new HttpError(403, capabilities.customReason);
    if (data.runs.length >= 100 || queue.size >= 10)
      throw new HttpError(429, '실행 또는 대기열 한도에 도달했습니다.');
    const run: Run = {
      id: randomUUID(),
      revisionId: revision.id,
      planId: plan.id,
      codeHash: revision.codeHash,
      planHash: plan.planHash,
      requirementsVersion: revision.requirementsVersion,
      environment: '실행 환경 확인 전',
      state: 'queued',
      createdAt: new Date().toISOString(),
      results: [],
      events: [
        { time: new Date().toISOString(), type: 'queued', message: '실행 대기열에 등록했습니다.' },
      ],
    };
    data.runs.push(run);
    await store.save(token, data);
    queue.enqueue({
      token,
      data,
      run,
      revision: trusted ? { ...revision, files: structuredClone(source!) } : revision,
      plan,
      kind: trusted ? 'builtin' : config.CUSTOM_EXECUTION_MODE,
    });
    res.status(202).json(run);
  });
  api.get('/runs/:id', (req, res) => res.json(findRun(state(res).data, String(req.params.id))));
  api.post('/runs/:id/cancel', async (req, res) => {
    const { token, data } = state(res);
    const run = findRun(data, String(req.params.id));
    await queue.cancel(token, run.id);
    res.json(run);
  });
  api.get('/runs/:id/evidence/:name', (req, res) => {
    const { token, data } = state(res);
    const run = findRun(data, String(req.params.id));
    const name = String(req.params.name);
    if (
      !/^TEST-\d{3}-(before|after|step-\d{1,2})\.png$/.test(name) ||
      !run.results.some(
        (r) => r.before === name || r.after === name || r.checkpoints?.some((c) => c.name === name),
      )
    )
      throw new HttpError(404, '증거를 찾을 수 없습니다.');
    // Ownership and the exact evidence filename were checked above. The private
    // data root may itself be a dot-directory (the production default is .data).
    res.sendFile(path.join(store.dir(token), run.id, name), { dotfiles: 'allow' });
  });
  api.get('/runs/:id/report', (req, res) => {
    const { data } = state(res);
    const run = findRun(data, String(req.params.id));
    const dataReport = report(
      run,
      findRevision(data, run.revisionId),
      findPlan(data, run.planId),
      req.query.includeCode === 'true',
    );
    const md = req.query.format === 'md';
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="codecheck-${run.id}.${md ? 'md' : 'json'}"`,
    );
    res
      .type(md ? 'text/markdown' : 'application/json')
      .send(md ? markdown(dataReport) : JSON.stringify(dataReport, null, 2));
  });
  api.post('/runs/:id/explain', async (req, res) => {
    const b = z.object({ consent: z.boolean() }).strict().parse(req.body);
    if (config.AI_MODE !== 'live' && config.AI_MODE !== 'local')
      throw new HttpError(400, 'AI 근거 해설에는 실제 AI 연결이 필요합니다.');
    const { data } = state(res);
    const run = findRun(data, String(req.params.id));
    const revision = findRevision(data, run.revisionId);
    await authorizeAI(res, config.AI_MODE === 'local' || b.consent, {
      files: revision.files,
      requirements: revision.requirements,
      results: run.results,
    });
    res.json(
      await (
        config.AI_MODE === 'local'
          ? new LocalAiProvider()
          : new LiveAiProvider(process.env.OPENAI_API_KEY, process.env.OPENAI_MODEL)
      ).explain(revision, run),
    );
  });
  api.get('/compare', (req, res) => {
    const { data } = state(res);
    res.json(
      compareRuns(findRun(data, String(req.query.before)), findRun(data, String(req.query.after))),
    );
  });
  api.get('/diff', (req, res) => {
    const { data } = state(res);
    const before = findRevision(data, String(req.query.before));
    const after = findRevision(data, String(req.query.after));
    const names = new Set([...before.files, ...after.files].map((f) => f.path));
    res.json(
      [...names].map((name) => ({
        path: name,
        diff: createTwoFilesPatch(
          name,
          name,
          before.files.find((f) => f.path === name)?.content ?? '',
          after.files.find((f) => f.path === name)?.content ?? '',
          before.label,
          after.label,
        ),
      })),
    );
  });
  api.delete('/data', async (_req, res) => {
    const { token } = state(res);
    await queue.cancelSession(token);
    await store.delete(token);
    res.clearCookie('cc_session', { path: '/api' });
    res.json({ deleted: true });
  });
  app.use('/api', api);
  app.use('/api', (_req, res) => res.status(404).json({ error: 'API 경로를 찾을 수 없습니다.' }));
  app.use(
    (err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
      const status =
        err instanceof HttpError
          ? err.status
          : err instanceof z.ZodError
            ? 400
            : err instanceof AiError
              ? err.code === 'AI_BUSY'
                ? 429
                : err.code === 'AI_INPUT_LIMIT'
                  ? 413
                  : 422
              : (err as { status?: number })?.status === 413
                ? 413
                : 400;
      const systemError = !!(err as NodeJS.ErrnoException)?.code && !(err instanceof AiError);
      const message = systemError
        ? '저장 또는 실행 환경 오류가 발생했습니다. 데이터 폴더 권한과 디스크 공간을 확인하세요.'
        : err instanceof z.ZodError
          ? err.issues
              .map((i) => `${i.path.join('.')}: ${i.message}`)
              .join('\n')
              .slice(0, 2500)
          : err instanceof Error
            ? err.message.slice(0, 2500)
            : '요청 처리 중 오류가 발생했습니다.';
      res
        .status(status)
        .json({ error: message, ...(err instanceof AiError ? { code: err.code } : {}) });
    },
  );
  const cleanup = setInterval(() => void store.cleanup().catch(() => {}), 15 * 60000);
  cleanup.unref();
  return {
    app,
    store,
    queue,
    close: async () => {
      clearInterval(cleanup);
      await queue.close();
    },
  };
}
