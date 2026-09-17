import { readFile } from 'node:fs/promises';
import { execute, type JobInput } from './engine.js';
import { validateFiles, validatePlan } from '../server/validation.js';
import { chromium } from 'playwright';
const controller = new AbortController();
process.on('SIGTERM', () => controller.abort());
process.on('SIGINT', () => controller.abort());
try {
  if (process.argv[2] === '--probe') {
    const browser = await chromium.launch({
      chromiumSandbox: true,
      headless: true,
      timeout: 15000,
    });
    await browser.close();
    process.stdout.write('sandbox-ready\n');
  } else {
    const input = JSON.parse(await readFile(process.argv[2], 'utf8')) as JobInput & {
      requirements: string;
    };
    validateFiles(input.files);
    validatePlan(input.plan, input.requirements);
    await execute(
      input,
      (event) => process.stdout.write(JSON.stringify(event) + '\n'),
      controller.signal,
    );
  }
} catch {
  process.stdout.write(
    JSON.stringify({
      type: 'event',
      message: '브라우저 실행 실패: Chromium 설치 또는 샌드박스 환경을 확인하세요.',
    }) + '\n',
  );
  process.exitCode = 1;
}
