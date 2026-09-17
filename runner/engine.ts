import { createServer } from 'node:http';
import { chromium, errors, type Browser, type BrowserContext, type Page } from 'playwright';
import {
  limits,
  type Plan,
  type SourceFile,
  type Step,
  type Target,
  type TestResult,
} from '../shared/schema.js';

export type EngineEvent =
  | { type: 'event'; message: string; testId?: string }
  | { type: 'result'; result: TestResult }
  | { type: 'screenshot'; name: string; data: string }
  | { type: 'environment'; value: string };
export type JobInput = { files: SourceFile[]; plan: Plan };
export function locate(page: Page, target: Target) {
  switch (target.by) {
    case 'role':
      return page.getByRole(target.role, { name: target.name, exact: true });
    case 'label':
      return page.getByLabel(target.value, { exact: true });
    case 'testId':
      return page.getByTestId(target.value);
    case 'css':
      return page.locator(target.value);
  }
}
export function createAppServer(files: SourceFile[]) {
  const map = new Map(files.map((f) => ['/' + f.path, f.content]));
  return createServer((req, res) => {
    let path: string;
    try {
      path = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname);
    } catch {
      res.writeHead(400).end();
      return;
    }
    if (req.method !== 'GET' || !map.has(path)) {
      res.writeHead(404).end('Not found');
      return;
    }
    res.writeHead(200, {
      'Content-Type': path.endsWith('.html')
        ? 'text/html; charset=utf-8'
        : path.endsWith('.js')
          ? 'text/javascript; charset=utf-8'
          : 'text/css; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy':
        "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'none'; frame-src 'none'; worker-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none'",
    });
    res.end(map.get(path));
  });
}
class Undecidable extends Error {}
class Mismatch extends Error {
  constructor(
    public expected: unknown,
    public actual: unknown,
  ) {
    super('승인된 기대값과 실제 관찰값이 다릅니다.');
  }
}
async function act(
  page: Page,
  step: Step,
  url: string,
  timeout: number,
): Promise<{ expected?: unknown; actual?: unknown }> {
  if (step.op === 'openApp') {
    await page.goto(url, { waitUntil: 'load', timeout });
    return {};
  }
  if (step.op === 'reload') {
    if (page.url() !== url) throw new Undecidable('앱이 진입점 외 경로로 이동했습니다.');
    await page.reload({ waitUntil: 'load', timeout });
    return {};
  }
  const el = locate(page, step.target);
  if (step.op === 'fill' || step.op === 'click' || step.op === 'press') {
    if (step.op === 'fill') await el.fill(step.value, { timeout });
    if (step.op === 'click') await el.click({ timeout });
    if (step.op === 'press') await el.press(step.key, { timeout });
    return {};
  }
  const end = Date.now() + timeout;
  let actual: unknown;
  let expected: unknown;
  let located = false;
  do {
    const count = await el.count();
    if (count > 1 && step.op !== 'assertCount')
      throw new Undecidable('선택자가 여러 요소와 일치합니다.');
    if (step.op === 'assertCount') {
      actual = count;
      expected = step.value;
      located = true;
    } else if (step.op === 'assertVisible' || step.op === 'assertHidden') {
      actual = count === 1 && (await el.isVisible());
      expected = step.op === 'assertVisible';
      located = true;
    } else if (count === 1) {
      expected = step.value;
      // A final poll can cross the deadline between count() and reading the value.
      // Retain the last successful observation instead of turning a real mismatch
      // into an environment error due to a 1 ms final read.
      if (Date.now() >= end && located) break;
      try {
        actual =
          step.op === 'assertValue'
            ? await el.inputValue({ timeout: Math.max(1, end - Date.now()) })
            : ((await el.textContent({ timeout: Math.max(1, end - Date.now()) })) ?? '');
        located = true;
      } catch (error) {
        if (error instanceof errors.TimeoutError && Date.now() >= end && located) break;
        throw error;
      }
    } else {
      actual = '[대상 요소 없음]';
      located = false;
    }
    if (
      located &&
      (step.op === 'assertText' && step.match === 'contains'
        ? String(actual).includes(step.value)
        : actual === expected)
    )
      return { expected, actual };
    await new Promise((resolve) => setTimeout(resolve, 50));
  } while (Date.now() < end);
  if (!located)
    throw new Undecidable('선택자 대상을 찾지 못했습니다. 앱 결함으로 단정할 수 없습니다.');
  throw new Mismatch(expected, actual);
}

export async function execute(
  input: JobInput,
  emit: (event: EngineEvent) => void,
  signal?: AbortSignal,
  options: { stepMs?: number; testMs?: number } = {},
) {
  const app = createAppServer(input.files);
  let browser: Browser | undefined;
  let current: BrowserContext | undefined;
  const abort = () => {
    void current?.close().catch(() => {});
    void browser?.close().catch(() => {});
  };
  signal?.addEventListener('abort', abort, { once: true });
  try {
    await new Promise<void>((resolve) => app.listen(0, '127.0.0.1', resolve));
    const address = app.address();
    if (!address || typeof address === 'string') throw new Error('로컬 HTTP 서버 시작 실패');
    const origin = `http://127.0.0.1:${address.port}`;
    const url = origin + '/index.html';
    // Sandbox is always enabled. Missing OS support is a blocked run, never a fallback.
    browser = await chromium.launch({ headless: true, chromiumSandbox: true, timeout: 15000 });
    emit({
      type: 'environment',
      value: `Chromium ${browser.version()} · Playwright 1.63.0 · engine-v1`,
    });
    for (const test of input.plan.tests) {
      if (signal?.aborted) break;
      const start = Date.now();
      const result: TestResult = {
        testId: test.testId,
        requirementId: test.requirementId,
        title: test.title,
        status: 'inconclusive',
        message: '',
        durationMs: 0,
        assertions: 0,
        steps: [],
        console: [],
      };
      emit({
        type: 'event',
        testId: test.testId,
        message: `${test.title}: 새 브라우저 컨텍스트 생성`,
      });
      current = await browser.newContext({
        viewport: { width: 1000, height: 700 },
        serviceWorkers: 'block',
        acceptDownloads: false,
        permissions: [],
      });
      const context = current;
      let testTimedOut = false;
      const timer = setTimeout(() => {
        testTimedOut = true;
        void context.close().catch(() => {});
      }, options.testMs ?? limits.testMs);
      try {
        await context.route('**/*', (route) => {
          const request = route.request();
          const target = new URL(request.url());
          if (target.origin !== origin || request.method() !== 'GET')
            return route.abort('blockedbyclient');
          return route.continue();
        });
        await context.routeWebSocket(/.*/, (ws) => ws.close());
        const page = await context.newPage();
        context.on('page', (popup) => {
          if (popup !== page) void popup.close().catch(() => {});
        });
        page.on('dialog', (dialog) => void dialog.dismiss().catch(() => {}));
        page.on('console', (msg) => {
          if (msg.type() === 'error' && result.console.length < 50)
            result.console.push(msg.text().slice(0, 1500));
        });
        page.on('pageerror', (err) => {
          if (result.console.length < 50) result.console.push(err.message.slice(0, 1500));
        });
        const shot = async (phase: 'before' | 'after') => {
          try {
            const data = await page.screenshot({ type: 'png', timeout: 2000 });
            const name = `${test.testId}-${phase}.png`;
            if (data.length <= 2 * 1024 * 1024) {
              emit({ type: 'screenshot', name, data: data.toString('base64') });
              result[phase] = name;
            }
          } catch {
            /* Screenshot failure never changes a test verdict. */
          }
        };
        for (const [i, step] of test.steps.entries()) {
          if (signal?.aborted || testTimedOut) throw new Error('검사가 중단되었습니다.');
          if (step.op === 'reload' && (result.checkpoints?.length ?? 0) < 2) {
            try {
              const data = await page.screenshot({ type: 'png', timeout: 2000 });
              const name = `${test.testId}-step-${i + 1}.png`;
              if (data.length <= 2 * 1024 * 1024) {
                emit({ type: 'screenshot', name, data: data.toString('base64') });
                (result.checkpoints ??= []).push({ name, label: '새로고침 직전', step: i + 1 });
              }
            } catch {
              /* Optional checkpoint, execution evidence remains in steps. */
            }
          }
          const stepStart = Date.now();
          emit({
            type: 'event',
            testId: test.testId,
            message: `${i + 1}/${test.steps.length} ${step.op} 시작`,
          });
          try {
            const observed = await act(
              page,
              step,
              url,
              Math.min(
                options.stepMs ?? limits.stepMs,
                Math.max(1, (options.testMs ?? limits.testMs) - (Date.now() - start)),
              ),
            );
            result.steps.push({
              index: i,
              op: step.op,
              status: 'passed',
              message: '실행 완료',
              durationMs: Date.now() - stepStart,
              ...observed,
            });
            if (step.op.startsWith('assert')) result.assertions++;
            if (step.op === 'openApp') await shot('before');
          } catch (e) {
            const failure = e instanceof Mismatch;
            const message = signal?.aborted
              ? '사용자가 취소했습니다.'
              : testTimedOut
                ? '검사 시간 제한에 도달했습니다.'
                : e instanceof Undecidable || failure
                  ? e.message
                  : '동작 또는 환경 오류입니다. 선택자·전제조건·실행 환경을 확인하세요.';
            result.status = signal?.aborted ? 'not_run' : failure ? 'failed' : 'inconclusive';
            result.message = message;
            result.steps.push({
              index: i,
              op: step.op,
              status: result.status,
              message,
              durationMs: Date.now() - stepStart,
              ...(failure ? { expected: e.expected, actual: e.actual } : {}),
            });
            break;
          }
        }
        if (
          result.steps.length === test.steps.length &&
          result.steps.every((s) => s.status === 'passed') &&
          result.assertions > 0 &&
          !testTimedOut &&
          !signal?.aborted
        ) {
          result.status = 'passed';
          result.message = '승인된 단계와 assertion을 모두 확인했습니다.';
        }
        if (!result.message) result.message = '검사가 중단되었거나 assertion이 없습니다.';
        await shot('after');
      } catch {
        result.status = signal?.aborted ? 'not_run' : 'inconclusive';
        result.message = testTimedOut
          ? '검사 시간 제한에 도달했습니다.'
          : '브라우저 컨텍스트 오류 또는 중단';
      } finally {
        clearTimeout(timer);
        await context.close().catch(() => {});
        current = undefined;
      }
      result.durationMs = Date.now() - start;
      emit({ type: 'result', result });
    }
  } finally {
    signal?.removeEventListener('abort', abort);
    await current?.close().catch(() => {});
    await browser?.close().catch(() => {});
    app.closeAllConnections();
    await new Promise<void>((resolve) => app.close(() => resolve()));
  }
}
