import { cp, mkdir, mkdtemp, readFile, writeFile, readdir, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
if (process.platform !== 'win32')
  throw new Error('This ZIP builder currently requires Windows tar.exe.');
const run = (command, args) => {
  const result = spawnSync(command, args, { stdio: 'inherit', windowsHide: true });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} failed (${result.status}).`);
};
run(process.execPath, ['node_modules/vite/bin/vite.js', 'build']);
run(process.execPath, ['node_modules/typescript/bin/tsc', '-p', 'tsconfig.server.json']);
await mkdir('work', { recursive: true });
await mkdir('outputs', { recursive: true });
const stage = await mkdtemp(path.join(root, 'work', 'windows-release-'));
// Explicit allowlist: never include local secrets, session data, browsers or node_modules.
for (const name of ['dist', 'deploy/windows', 'package-lock.json'])
  await cp(path.join(root, name), path.join(stage, name), { recursive: true });
const pkg = JSON.parse(await readFile('package.json', 'utf8'));
pkg.scripts = {
  start: 'node deploy/windows/start.mjs',
  doctor: 'node deploy/windows/doctor.mjs',
  'setup:browser': 'node --env-file=.env node_modules/playwright/cli.js install chromium',
};
await writeFile(path.join(stage, 'package.json'), JSON.stringify(pkg, null, 2) + '\n');
for (const name of ['INSTALL.cmd', 'START.cmd', 'CHECK.cmd', 'INSTALL-AI.cmd', 'START-AI.cmd']) {
  const text = await readFile(path.join('deploy/windows', name), 'utf8');
  await writeFile(path.join(stage, name), text.replace(/\r?\n/g, '\r\n'));
}
await cp('deploy/windows/README.md', path.join(stage, 'README.md'));
async function entries(dir) {
  const result = [];
  for (const file of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, file.name);
    if (file.isDirectory()) result.push(...(await entries(full)));
    else
      result.push({
        path: path.relative(stage, full).replaceAll('\\', '/'),
        bytes: (await stat(full)).size,
        sha256: createHash('sha256')
          .update(await readFile(full))
          .digest('hex'),
      });
  }
  return result;
}
await writeFile(
  path.join(stage, 'release-manifest.json'),
  JSON.stringify(
    {
      product: 'CodeCheck',
      target: 'Windows + Node.js 22.12+',
      origin: 'https://server.lionwolfgang.cloud',
      builtAt: new Date().toISOString(),
      files: await entries(stage),
    },
    null,
    2,
  ),
);
const zip = path.join(root, 'outputs', 'CodeCheck-Windows-server.zip');
run('tar.exe', ['-a', '-c', '-f', zip, '-C', stage, '.']);
await cp('deploy/windows/README.md', 'outputs/Windows-서버-설치안내.md');
console.log(JSON.stringify({ zip, staging: stage }, null, 2));
