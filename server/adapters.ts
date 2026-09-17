import { spawn, execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { access } from 'node:fs/promises';
import { chromium } from 'playwright';
import { config } from './config.js';
export const imageTag = 'codecheck-runner:0.1.0';
export function hostEnvironment() {
  const allowed = [
    'PATH',
    'Path',
    'SystemRoot',
    'SYSTEMROOT',
    'WINDIR',
    'TEMP',
    'TMP',
    'LOCALAPPDATA',
    'PLAYWRIGHT_BROWSERS_PATH',
  ];
  return Object.fromEntries(
    allowed.filter((k) => process.env[k] !== undefined).map((k) => [k, process.env[k]]),
  );
}
export function dockerArgs(name: string, inputDir?: string) {
  return [
    'run',
    '--rm',
    '--init',
    '--name',
    name,
    '--network',
    'none',
    '--user',
    '1000:1000',
    '--cap-drop',
    'ALL',
    '--security-opt',
    'no-new-privileges:true',
    '--read-only',
    '--cpus',
    '1',
    '--memory',
    '768m',
    '--memory-swap',
    '768m',
    '--pids-limit',
    '128',
    '--shm-size',
    '256m',
    '--tmpfs',
    '/tmp:rw,noexec,nosuid,size=256m,mode=1777',
    '--ulimit',
    'nofile=1024:1024',
    '--log-driver',
    'none',
    ...(inputDir ? ['--mount', `type=bind,src=${inputDir},dst=/input,readonly`] : []),
    imageTag,
    inputDir ? '/input/job.json' : '--probe',
  ];
}
function exec(command: string, args: string[], timeout = 20000) {
  return new Promise<string>((resolve, reject) =>
    execFile(
      command,
      args,
      { timeout, windowsHide: true, env: hostEnvironment(), maxBuffer: 1024 * 1024 },
      (err, stdout) => (err ? reject(err) : resolve(stdout)),
    ),
  );
}
export async function executionAvailability() {
  let browser = false;
  try {
    await access(chromium.executablePath());
    browser = true;
  } catch {
    /* Explicitly unavailable. */
  }
  let docker = false;
  let custom = false;
  let customReason = '서버 설정에서 사용자 코드 실행이 비활성화되어 있습니다.';
  if (config.customEnabled && config.CUSTOM_EXECUTION_MODE === 'browser') {
    try {
      // Probe the same controlled worker and filtered environment used by actual jobs.
      const compiled = import.meta.url.endsWith('.js');
      const worker = fileURLToPath(
        new URL('../runner/worker.' + (compiled ? 'js' : 'ts'), import.meta.url),
      );
      const ready = await exec(process.execPath, [
        ...(compiled ? [] : ['--import', 'tsx']),
        worker,
        '--probe',
      ]);
      custom = ready.trim() === 'sandbox-ready';
      browser = custom;
      customReason = custom
        ? 'HTML·CSS·JavaScript 사용자 코드 실행 가능 · Chromium 샌드박스'
        : 'Chromium 샌드박스 점검 실패. 서버에서 CHECK.cmd를 실행하세요.';
    } catch {
      customReason = 'Chromium 실행 점검 실패. 브라우저 설치와 실행 계정 권한을 확인하세요.';
    }
  }
  if (config.customEnabled && config.CUSTOM_EXECUTION_MODE === 'docker') {
    const name = 'codecheck-probe-' + Date.now();
    try {
      await exec('docker', ['info', '--format', '{{.OSType}}']);
      const ready = await exec('docker', dockerArgs(name));
      docker = ready.includes('sandbox-ready');
      custom = docker;
      customReason = docker ? 'Docker 격리 환경 사용 가능' : '샌드박스 검증 실패';
    } catch {
      customReason =
        'Docker 미설치·이미지 미준비 또는 샌드박스 검증 실패. 호스트 실행으로 대체하지 않습니다.';
    } finally {
      await exec('docker', ['rm', '-f', name], 5000).catch(() => {});
    }
  }
  return { browser, docker, custom, customReason };
}
export function launchWorker(kind: 'builtin' | 'browser' | 'docker', inputDir: string, id: string) {
  const worker = fileURLToPath(new URL('../runner/worker.js', import.meta.url));
  const compiled = import.meta.url.endsWith('.js');
  const child =
    kind === 'docker'
      ? spawn('docker', dockerArgs('codecheck-' + id, inputDir), {
          windowsHide: true,
          env: hostEnvironment(),
          stdio: ['ignore', 'pipe', 'pipe'],
        })
      : spawn(
          process.execPath,
          [
            ...(compiled ? [] : ['--import', 'tsx']),
            compiled ? worker : worker.replace(/\.js$/, '.ts'),
            path.join(inputDir, 'job.json'),
          ],
          {
            windowsHide: true,
            env: hostEnvironment(),
            stdio: ['ignore', 'pipe', 'pipe'],
            detached: process.platform !== 'win32',
          },
        );
  const kill = async () => {
    if (kind === 'docker')
      await exec('docker', ['rm', '-f', 'codecheck-' + id], 5000).catch(() => {});
    if (child.pid && child.exitCode === null) {
      if (process.platform === 'win32')
        await exec('taskkill', ['/PID', String(child.pid), '/T', '/F'], 5000).catch(() => {});
      else {
        try {
          process.kill(-child.pid, 'SIGKILL');
        } catch {
          child.kill('SIGKILL');
        }
      }
    }
  };
  return { child, kill };
}
