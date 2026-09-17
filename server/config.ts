import 'dotenv/config';
import path from 'node:path';
import { z } from 'zod';
import { normalizeOrigin } from '../shared/origin.js';
const env = z
  .object({
    AI_MODE: z.enum(['demo', 'live', 'local']).default('demo'),
    LOCAL_AI_URL: z.string().default('http://127.0.0.1:11434'),
    LOCAL_AI_MODEL: z.string().min(1).default('qwen2.5-coder:7b'),
    LOCAL_AI_TIMEOUT_MS: z.coerce.number().int().min(1000).max(300000).default(180000),
    LOCAL_AI_MAX_INPUT_BYTES: z.coerce.number().int().min(1000).max(32000).default(16000),
    APP_MODE: z.enum(['local', 'public']).default('local'),
    ALLOW_CUSTOM_EXECUTION: z.enum(['true', 'false']).default('false'),
    CUSTOM_EXECUTION_MODE: z.enum(['browser', 'docker']).default('browser'),
    HOST: z.string().default('127.0.0.1'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3001),
    DATA_DIR: z.string().default('./.data'),
    MAX_FILES: z.coerce.number().int().min(1).max(20).default(20),
    MAX_CODE_BYTES: z.coerce.number().int().min(1000).max(1048576).default(1048576),
    MAX_AI_CALLS: z.coerce.number().int().min(1).max(100).default(10),
    MAX_AI_INPUT_CHARS: z.coerce.number().int().min(1000).max(120000).default(60000),
    PUBLIC_ORIGIN: z.string().default(''),
  })
  .parse(process.env);
if (env.APP_MODE === 'local' && !['127.0.0.1', 'localhost', '::1'].includes(env.HOST))
  throw new Error('로컬 모드는 루프백 주소에만 바인딩할 수 있습니다.');
const dataDir = path.resolve(env.DATA_DIR);
for (const publicDir of ['dist/web', 'public', 'web']) {
  const relative = path.relative(path.resolve(publicDir), dataDir);
  if (!relative || (!relative.startsWith('..') && !path.isAbsolute(relative)))
    throw new Error('DATA_DIR은 웹 공개 디렉터리 밖의 비공개 폴더여야 합니다.');
}
export const config = {
  ...env,
  DATA_DIR: dataDir,
  origin: normalizeOrigin(env.PUBLIC_ORIGIN || `http://${env.HOST}:${env.PORT}`),
  customEnabled: env.ALLOW_CUSTOM_EXECUTION === 'true',
};
