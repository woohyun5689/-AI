import { copyFile, mkdir } from 'node:fs/promises';
import { constants } from 'node:fs';
import { fileURLToPath } from 'node:url';
process.chdir(fileURLToPath(new URL('../../', import.meta.url)));
try {
  await copyFile('deploy/windows/server.env.example', '.env', constants.COPYFILE_EXCL);
  console.log('Created .env for https://server.lionwolfgang.cloud');
} catch (error) {
  if (error.code !== 'EEXIST') throw error;
  console.log('Preserved existing .env.');
}
await mkdir('.data', { recursive: true });
await mkdir('logs', { recursive: true });
