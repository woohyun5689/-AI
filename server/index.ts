import express from 'express';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { config } from './config.js';
import { createApp } from './app.js';
const instance = await createApp();
if (import.meta.url.endsWith('.ts')) {
  const { createServer } = await import('vite');
  const vite = await createServer({
    server: {
      middlewareMode: true,
      ws: { host: '127.0.0.1', ...(process.env.VITE_TEST_MODE === 'true' ? { port: 24679 } : {}) },
      fs: {
        strict: true,
        allow: [process.cwd()],
        deny: [
          '**/.env*',
          '**/*.{crt,pem,key}',
          '**/.git/**',
          '**/.data/**',
          '**/work/**',
          '**/.local-ai/**',
          config.DATA_DIR.replaceAll('\\', '/') + '/**',
        ],
      },
    },
    appType: 'spa',
  });
  instance.app.use(vite.middlewares);
} else {
  const root = path.resolve('dist/web');
  if (!existsSync(root)) throw new Error('npm run build를 먼저 실행하세요.');
  instance.app.use(express.static(root));
  instance.app.get('/{*path}', (_req, res) => res.sendFile(path.join(root, 'index.html')));
}
const server = instance.app.listen(config.PORT, config.HOST, () =>
  console.log(`CodeCheck: ${config.origin} · ${config.APP_MODE} · AI ${config.AI_MODE}`),
);
let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  await instance.close();
  server.closeAllConnections();
  server.close(() => process.exit(0));
}
process.on('SIGINT', () => void stop());
process.on('SIGTERM', () => void stop());
