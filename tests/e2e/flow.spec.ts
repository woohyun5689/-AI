import { test, expect } from '@playwright/test';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
test('memo approval → actual failure evidence → builtin fixed revision → same-plan pass and export', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /코드는 작성했으니까/ })).toBeVisible();
  await page.getByRole('button', { name: '예제로 시작', exact: true }).click();
  await expect(page.getByRole('heading', { name: /메모장 검사/ })).toBeVisible();
  await page.getByRole('button', { name: '예제 계획 불러오기' }).click();
  await expect(page.getByText('REQ-002', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '승인한 계획 실행' })).toBeDisabled();
  await page.getByRole('checkbox', { name: '검사 계획 승인' }).check();
  await page.getByRole('button', { name: '승인한 계획 실행' }).click();
  await expect(page.getByRole('heading', { name: '승인한 기준으로 확인한 결과' })).toBeVisible({
    timeout: 30000,
  });
  const failure = page.locator('.result-card.failed');
  await expect(failure).toHaveCount(1);
  await expect(failure).toContainText('새로고침 후 메모 유지');
  await expect(failure.getByRole('img')).toHaveCount(3);
  await page.screenshot({ path: 'work/e2e-failure-desktop.png', fullPage: true });
  const hashesBefore = await page.locator('.result-meta').innerText();
  await page.getByRole('button', { name: '내장 수정본 불러오기' }).click();
  await expect(page.getByRole('dialog', { name: '파일 변경 비교' })).toContainText('localStorage');
  await page.getByRole('button', { name: '변경 확인 완료' }).click();
  await expect(page.getByRole('checkbox', { name: '검사 계획 승인' })).toBeChecked();
  await page.getByRole('button', { name: '승인한 계획 실행' }).click();
  await expect(page.locator('.result-card.passed')).toHaveCount(3, { timeout: 30000 });
  await expect(page.locator('.result-card.failed')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: '승인한 기준으로 확인한 결과' })).toBeVisible({
    timeout: 30000,
  });
  const hashesAfter = await page.locator('.result-meta').innerText();
  expect(hashesBefore.match(/계획\s+(\w+)/)?.[1]).toBe(hashesAfter.match(/계획\s+(\w+)/)?.[1]);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('link', { name: 'JSON ↓' }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/codecheck-.*\.json/);
  await page.getByRole('button', { name: '수정 전후 비교', exact: true }).click();
  await page.getByLabel('수정 전 실행').selectOption({ index: 1 });
  await page.getByLabel('수정 후 실행').selectOption({ index: 2 });
  await page.getByRole('button', { name: '비교하기', exact: true }).click();
  await page.getByRole('button', { name: '변경 확인 완료' }).click();
  await expect(page.getByText('해결된 실패', { exact: true })).toBeVisible();
  await page.screenshot({ path: 'work/e2e-comparison-desktop.png', fullPage: true });
  expect(errors).toEqual([]);
});
test('edited requirements revoke approval; custom code remains blocked; safe import and static analysis', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: '예제로 시작', exact: true }).click();
  await page.getByRole('button', { name: '예제 계획 불러오기' }).click();
  await page.getByRole('checkbox', { name: '검사 계획 승인' }).check();
  await page.getByLabel('어떤 동작을 확인할까요?').fill('잘 동작해야 한다.');
  await expect(page.getByRole('button', { name: '승인한 계획 실행' })).toBeDisabled();
  await page.getByRole('button', { name: '예제 계획 불러오기' }).click();
  await expect(page.getByText(/새로운 요구사항을 해석하지 않습니다/)).toBeVisible();
  await page.locator('input[type=file]').setInputFiles({
    name: 'app.js',
    mimeType: 'text/javascript',
    buffer: Buffer.from('const broken = ;'),
  });
  await page.getByRole('button', { name: '리비전 저장', exact: true }).click();
  await page.getByRole('button', { name: '정적 분석', exact: true }).click();
  await expect(page.locator('.finding')).toContainText('정적 분석에서 확인');
  await expect(page.getByRole('button', { name: '승인한 계획 실행' })).toBeDisabled();
  await page.getByRole('button', { name: '데이터 삭제', exact: true }).click();
  await page.getByRole('button', { name: '모두 삭제', exact: true }).click();
  await expect(page.getByRole('button', { name: '예제로 시작', exact: true })).toBeVisible();
});
test('mobile panels are reachable and do not overflow the viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.screenshot({ path: 'work/e2e-home-mobile.png', fullPage: true });
  await page.getByRole('button', { name: '예제로 시작', exact: true }).click();
  await page
    .locator('.mobile-tabs')
    .getByRole('button', { name: '검사 계획', exact: true })
    .click();
  await page.getByRole('button', { name: '예제 계획 불러오기' }).click();
  await expect(page.getByText('REQ-002', { exact: true })).toBeVisible();
  await page.screenshot({ path: 'work/e2e-plan-mobile.png', fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
});

test('empty demo plan explains the missing steps and blocks approval and execution', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: '내 코드 입력' }).click();
  await page.getByLabel('어떤 동작을 확인할까요?').fill('공백만 입력해도 제출됨');
  await page.getByRole('button', { name: '예제 계획 불러오기' }).click();
  await expect(page.getByRole('alert', { name: '검사 항목 없음' })).toContainText(
    '현재 예제 계획 모드',
  );
  await expect(page.getByRole('checkbox', { name: '검사 계획 승인' })).toBeDisabled();
  await expect(page.getByRole('button', { name: '승인한 계획 실행' })).toBeDisabled();
  await page.getByRole('button', { name: '검사 항목 작성하기' }).click();
  await expect(page.getByRole('textbox', { name: '검사 계획 JSON' })).toBeVisible();
  const state = await (await page.request.get('/api/state')).json();
  expect(state.runs).toHaveLength(0);
});
test('development static server cannot expose private data via root or @fs routes', async ({
  request,
}) => {
  const privateFile = path.resolve('work/e2e-data/private-probe.txt');
  await mkdir(path.dirname(privateFile), { recursive: true });
  await writeFile(privateFile, 'private-data-must-not-be-served');
  try {
    for (const url of [
      '/work/e2e-data/private-probe.txt',
      '/@fs/' + privateFile.replaceAll('\\', '/'),
      '/.local-ai/runtime/ollama.exe',
      '/@fs/' + path.resolve('.local-ai/runtime/ollama.exe').replaceAll('\\', '/'),
    ]) {
      const response = await request.get(url);
      expect(response.status()).toBe(403);
      expect(await response.text()).not.toContain('private-data-must-not-be-served');
    }
  } finally {
    await rm(privateFile, { force: true });
  }
});
