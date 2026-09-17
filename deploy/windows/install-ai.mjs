import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../../', import.meta.url));
process.chdir(root);
const { runtime, aiEnv, startLocalAi } = await import('./ai-runtime.mjs');
const { config } = await import('../../dist/server/server/config.js');
const version = '0.34.1';
const digest = '428c94622a04764b318ddf13a061898edf69e32ffa896f638ed6015fd3f33288';
async function run(command, args) {
  const child = spawn(command, args, {
    cwd: root,
    env: aiEnv(),
    windowsHide: true,
    stdio: 'inherit',
  });
  await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (code) =>
      code === 0 ? resolve() : reject(new Error(`Command failed (${code}).`)),
    );
  });
}
async function checksum(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}
const marker = path.join(root, '.local-ai/runtime/version.txt');
const installed =
  existsSync(runtime) && existsSync(marker) && (await readFile(marker, 'utf8')).trim() === version;
if (!installed) {
  const archive = path.join(root, '.local-ai/download.zip');
  await mkdir(path.dirname(runtime), { recursive: true });
  if (!existsSync(archive) || (await checksum(archive)) !== digest) {
    console.log(
      'Downloading verified Ollama runtime (about 1.5 GB). This may take several minutes.',
    );
    const response = await fetch(
      `https://github.com/ollama/ollama/releases/download/v${version}/ollama-windows-amd64.zip`,
      { signal: AbortSignal.timeout(1800000) },
    );
    if (!response.ok || !response.body) throw new Error('Runtime download failed.');
    await pipeline(Readable.fromWeb(response.body), createWriteStream(archive));
  }
  if ((await checksum(archive)) !== digest)
    throw new Error('Runtime checksum mismatch. No executable was started.');
  await run('tar.exe', ['-xf', archive, '-C', path.dirname(runtime)]);
  await writeFile(marker, version);
}
const service = await startLocalAi();
try {
  console.log(
    `Downloading/verifying model ${config.LOCAL_AI_MODEL}. Default model is about 4.7 GB.`,
  );
  await run(runtime, ['pull', config.LOCAL_AI_MODEL]);
  const { localAiStatus } = await import('../../dist/server/server/local-ai.js');
  const status = await localAiStatus();
  if (!status.aiAvailable) throw new Error(status.aiReason);
  const file = path.join(root, '.env');
  let env = await readFile(file, 'utf8');
  env = /^AI_MODE=/m.test(env)
    ? env.replace(/^AI_MODE=.*$/m, 'AI_MODE=local')
    : env + '\nAI_MODE=local\n';
  await writeFile(file, env);
  console.log('Service AI installed. AI_MODE=local saved. Run START.cmd (or restart the app).');
} finally {
  if (service.owned) service.stop();
}
