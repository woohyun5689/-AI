import { fileURLToPath } from 'node:url';
import { access, mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
process.chdir(fileURLToPath(new URL('../../', import.meta.url)));
let failures = 0;
async function check(name, operation) {
  try {
    const detail = await operation();
    console.log(`[OK] ${name}${detail ? ': ' + detail : ''}`);
  } catch (error) {
    failures++;
    console.error(`[FAIL] ${name}: ${error.message}`);
  }
}
await check('Node.js', async () => {
  const [major, minor] = process.versions.node.split('.').map(Number);
  if (major < 22 || (major === 22 && minor < 12)) throw new Error('22.12 or newer is required.');
  return process.versions.node;
});
await check('Release files', async () => {
  await access('dist/web/index.html');
  await access('dist/server/server/index.js');
  await access('.env');
});
let config;
await check('Configuration', async () => {
  ({ config } = await import('../../dist/server/server/config.js'));
  return `${config.APP_MODE} / ${config.origin}`;
});
if (config) {
  await check('AI planning configuration', async () => {
    if (config.AI_MODE === 'demo')
      return 'Demo templates only. New requirements need a manually written test plan.';
    if (config.AI_MODE === 'local') {
      const { localAiStatus, localAiOrigin } = await import('../../dist/server/server/local-ai.js');
      localAiOrigin(config.LOCAL_AI_URL);
      if (process.argv.includes('--installation'))
        return 'Local AI configured. Run INSTALL-AI.cmd next; model availability is checked there.';
      const status = await localAiStatus();
      if (!status.aiAvailable) throw new Error(status.aiReason);
      return (
        status.aiReason + ' (model presence checked; use the UI for an actual generation test)'
      );
    }
    if (!process.env.OPENAI_API_KEY || !process.env.OPENAI_MODEL)
      throw new Error('AI_MODE=live requires OPENAI_API_KEY and OPENAI_MODEL.');
    return 'AI credentials/model are configured; this check does not call or verify the paid API.';
  });
  await check('Private data folder', async () => {
    await mkdir(config.DATA_DIR, { recursive: true });
    const probe = path.join(config.DATA_DIR, `.write-check-${process.pid}`);
    await writeFile(probe, 'probe', { flag: 'wx' });
    await rm(probe);
  });
  await check('Chromium sandbox', async () => {
    const { chromium } = await import('playwright');
    const browser = await chromium.launch({
      headless: true,
      chromiumSandbox: true,
      timeout: 15000,
    });
    try {
      return browser.version();
    } finally {
      await browser.close();
    }
  });
  if (config.customEnabled)
    await check('Custom web code runner', async () => {
      const { executionAvailability } = await import('../../dist/server/server/adapters.js');
      const capabilities = await executionAvailability();
      if (!capabilities.custom) throw new Error(capabilities.customReason);
      return capabilities.customReason;
    });
  if (process.argv.includes('--http'))
    await check('Local HTTP service', async () => {
      const response = await fetch(`http://127.0.0.1:${config.PORT}/api/health`, {
        headers: { Origin: config.origin },
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const health = await response.json();
      if (!health.browser)
        throw new Error(
          'Service could not locate Chromium. Restart with the configured browser folder.',
        );
      if (config.customEnabled && !health.custom)
        throw new Error(
          'Running service has custom execution disabled. Restart after changing .env.',
        );
      return 'API responded. External domain/IIS connectivity requires a separate browser check.';
    });
  console.log(
    config.customEnabled
      ? 'Custom HTML/CSS/browser JavaScript is enabled. Server-side code is not executed.'
      : 'Custom uploaded code execution is disabled; built-in examples remain available.',
  );
}
process.exitCode = failures ? 1 : 0;
