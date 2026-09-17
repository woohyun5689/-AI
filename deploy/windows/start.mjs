import { fileURLToPath } from 'node:url';
import { existsSync, mkdirSync, appendFileSync, statSync, renameSync, rmSync } from 'node:fs';
process.chdir(fileURLToPath(new URL('../../', import.meta.url)));
if (!existsSync('.env') || !existsSync('node_modules/playwright')) {
  console.error('Run INSTALL.cmd before starting CodeCheck.');
  process.exit(1);
}
mkdirSync('logs', { recursive: true });
// Only operational messages are logged here, never request bodies or environment values.
const log = (message) => {
  try {
    if (existsSync('logs/server.log') && statSync('logs/server.log').size > 2 * 1024 * 1024) {
      rmSync('logs/server.previous.log', { force: true });
      renameSync('logs/server.log', 'logs/server.previous.log');
    }
    appendFileSync('logs/server.log', new Date().toISOString() + ' ' + message + '\n');
  } catch {
    console.error('Cannot write operational log; check logs folder permissions.');
  }
};
process.env.NODE_ENV = 'production';
log('Starting CodeCheck.');
process.on('exit', (code) => log(`Process exited with code ${code}.`));
process.on('uncaughtException', (error) => {
  const message =
    error.code === 'EADDRINUSE'
      ? 'Port is already in use. Stop the other CodeCheck instance or choose another port.'
      : 'Server failed. Check .env, dependencies and folder permissions using CHECK.cmd.';
  log(message);
  console.error(message);
  process.exit(1);
});
try {
  const { config } = await import('../../dist/server/server/config.js');
  if (config.AI_MODE === 'local') {
    const { startLocalAi } = await import('./ai-runtime.mjs');
    await startLocalAi();
  }
  await import('../../dist/server/server/index.js');
} catch {
  log('Startup failed. Run CHECK.cmd for configuration diagnostics.');
  console.error('Startup failed. Run CHECK.cmd.');
  process.exit(1);
}
