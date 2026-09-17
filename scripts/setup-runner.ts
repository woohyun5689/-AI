import { spawnSync } from 'node:child_process';
import { dockerArgs, imageTag } from '../server/adapters.js';
const run = (command: string, args: string[]) =>
  spawnSync(command, args, { stdio: 'inherit', windowsHide: true });
if (run('docker', ['info', '--format', '{{.OSType}}']).status !== 0) {
  console.error(
    'Docker가 없습니다. Docker Desktop/Linux 엔진을 준비하세요. 사용자 코드는 실행하지 않습니다.',
  );
  process.exit(1);
}
if (
  run(process.execPath, ['node_modules/typescript/bin/tsc', '-p', 'tsconfig.server.json'])
    .status !== 0
)
  process.exit(1);
if (run('docker', ['build', '-f', 'runner/Dockerfile', '-t', imageTag, '.']).status !== 0)
  process.exit(1);
const probe = run('docker', dockerArgs('codecheck-setup-probe'));
run('docker', ['rm', '-f', 'codecheck-setup-probe']);
if (probe.status !== 0) {
  console.error(
    '브라우저 샌드박스 검증 실패: 권한을 낮추거나 샌드박스를 끄지 않습니다. 해당 환경에서 사용자 코드 실행은 차단됩니다.',
  );
  process.exit(1);
}
console.log(
  '격리 실행 이미지 준비 완료. CUSTOM_EXECUTION_MODE=docker, ALLOW_CUSTOM_EXECUTION=true를 설정하세요.',
);
