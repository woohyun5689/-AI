import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, openSync, closeSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { config } from '../../dist/server/server/config.js';
import { localAiOrigin } from '../../dist/server/server/local-ai.js';
export const root = fileURLToPath(new URL('../../', import.meta.url));
export const runtime = path.join(root, '.local-ai/runtime/ollama.exe');
export const aiEnv = () => ({
  ...process.env,
  OLLAMA_HOST: localAiOrigin(config.LOCAL_AI_URL),
  OLLAMA_MODELS: path.join(root, '.local-ai/models'),
  OLLAMA_NO_CLOUD: '1',
  OLLAMA_DEBUG_LOG_REQUESTS: 'false',
  OLLAMA_NUM_PARALLEL: '1',
  OLLAMA_MAX_LOADED_MODELS: '1',
  OLLAMA_MAX_QUEUE: '1',
});
async function responding() {
  try {
    const response = await fetch(localAiOrigin(config.LOCAL_AI_URL) + '/api/version', {
      signal: AbortSignal.timeout(1500),
      redirect: 'error',
    });
    return response.ok && typeof (await response.json()).version === 'string';
  } catch {
    return false;
  }
}
export async function startLocalAi() {
  if (await responding()) return { owned: false, stop() {} };
  if (!existsSync(runtime)) throw new Error('Local AI runtime missing. Run INSTALL-AI.cmd first.');
  mkdirSync(path.join(root, '.local-ai'), { recursive: true });
  const log = openSync(path.join(root, '.local-ai/server.log'), 'a');
  const child = spawn(runtime, ['serve'], {
    cwd: root,
    env: aiEnv(),
    windowsHide: true,
    stdio: ['ignore', log, log],
  });
  closeSync(log);
  let spawnError;
  child.on('error', (error) => {
    spawnError = error;
  });
  const stop = () => {
    if (child.pid && child.exitCode === null)
      spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
        windowsHide: true,
        stdio: 'ignore',
      });
  };
  process.once('exit', stop);
  const deadline = Date.now() + 40000;
  while (Date.now() < deadline) {
    if (spawnError || child.exitCode !== null) {
      stop();
      throw new Error('Local AI failed to start; inspect .local-ai/server.log.');
    }
    if (await responding()) return { owned: true, stop };
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  stop();
  throw new Error('Local AI startup timed out.');
}
