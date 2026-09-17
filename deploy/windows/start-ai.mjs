import { fileURLToPath } from 'node:url';
process.chdir(fileURLToPath(new URL('../../', import.meta.url)));
const { startLocalAi } = await import('./ai-runtime.mjs');
const service = await startLocalAi();
if (service.owned) {
  console.log('Local AI is running. Keep this window open; Ctrl+C stops it.');
  process.on('SIGINT', () => {
    service.stop();
    process.exit(0);
  });
  process.on('SIGTERM', () => {
    service.stop();
    process.exit(0);
  });
} else console.log('Local AI is already running.');
