# CodeCheck / 코드체크

작성한 코드가 요구사항대로 작동하는지, 실제 테스트로 확인하세요.

작은 정적 웹앱의 **요구사항 → 계획 승인 → Chromium 실행 → 근거 확인 → 같은 기준 재검사**를 구현한 MVP입니다. 서버 내부 AI로 사용자 코드의 검사 계획과 실행 결과 해설을 생성할 수 있습니다. 통과/실패는 실행 엔진이 실제 DOM을 관찰해 결정합니다.

## 오늘 작업 전체 보관

[최초 요구사항](docs/ORIGINAL-REQUIREMENTS.md) · [오늘 작업 기록](docs/WORKLOG-2026-09-17.md) · [모델·데이터 다운로드](https://github.com/woohyun5689/-AI/releases/tag/codecheck-2026-09-17)

서비스 소스, 로컬 AI, 학습 자료 및 실제 QLoRA 학습 결과를 함께 정리했습니다. [전체 파일 구성·다운로드·복원 안내](artifacts/README.md)에서 확인하세요. 모델과 데이터 등 대용량 파일은 GitHub 릴리스에 분리합니다. [학습 결과](outputs/AI-1차학습-결과.md)와 [재학습 안내](training/README.md)를 포함합니다.

## 서비스용 AI — Windows

기존 Qwen2.5-Coder 7B 모델을 Ollama로 서버 안에서 실행합니다. 새 모델을 처음부터 학습한 것은 아닙니다. CodeCheck 전용 지시문, 제한된 출력 스키마, 요구사항 연결 검증, 동시 요청 제한과 웹 UI를 구현했습니다. 외부 AI API 키 없이 사용할 수 있습니다.

소스 작업 폴더에서는 의존성·Chromium 설치와 `npm run build` 후 `node deploy/windows/install-ai.mjs`를 실행하고 `node deploy/windows/start.mjs`로 시작합니다. Windows 배포 ZIP은 **INSTALL.cmd → INSTALL-AI.cmd → START.cmd** 순서입니다. AI 런타임과 모델은 최초 실행 시 다운로드하므로 인터넷이 필요합니다. [서버 설치 안내](deploy/windows/README.md)를 참고하세요.

**내 코드 입력 → HTML/CSS/JS 업로드 → 구체적인 요구사항 입력 → 서버 AI로 계획 생성 → 계획 확인·승인 → 실행** 순서로 사용합니다. 완료된 실행에서는 **AI 근거 해설 요청**을 사용할 수 있습니다. 현재 개발 PC에서 실제 모델이 만든 카운터·공백 입력 검사로 결함 코드의 실패와 수정 코드의 통과를 확인했습니다. 이는 제한된 사례의 검증이며 임의 프로젝트 전체에 대한 정확도 보장은 아닙니다.

기본 AI 입력 한도는 요구사항·소스가 포함된 JSON의 UTF-8 16,000바이트, 동시 생성 1개, 요청 시간 제한 180초입니다. 업로드 한도와 AI 분석 한도는 다릅니다. 백엔드/DB/외부 API 실행과 자동 수정은 지원하지 않습니다. 설치 모델 확인은 `/api/health`에서 가능하며 실제 생성 품질은 화면에서 확인해야 합니다. AI 응답 오류는 실행 가능한 예제 계획으로 자동 대체하지 않습니다.

## 빠른 시작

Node.js **22.12 이상**과 npm이 필요합니다. 개발·검사 환경은 Node 24.19.0 / Windows PowerShell이었습니다. 루트 폴더에서 실행합니다.

```sh
npm install
npm run setup:browser
npm run dev
```

브라우저에서 **http://127.0.0.1:3001** 을 엽니다. Express와 Vite를 같은 출처로 제공하므로 별도의 프런트엔드 서버를 시작하지 않습니다. `.env`가 없으면 키 없이 예제 모드가 실행됩니다. Node와 npm을 따로 배포하는 Codex 런타임에서는 npm 명령이 PATH에 없을 수 있습니다. 이 작업 환경에 준비된 로컬 npm을 사용할 때는 `npm` 대신 `node work/npm/package/bin/npm-cli.js` 또는 `./scripts/npm.ps1`을 사용하세요. 이 로컬 npm은 작업용 `work/`에 있으며 소스 ZIP에 포함되지 않습니다.

### Windows PowerShell

```powershell
Copy-Item .env.example .env
npm install
npm run setup:browser
npm run dev
```

PowerShell 실행 정책이 `npm.ps1`을 제한하면 Node 설치에 포함된 **`npm.cmd`**를 사용하세요. 정책을 변경하거나 우회할 필요가 없습니다.

### macOS / Linux

```sh
cp .env.example .env
npm install
npm run setup:browser
npm run dev
```

Linux는 Chromium의 OS 라이브러리와 비루트 샌드박스 지원이 필요합니다. 누락된 경우 관리자가 [Playwright 시스템 의존성 안내](https://playwright.dev/docs/browsers#install-system-dependencies)에 따라 준비해야 합니다. 샌드박스를 끄거나 루트 실행으로 대체하지 않습니다. macOS/Linux 실기기 실행은 이번 Windows 환경에서 검증하지 못했습니다.

### 빌드 및 운영 실행

```sh
npm run build
npm run start
```

`build`는 `dist/web`과 `dist/server`를 생성하고, `start`는 컴파일된 Express 서버가 빌드된 화면과 API를 함께 제공합니다. 현재 디렉터리는 프로젝트 루트여야 합니다. `dev`와 `start`는 같은 포트를 사용하므로 동시에 실행하려면 한쪽의 `PORT`를 바꾸세요. 종료는 Ctrl+C입니다.

| 명령 | 동작 |
|---|---|
| `npm run dev` | Express + Vite 개발 서버 |
| `npm run build` | 프런트엔드 번들 + 서버 TypeScript 컴파일 |
| `npm run start` | 빌드된 서비스 실행 |
| `npm run lint` | ESLint 검사 |
| `npm run typecheck` | 프런트엔드·서버 타입 검사 |
| `npm run test` | Vitest 단위·API 통합·실제 브라우저 엔진 검사 |
| `npm run test:e2e` | 별도 3101 포트에서 Playwright 화면 E2E |
| `npm run setup:browser` | 고정 Playwright 버전에 맞는 Chromium 설치 |
| `npm run setup:runner` | Docker 이미지 빌드 + 동일 제한 조건의 샌드박스 실행 점검 |

테스트용 포트 3101을 비워 두세요. E2E 저장소는 `work/e2e-data`이고 테스트 스크린샷도 `work/`에 저장합니다. 네트워크 호출을 흉내 낸 AI 테스트는 실제 OpenAI API 호출 성공을 의미하지 않습니다.

## 메모장 시연

1. **예제로 시작** → 메모장 내장 버그 버전을 엽니다.
2. **예제 계획 불러오기** → 각 검사 카드를 펼쳐 입력값·전제·명시적 assertion을 확인합니다.
3. **입력·전제조건·기대 결과를 확인하고 승인합니다** 체크박스를 선택합니다.
4. **승인한 계획 실행**을 누릅니다. 최초 Chromium 시작에 약간의 시간이 걸릴 수 있습니다.
5. 저장 검사는 통과, 새로고침 후 유지 검사는 실패, 빈 문자열·공백 검사는 통과합니다. 실패 카드에서 실제값, 단계 기록, 실행 전·새로고침 직전·실행 후 이미지를 확인합니다.
6. **내장 수정본 불러오기** → 파일별 diff를 확인합니다. 이것은 준비된 수정 예시이며 AI가 방금 고친 코드가 아닙니다. 원본은 보존됩니다.
7. 기존 계획 승인 상태를 유지한 채 **승인한 계획 실행**을 누릅니다. 세 검사가 통과해야 합니다.
8. **수정 전후 비교**에서 두 실행을 선택합니다. 같은 `planHash`와 요구사항 버전일 때 새로고침 검사가 **해결된 실패**로 표시됩니다.

장바구니와 입력 폼에도 버그·수정 버전과 동일 검사 계획이 있습니다. 결과를 예제 이름이나 버전으로 결정하지 않습니다. 정상 수정본에서 허위 실패를 생성하지 않습니다.

## 지원하는 입력과 계획

- 진입점 `index.html`, 프로젝트 내부 상대 경로의 `.html`, `.css`, `.js` 텍스트. UTF-8만 지원합니다.
- 여러 파일 가져오기, 붙여넣기, 로컬 번들의 CodeMirror 편집, 파일 추가·삭제. 입력 제한은 기본 20파일 / 코드 합계 1 MiB입니다.
- 경로 정규화, 대소문자 중복, Windows 예약 파일명, 경로 탈출, 확장자, 잘못된 UTF-8, 크기를 서버에서 재검사합니다. 보수적인 파일명 문자 집합을 사용하며 공백·점이 여러 개 있는 파일명 등은 지원하지 않습니다.
- 코드는 수동 **리비전 저장**으로 불변 스냅샷을 만듭니다. 변경 표시를 제공하고, 실행 중인 스냅샷은 편집에 영향받지 않습니다. 저장 시 Acorn으로 JS와 인라인 script 구문을 확인하며 업로드된 설정이나 설치 스크립트를 실행하지 않습니다.
- 계획의 요구사항에는 고유 ID, 원문 근거, 해석, 지원 상태, 질문을 저장합니다. 모든 원문 줄의 대응 관계와 검사 ID를 재검사합니다.
- 전제조건은 이번 엔진에서 실제 보장할 수 있는 `fresh_context` 하나만 지원합니다. DB 시드·로그인 상태 등 임의의 전제조건은 승인 가능한 척 하지 않습니다.
- JSON 편집에서 계획을 수정하면 새 계획·새 해시·미승인 상태가 됩니다. 요구사항을 변경해도 기존 계획 승인을 사용할 수 없습니다.
- 모델이 만들어 낸 JavaScript, `evaluate`, `eval`, 셸 명령은 검사 계획으로 실행하지 않습니다. 허용 명령은 `shared/schema.ts`에 고정되어 있습니다.
- CSS는 단순 태그·ID·class·속성·자식/후손 조합만 지원합니다. role/name, label, testId를 우선 사용하세요. HTML에서 확인하지 못한 선택자는 확인 안내를 표시합니다. 동적으로 만들어지는 목록 항목도 이 안내가 나올 수 있습니다.
- 검사별 새 컨텍스트를 사용하고, 같은 검사 안의 reload에서 저장소를 유지합니다. 앱은 임시 로컬 HTTP 출처로만 제공합니다.

**지원하지 않음:** ZIP, 바이너리, SVG/이미지 파일 업로드, Git 복제, 임의 URL, 사용자 패키지 설치, npm 빌드, 백엔드·DB·외부 API·로그인 연동. React 소스, Python, C++, Unity 전체 검사와 자동 수정은 확장 항목입니다.

## AI 모드와 코드 실행 모드는 독립적입니다

| 설정 | 기본값 / 동작 |
|---|---|
| `AI_MODE` | `demo`: 준비된 예제 계획. `local`: 서버 Ollama 모델 사용. `live`: 사용자가 요청할 때 Responses API 사용 |
| `OPENAI_API_KEY` | `live` 모드에서 필요. `local` 모드는 외부 키 없이 동작. 서버 환경변수에서만 읽음 |
| `OPENAI_MODEL` | `live` 모드에서 필요. 로컬 모델 이름은 `LOCAL_AI_MODEL`로 설정 |
| `APP_MODE` | `local`: 루프백 바인딩. `public`: 공개 출처 검증 |
| `CUSTOM_EXECUTION_MODE` | `browser`: Windows + Node.js, Chromium 샌드박스. `docker`: 별도 컨테이너 실행 |
| `ALLOW_CUSTOM_EXECUTION` | `false`: 사용자 코드 실행 차단. `true`: 선택한 실행 환경 점검 성공 시 활성화 |
| `HOST`, `PORT` | `127.0.0.1`, `3001` |
| `DATA_DIR` | `./.data`: 공개 경로 밖의 비공개 저장소. `web`, `public`, `dist/web` 내부는 금지 |
| `MAX_FILES`, `MAX_CODE_BYTES` | `20`, `1048576`. 기본 상한 내에서 더 낮게 설정 가능 |
| `MAX_AI_CALLS` | 세션당 최대 10회. 실패한 요청도 계산 |
| `MAX_AI_INPUT_CHARS` | AI 요청 데이터 최대 60,000자 |
| `PUBLIC_ORIGIN` | 공개 HTTPS 원본 출처. 미설정 시 HOST·PORT의 HTTP 출처 |

### 외부 API 연결 (`live` 모드)

`.env`에 `AI_MODE=live`, 서버용 키, 해당 계정에서 사용 가능한 **Responses API 및 Structured Outputs 지원 모델**을 직접 설정하고 서버를 재시작합니다. 모델 이름을 추측하거나 존재하지 않는 기본값을 넣지 않습니다.

사용자는 전송 동의 내용을 확인한 뒤 **AI 분석** 또는 **AI 근거 해설 요청**을 누릅니다. 요청 시점의 필요한 코드·요구사항·실행 근거를 JSON 데이터로 보냅니다. 키는 브라우저·로그·runner에 전달하지 않습니다. `store:false`, 호출당 30초 제한, 출력 토큰 상한, 자동 재시도 0회입니다. 소스 주석·HTML 문자열·로그는 권한 없는 데이터로 취급합니다.

공식 OpenAI SDK의 Responses API + `zodTextFormat`을 사용하며, 반환 JSON을 다시 Zod와 의미 규칙으로 검사합니다. 거절, 응답 잘림, 잘못된 JSON, 인증/권한, 모델 오류, 요청 한도, 타임아웃, 연결 오류를 구분합니다. 파일·줄 번호·검사 ID가 검증되지 않은 AI 참조는 거부하거나 생략합니다. AI 해설은 추정이고 검사 판정을 변경할 수 없습니다.

키가 없어도 내장 계획·실제 브라우저 실행·정적 구문 분석은 사용할 수 있습니다. 새로운 요구사항에 예제 계획을 요청하면 “해석하지 않음 / 확인 질문 / 검사 없음”을 표시합니다. 수동 JSON으로 명시적인 계획을 작성할 수도 있습니다. 실제 AI 연결이 준비되었다는 설정 표시는 API 호출 성공을 보장하지 않습니다.

**이번 작업에서 실제 유료 API는 호출하지 않았습니다.** SDK 통합과 오류 처리는 모의 HTTP 응답 테스트로 검증했습니다. 모델의 실제 의미 해석 품질은 키·모델을 설정한 환경에서 별도 검증해야 합니다.

## 격리 실행

### 내장 예제

서버가 가진 파일의 정확한 `codeHash`와 요청 리비전 파일의 해시가 일치할 때만 내장 예제로 분류합니다. `demoId`만으로 신뢰하지 않습니다. 실행 시 서버 원본을 다시 가져옵니다. 편집하거나 AI가 생성한 코드는 새로운 외부 코드로 취급합니다.

내장 예제는 비밀정보를 제거한 환경변수 목록으로 별도 Node 프로세스에서 Chromium을 실행합니다. 브라우저 샌드박스는 켠 상태입니다. Linux에서 샌드박스를 시작할 수 없으면 실행하지 못함으로 남깁니다.

### 사용자 코드

**Windows + Node.js 경로:** `.env`에 `ALLOW_CUSTOM_EXECUTION=true`, `CUSTOM_EXECUTION_MODE=browser`를 설정하면 공개 모드에서도 업로드한 HTML·CSS·브라우저 JavaScript를 실행합니다. 서버가 실제 Chromium 샌드박스를 점검한 후 기능을 활성화합니다. 코드 파일을 정적 HTTP 응답으로 제공하며 사용자 소스를 Node.js 프로그램으로 실행하지 않습니다. 매 실행 별도 작업 프로세스와 브라우저, 매 검사 새 컨텍스트를 사용합니다. CPU·메모리에 대한 컨테이너 쿼터나 VM 수준의 OS 격리는 이 모드에 없습니다. 실행 시간·동시 작업 수·입출력 크기를 제한하며 일반 전용 Windows 계정으로 운영하세요.

화면에서 **내 코드 입력 → HTML/CSS/JS 업로드 → 요구사항 입력 → 계획 JSON 입력 → 계획 저장 → 승인 → 실행**으로 진행합니다. `deploy/windows/user-code-example`에 일반 사용자 카운터와 수동 계획을 제공합니다. 외부 CDN·API, 서버 코드 및 패키지 설치는 지원하지 않습니다. 실제 AI 설정이 없을 때에는 새 요구사항에 맞는 계획을 직접 입력해야 합니다.

**선택 가능한 Docker 경로 (`CUSTOM_EXECUTION_MODE=docker`):**

1. 로컬 머신에 Docker Desktop(Linux 컨테이너) 또는 Linux Docker 엔진을 준비합니다.
2. `npm run setup:runner`로 고정 이미지와 runner를 빌드하고 점검합니다.
3. Linux 호스트/VM에서 비루트 Chromium의 사용자 네임스페이스와 Docker 기본 seccomp 조건으로 샌드박스 시작이 가능해야 합니다.
4. 점검 성공 후에만 `.env`에 `CUSTOM_EXECUTION_MODE=docker`, `ALLOW_CUSTOM_EXECUTION=true`를 설정하고 서버를 재시작합니다. 공개 모드에서도 이 설정을 사용할 수 있습니다.
5. 화면에서 사용자 코드 실행 가능 여부를 확인합니다. 소스를 저장하고 계획을 작성·승인해 실행합니다.

이미지: `codecheck-runner:0.1.0`, 베이스 `mcr.microsoft.com/playwright:v1.63.0-noble`. 컨테이너 실행은 `--network none`, 비루트 UID/GID 1000, 모든 capability 제거, `no-new-privileges`, 읽기 전용 루트, CPU 1개, 메모리 768 MiB, PID 128개, 제한된 tmpfs/shm을 사용합니다. 호스트에는 작업 입력 JSON 디렉터리 하나만 읽기 전용으로 마운트합니다. 출력은 컨테이너의 임시 영역과 크기가 제한된 JSONL 파이프를 거쳐 호스트의 작업별 증거 폴더에 저장합니다. Docker 소켓·호스트 홈·소스 저장소·API 키를 마운트하지 않습니다.

Docker 모드에서는 Docker가 없거나 이미지·샌드박스 점검에 실패하면 사용자 코드 실행을 차단합니다. browser 모드로 자동 대체하지 않습니다. `--no-sandbox`, `--privileged`, `SYS_ADMIN`을 추가하지 않습니다. 환경에 따라 기본 seccomp/사용자 네임스페이스 제한으로 이 Docker 설정이 실행되지 않을 수 있습니다.

**이번 환경에는 Docker가 없어 Docker 이미지 실행은 미검증입니다.** Windows browser 모드는 별도의 실제 사용자 코드 API·브라우저 검수로 확인합니다. Docker 사용 자체가 완전한 격리를 보증하지 않습니다.

### 한도와 판정

한 실행 최대 10검사, 검사당 20단계, 단계 5초, 검사 30초, 전체 120초입니다. 동시 실행은 1개, 대기열 포함 최대 10개입니다. 세션당 리비전 60개, 계획/실행 각 100개를 제한합니다. 스크린샷 한 장 2 MiB, runner 전체 파이프 출력 48 MiB 상한입니다.

취소/타임아웃 시 프로세스 트리 또는 Docker 컨테이너를 종료하고 입력 디렉터리를 제거합니다. 완료한 검사는 근거와 함께 남고, 나머지는 미실행으로 표시됩니다. 서버 정상 종료도 활성 작업을 취소합니다. 비정상 강제 종료 후 기록은 재시작 시 중단으로 전환하며, OS/컨테이너 수준의 고아 프로세스 정리는 운영자의 모니터링이 필요합니다.

- **passed:** 승인한 모든 단계와 최소 1개 assertion을 실제 확인.
- **failed:** 승인한 기대값과 관찰값이 다름. 명시적인 존재/부재 assertion도 포함.
- **inconclusive:** 대상 탐색·다중 일치·전제·환경·검사 오류. 이를 곧바로 앱 버그로 세지 않음.
- **not_run:** 권한·환경·취소·한도·연결된 검사 없음으로 미실행.

팝업, 다운로드, 서비스 워커, WebSocket 및 해당 앱의 내부 출처 밖 HTTP 요청을 제한합니다. browser 모드의 요청 제어는 OS 방화벽 수준의 완전한 네트워크 격리가 아닙니다. 결과의 코드·로그·AI 해설은 텍스트로 표시하고 HTML 미리보기를 관리 페이지에 삽입하지 않습니다.

## 저장·삭제·보고서

256비트 세션 토큰을 HttpOnly/SameSite=Strict 쿠키에 두고 토큰의 SHA-256으로 비공개 폴더를 나눕니다. 결과·보고서·이미지 API는 세션 소유권을 확인합니다. HTTPS 공개 출처에서는 Secure 쿠키를 사용합니다. 임의 ID만 알아도 다른 세션의 데이터를 읽을 수 없습니다.

JSON은 저장 계층(`server/storage.ts`)을 통해 원자적으로 교체합니다. Windows 파일 잠금에 한정해 짧은 유한 재시도를 합니다. 원문 코드, 요구사항, 계획, 실행 로그와 이미지가 서버 디스크에 **평문**으로 저장되므로 OS 사용자 권한과 디스크 보호가 필요합니다. 애플리케이션 사용자 계정 기능은 없습니다.

기본 세션 생성 후 24시간 보관합니다. 서버 시작/15분 간격 정리, 만료 세션 접근 시 삭제를 수행합니다. **데이터 삭제**는 현재 실행을 취소하고 해당 세션의 모든 스냅샷·증거를 지웁니다. 삭제 도중 진행 중이던 AI 요청도 나중에 해당 세션을 다시 저장할 수 없습니다. 서버가 꺼져 있을 때 예약 정리는 실행되지 않고 다음 시작 때 정리됩니다.

JSON/Markdown 다운로드에는 해당 실행의 해시·버전·계획·결과·기대/실제값·로그·정적 분석을 포함합니다. 원문 코드 포함은 기본 해제입니다. 단, 코드 없이 내려받아도 요구사항·입력값·콘솔 텍스트에 민감정보가 있을 수 있습니다. 이미지는 세션 API로 별도 열 수 있고 보고서에는 증거 파일명이 기록됩니다. 이미지까지 포함한 완전한 오프라인 보고서 ZIP은 이번 MVP에 없습니다.

## 공개 배포 구조

**이 저장소에는 소스와 AI 학습 보관본을 업로드했습니다. 실제 운영 서버로의 자동 배포, 결제, 키 등록은 수행하지 않았습니다.** 공개 배포는 별도 운영 결정입니다.

프런트엔드 정적 호스팅만으로 전체 서비스가 동작하지 않습니다. Node/Express API 서버, Chromium이 가능한 비루트 실행 서버, 비공개 디스크, 프로세스 관리가 필요합니다. 같은 출처의 HTTPS 리버스 프록시 뒤에서 빌드된 `npm run start`를 실행하세요.

```dotenv
APP_MODE=public
ALLOW_CUSTOM_EXECUTION=false
HOST=127.0.0.1
PORT=3001
PUBLIC_ORIGIN=https://your-codecheck.example
AI_MODE=demo
```

리버스 프록시는 공개 Host를 유지하거나 설정된 로컬 Host로 전달하고, 요청 크기·시간 제한·접근 로그의 민감정보 제거를 설정해야 합니다. API는 출처, Host, Fetch Metadata와 사용자 정의 요청 헤더를 검증하며 기본 분당 IP당 180요청 제한을 적용합니다. 신뢰 프록시를 무조건 허용하지 않으므로 프록시 뒤에서는 요청 제한이 프록시 IP 단위일 수 있습니다. 다중 인스턴스/공유 큐/분산 저장소는 구현하지 않았습니다.

공개 모드에서도 `ALLOW_CUSTOM_EXECUTION=true` 및 선택한 실행 환경 점검 성공 시 사용자 코드·편집본·AI 패치를 실행할 수 있습니다. 설정이 false이거나 점검에 실패하면 차단합니다. 개발 서버는 배포하지 마세요. 개발 시 Vite의 비공개 폴더 및 `.env` 접근을 추가 차단하며, React 개발 프리앰블 때문에 개발 화면만 inline script를 허용합니다. 빌드 실행 화면은 `script-src 'self'`입니다.

## 코드 구조와 구현 선택

```text
web/        한국어 UI, CodeMirror, 리비전·계획·결과·비교
shared/     Zod 계약, 데이터 타입, 상태, 동일 기준 비교
server/     API, AI provider, 작업 큐, 저장, 보고서, 검증
runner/     명령 해석기, 별도 프로세스 worker, Dockerfile
samples/    메모장·장바구니·폼의 원본/수정본과 고정 계획
tests/      단위, 모의 AI HTTP, 실제 엔진, API, E2E
scripts/    Docker 준비, 이 환경의 npm 실행 보조
```

계획은 ID가 있는 불변 레코드입니다. 새 편집은 새 계획을 만들고 기존 승인 기록은 보존합니다. `planHash`는 키를 정렬한 표준화 JSON에서 계산합니다. `codeHash`는 경로순 파일 목록에서 계산하고, 요구사항 버전은 원문 해시입니다. 비교에서는 계획 해시와 요구사항 버전을 모두 검사합니다. 실패 검사를 빼거나 기대값을 바꾸면 다른 기준이 되어 기존 결과와 비교할 수 없습니다.

로그인·결제·협업·자동 코드 수정은 구현하지 않았습니다. AI 수정 패치의 생성/충돌 검증/적용 UI도 없으며 자동 수정 완료로 표시하지 않습니다. 사용자는 코드를 직접 편집해 새 리비전을 만들 수 있고, 실행 환경 점검을 통과하면 공개 또는 로컬 환경에서 원래 승인한 계획으로 재검사할 수 있습니다.

의존성은 개발 환경과 현재 레지스트리를 확인하여 호환 버전을 설치했고 `package-lock.json`과 직접 의존성의 정확한 버전을 고정했습니다. 주요 버전: React 19.3.0, Vite 8.3.0, TypeScript 6.0.3, Express 5.2.1, Zod 4.6.5, Playwright 1.63.0, OpenAI SDK 7.17.0, Tailwind 4.3.3, Vitest 5.0.1. TypeScript는 관련 도구의 호환 설치 결과를 사용했습니다.

## 공식 참고 자료

- [OpenAI Structured Outputs / Responses](https://developers.openai.com/api/docs/guides/structured-outputs): 서버 SDK의 JSON Schema 연결 방식.
- [Playwright Docker](https://playwright.dev/docs/docker): 버전 일치, 비루트 실행과 브라우저 샌드박스 조건. 이 이미지 자체가 임의 코드의 안전한 실행을 보증하지 않습니다.
- [Vite 시작 안내](https://vite.dev/guide/) 및 [개발 서버 파일 접근/WS 설정](https://vite.dev/config/server-options).
- [Tailwind Vite 통합](https://tailwindcss.com/docs/installation/using-vite).

실제 수행한 명령, 인수 결과, 환경상 미검증 범위는 배포물이 함께 제공하는 `검증-보고서.md`를 확인하세요.
