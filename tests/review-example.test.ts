import { readFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'vitest';

let browser: Browser;
let server: Server;
let context: BrowserContext;
let page: Page;
let origin: string;
const seed = [{ title: 'Meeting', completed: false }, { title: 'Finished', completed: true }];
beforeAll(async () => {
  const original = await readFile('samples/generated-task-manager/original.html', 'utf8');
  const selectorOnly = original.replace(/<button onclick="filterTasks\('([^']+)'\)">/g,
    '<button value="$1" onclick="filterTasks(\'$1\')">');
  server = createServer((req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end(req.url === '/selector-only' ? selectorOnly : original);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('No server port');
  origin = `http://127.0.0.1:${address.port}`;
  browser = await chromium.launch({ headless: true, chromiumSandbox: true });
});
beforeEach(async () => { context = await browser.newContext(); page = await context.newPage(); });
afterEach(async () => { await context?.close(); });
afterAll(async () => {
  await browser?.close();
  if (server) await new Promise<void>((resolve, reject) => server.close(e => e ? reject(e) : resolve()));
});
async function load(path = '/') {
  await page.addInitScript(data => localStorage.setItem('tasks', JSON.stringify(data)), seed);
  await page.goto(origin + path);
}
test('known defect: original filter button throws on missing value attribute', async () => {
  await load();
  const error = page.waitForEvent('pageerror');
  await page.getByRole('button', { name: 'Active', exact: true }).click();
  expect((await error).message).toContain('classList');
});
test('known defect: selector-only repair exposes persisted loss of hidden completed tasks', async () => {
  await load('/selector-only');
  await page.getByRole('button', { name: 'Active', exact: true }).click();
  await page.locator('#new-task').fill('New active task');
  await page.getByRole('button', { name: 'Add Task', exact: true }).click();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('tasks')!));
  expect(saved.map((t: { title: string }) => t.title)).toEqual(['Meeting', 'New active task']);
});
test('known defect: case-insensitive search loses mixed-case title', async () => {
  await load();
  await page.locator('#search-input').fill('meeting');
  expect(await page.locator('.task-item').count()).toBe(0);
});
test.each(['{broken', '{}', '[{"title":42,"completed":false}]'])('known defect: invalid saved state crashes (%s)', async raw => {
  await page.addInitScript(value => localStorage.setItem('tasks', value), raw);
  const error = page.waitForEvent('pageerror');
  await page.goto(origin);
  expect((await error).message).toBeTruthy();
  expect(await page.evaluate(() => localStorage.getItem('tasks'))).toBe(raw);
});
