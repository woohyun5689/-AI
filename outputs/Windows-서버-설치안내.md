# CodeCheck Windows 서버 설치

접속 주소: **https://server.lionwolfgang.cloud/**

이 패키지는 빌드가 완료된 Node.js 앱입니다. 서버에서 소스를 다시 빌드할 필요가 없습니다. Node.js 22.12 이상과 npm, 최초 설치 시 인터넷 연결이 필요합니다. 서버 운영체제가 포함된 Playwright Chromium 실행을 지원해야 하며, 설치 마지막 단계에서 실제 브라우저를 열어 확인합니다.

## 1. 설치와 실행

1. `CodeCheck-Windows-server.zip`을 서버의 `C:\Apps\CodeCheck` 같은 전용 폴더에 풉니다. `INSTALL.cmd`가 그 폴더 바로 아래에 있어야 합니다. **IIS에서 정적 파일로 공개하는 폴더에 앱을 넣지 마세요.**
2. `INSTALL.cmd`를 실행합니다. npm 잠금 파일에 맞춰 실행 의존성을 설치하고, `.env`를 만들고, Chromium을 `.browsers`에 설치하고 실행 점검을 합니다. 기존 `.env`는 덮어쓰지 않습니다.
3. 서비스용 AI를 사용하려면 `INSTALL-AI.cmd`를 실행합니다. AI 엔진과 모델을 다운로드하고 `.env`를 `AI_MODE=local`로 바꿉니다. 이후 `START.cmd`를 실행하면 내부 AI와 웹 앱이 함께 시작됩니다. 내부 앱 주소는 `http://127.0.0.1:3001`입니다.
4. 서버에서 `CHECK.cmd`를 실행합니다. 설정·데이터 쓰기·Chromium·내부 API 검사가 모두 `[OK]`인지 확인합니다.
5. 아래 HTTPS 프록시 설정을 적용한 뒤 실제 도메인으로 접속합니다. 기본 설정의 세션 쿠키는 HTTPS 전용이므로 전체 기능 확인은 실제 HTTPS 도메인에서 합니다.

기본 `.env` 주요 값:

```dotenv
NODE_ENV=production
APP_MODE=public
HOST=127.0.0.1
PORT=3001
PUBLIC_ORIGIN=https://server.lionwolfgang.cloud
DATA_DIR=./.data
PLAYWRIGHT_BROWSERS_PATH=./.browsers
AI_MODE=demo
ALLOW_CUSTOM_EXECUTION=true
CUSTOM_EXECUTION_MODE=browser
```

공개 주소의 마지막 `/`는 허용하지만 하위 경로는 지원하지 않습니다. 설정을 바꾸면 앱을 재시작하세요. `PORT`를 바꾸면 프록시의 대상 포트도 바꾸세요. 설치 중 오류가 나면 창에 표시된 오류를 해결한 다음 다시 설치할 수 있습니다. Node.js와 npm을 설치한 직후에는 명령 창을 새로 열어야 PATH 변경이 적용됩니다.

## 2. 도메인과 HTTPS 연결

요청 흐름은 `사용자 → HTTPS 프록시 :443 → 127.0.0.1:3001 → CodeCheck`입니다. DNS, 인증서 및 프록시 설정은 실제 서버 관리 화면에서 적용해야 합니다. 이 패키지는 이를 자동 변경하지 않습니다.

이미 HTTPS 프록시를 쓰고 있다면 `server.lionwolfgang.cloud`의 사이트 루트 `/` 전체를 `http://127.0.0.1:3001`로 전달하세요. 쿼리 문자열·요청 본문·쿠키·Origin 헤더를 유지하고, Host는 원래 도메인 또는 내부 `127.0.0.1:3001`을 사용하세요. 이 대상 주소는 프록시와 앱이 같은 서버에 있을 때의 설정입니다.

AI 응답은 최초 모델 로딩을 포함할 수 있으므로 HTTPS 프록시의 요청 제한 시간을 앱의 AI 제한(기본 180초)보다 길게, 예를 들어 300초로 설정하세요. 프록시에서 먼저 연결을 끊으면 모델이 실행 중이어도 화면에는 연결 오류가 표시될 수 있습니다.

IIS를 사용할 경우:

1. IIS에 URL Rewrite와 Application Request Routing(ARR)을 설치합니다. 서버의 Application Request Routing Cache → Server Proxy Settings에서 **Enable proxy**를 켭니다.
2. 별도 사이트 폴더 `C:\inetpub\CodeCheckProxy`를 만들고, 패키지의 `deploy\windows\iis\web.config`만 복사합니다. 기존 사이트가 있다면 해당 규칙을 검토해 병합하세요.
3. IIS 사이트의 물리 경로를 이 프록시 폴더로 설정합니다. `server.lionwolfgang.cloud` 호스트 이름, HTTPS 443 바인딩과 해당 도메인의 유효한 인증서를 설정합니다.
4. DNS가 이 서버 또는 사용 중인 프록시를 가리키는지 확인하고 필요한 443 접근을 허용합니다. Node.js의 3001 포트는 루프백에만 열리므로 외부에 개방할 필요가 없습니다.
5. Node.js 앱을 실행한 상태로 https://server.lionwolfgang.cloud/ 에 접속합니다. `/api/health`가 JSON으로 응답하는지 확인하고, 화면의 내장 메모 예제로 계획 생성 → 승인 → 검수 실행을 확인합니다.

IIS 상세 설정: [Microsoft 공식 역방향 프록시 안내](https://learn.microsoft.com/en-us/iis/extensions/url-rewrite-module/reverse-proxy-with-url-rewrite-v2-and-application-request-routing).

## 3. Windows 재부팅 후 자동 시작

수동 실행을 확인한 다음 **대상 서버에서** 아래 명령을 실행합니다. 계정 이름은 실제 전용 실행 계정으로 바꾸세요.

```powershell
cd C:\Apps\CodeCheck
node deploy/windows/make-task.mjs --user "SERVER\codecheck"
```

생성되는 `CodeCheck-task.xml`은 설정 파일일 뿐 자동으로 등록되지 않습니다. Windows 작업 스케줄러에서 작업 가져오기로 등록하고 해당 계정의 암호를 입력합니다. 관리자 계정이나 SYSTEM 대신 일반 전용 계정을 사용하세요. 계정에는 앱 및 Node.js 읽기/실행 권한, `.data`와 `logs` 쓰기 권한, `.browsers` 읽기/실행 권한 및 작업 실행에 필요한 배치 로그온 권한이 필요합니다.

설정에는 부팅 후 30초 지연, 실패 시 1분 간격 최대 10회 재시작, 실행 시간 제한 없음, 작업 폴더 지정이 포함됩니다. 설치 후 앱 폴더나 Node.js 경로를 옮기면 XML을 다시 생성하고 작업을 갱신하세요. 생성할 때 사용한 Node.js 경로가 작업 계정에서도 접근 가능해야 합니다. 등록 후 수동 `START.cmd`를 Ctrl+C로 중지하고 작업을 실행한 다음 `CHECK.cmd`와 도메인을 확인하세요. 같은 포트에 두 인스턴스를 실행하지 마세요.

작업 설정 참고: [Microsoft 작업 동작](https://learn.microsoft.com/en-us/powershell/module/scheduledtasks/new-scheduledtaskaction?view=windowsserver2025-ps), [작업 등록](https://learn.microsoft.com/en-us/powershell/module/scheduledtasks/register-scheduledtask?view=windowsserver2025-ps).

## 4. 사용자 코드 검수 — Windows + Node.js

Docker나 Linux VM 없이 사용자가 업로드한 HTML·CSS·브라우저 JavaScript를 실행합니다. `index.html` 진입점이 필요하며, 최대 20개 파일·합계 1 MiB입니다. Node.js 서버 코드, Python, npm 설치, 외부 CDN/API 호출은 지원하지 않습니다. React 등 빌드가 필요한 코드는 지원 파일 형식에 맞춰 미리 빌드해야 합니다.

이전 버전의 `.env`는 설치 시 보존되므로 기존 서버에서는 아래 두 값을 직접 갱신하고 앱을 재시작하세요.

```dotenv
ALLOW_CUSTOM_EXECUTION=true
CUSTOM_EXECUTION_MODE=browser
```

`CHECK.cmd`에서 `Custom web code runner`가 통과하고, 화면에 `사용자 웹 코드 실행 가능`이 표시되면 준비됐습니다. 실행마다 별도 작업 프로세스와 Chromium을 사용하고, 검사마다 새 브라우저 컨텍스트를 만듭니다. 입력 코드 자체를 Node.js의 eval/import/쉘로 실행하지 않습니다. 브라우저 샌드박스는 항상 활성화합니다. 이 방식은 브라우저 수준의 격리이며 별도 VM이나 컨테이너의 OS 격리는 제공하지 않습니다. 앱은 일반 전용 Windows 계정으로 실행하세요. HTTP·WebSocket 제한은 브라우저 요청 제어이며 OS 방화벽 수준의 완전한 네트워크 격리는 아닙니다.

패키지의 `deploy\windows\user-code-example`로 바로 확인할 수 있습니다. 이 코드는 서버의 내장 예제 목록에 등록되지 않은 일반 업로드 파일입니다.

1. 화면에서 **내 코드 입력**을 선택하고 해당 폴더의 `index.html`, `app.js`, `style.css` 세 파일만 업로드합니다.
2. `requirements.txt` 내용을 요구사항 칸에 붙여 넣습니다.
3. AI 설치를 마쳤다면 **서버 AI로 계획 생성**을 누르고 생성된 입력·선택자·기대값을 확인합니다. 수동 계획을 쓰려면 **계획 JSON 입력**을 누르고 JSON 칸 전체를 `plan.json` 내용으로 바꾼 다음 **새 계획으로 저장 · 승인 해제**를 누릅니다.
4. **검사 계획 승인 → 승인한 계획 실행**을 누르면 증가 버튼 클릭을 검수하여 1건 통과해야 합니다.
5. `app.js`의 `+ 1`을 `+ 2`로 바꾸고 리비전을 저장한 뒤 같은 승인 계획으로 실행하면 실제 값 `2` 때문에 실패해야 합니다. 요구사항은 그대로 두세요.

API 키 없이도 직접 작성한 계획을 실행할 수 있습니다. 임의 요구사항에서 AI가 계획을 생성하게 하려면 아래 실제 AI 설정이 필요합니다. 예제 계획 모드는 새로운 요구사항을 AI처럼 해석하지 않습니다.

검사 항목이 0개인 계획은 승인과 실행이 차단됩니다. 화면의 **검사 항목 작성하기**로 검사 단계를 추가하거나 AI 분석으로 실행 가능한 계획을 만든 뒤 승인하세요. 이전 버전에서 승인된 빈 계획도 실행할 수 없습니다. 이미 저장된 미실행 기록은 그대로 보존됩니다. `CHECK.cmd`의 AI 설정 항목은 데모 모드와 실제 AI 설정 여부를 구분하며, 모델의 응답 품질이나 외부 API 연결 성공을 보장하는 검사는 아닙니다.

## 5. 운영 범위와 점검

### 서버 내부 AI 사용

`INSTALL.cmd → INSTALL-AI.cmd → START.cmd` 순서로 실행합니다. AI 설치에는 인터넷 연결과 추가 디스크 공간이 필요합니다. 런타임은 Ollama 0.34.1 Windows 배포본이며, 다운로드 ZIP을 고정 SHA-256으로 검증한 후 실행합니다. 모델과 런타임은 `.local-ai`에 저장하며 배포 ZIP에는 포함하지 않습니다. 재설치 시 이미 받은 모델은 재사용합니다.

기본 모델은 `qwen2.5-coder:7b`이며 모델 다운로드는 약 4.7 GB, 런타임 ZIP은 약 1.5 GB입니다. 압축 해제와 브라우저 설치 공간도 필요하므로 전용 폴더에 최소 15 GB 여유 공간을 준비하세요. 개발 PC의 RAM 16 GB / RTX 3060 12 GB에서 실제 계획 생성과 검사를 확인했습니다. 서버의 GPU 드라이버·VRAM·동시 부하에 따라 속도와 실행 가능 여부가 달라집니다. 모델을 처음부터 학습한 서비스가 아니라 기존 모델을 CodeCheck 검사 업무에 연결한 구성입니다.

AI 설치가 성공하면 `.env`의 `AI_MODE`만 `local`로 갱신하며 나머지 기존 설정을 보존합니다. `LOCAL_AI_URL` 기본값은 `http://127.0.0.1:11434`입니다. CodeCheck는 같은 서버의 루프백 HTTP 주소만 허용하며, AI 포트를 외부에 개방하지 않습니다. 제공 시작 스크립트는 클라우드 기능과 요청 본문 로깅을 끄고 AI 동시 요청·로드 모델 수를 1개로 제한합니다.

화면의 **서버 AI로 계획 생성**을 누르면 업로드 코드와 요구사항을 내부 모델이 분석합니다. 코드나 API 키를 외부 유료 AI로 자동 전송하지 않습니다. 모델 응답의 요구사항 대응·명령·기대값 형식을 서버에서 검사하고 사용자 승인 후에만 Chromium 검수를 실행합니다. AI가 작성한 계획도 오답일 수 있으므로 기대값과 대상을 확인하세요. 결과의 AI 해설도 원인에 대한 가설이며 실제 판정을 바꾸지 않습니다.

AI 입력은 기본 UTF-8 JSON 16,000바이트, 최대 응답 대기 180초, 동시 요청 1개입니다. 업로드 한도 1 MiB와 AI 분석 입력 한도는 다릅니다. 큰 소스는 기능별로 나눠 분석하세요. 다른 요청 처리 중에는 대기 안내를 표시하고, 모델 미설치·연결 실패·시간 초과·형식 오류가 발생하면 예제 계획으로 자동 대체하지 않습니다. 모델을 설치한 뒤에는 화면을 새로고침하세요.

`START.cmd`가 시작한 AI 프로세스는 웹 앱 종료 시 함께 종료합니다. 이미 실행 중인 AI 서비스에 연결한 경우 그 서비스는 중지하지 않습니다. 단독 점검에는 `START-AI.cmd`를 사용할 수 있습니다. 자동 시작 작업은 기존 `start.mjs`를 호출하므로 동일하게 내부 AI를 시작합니다. 작업 계정은 `.local-ai`에 읽기·쓰기 권한이 필요합니다. 런타임 로그는 `.local-ai/server.log`에서 확인합니다.

Ollama와 모델의 최신 보안 업데이트는 운영자가 검토해 적용해야 합니다. 다운로드와 처음부터 다른 서버에서의 설치 시간은 네트워크에 따라 달라집니다. 모델 변경은 `.env`의 `LOCAL_AI_MODEL`을 바꾸고 AI 설치 스크립트를 다시 실행한 뒤 앱을 재시작합니다.

참고: [Ollama Windows](https://docs.ollama.com/windows), [로컬 Chat API](https://docs.ollama.com/api/chat).

- API 키 없이 내장 예제 및 사용자 웹 코드의 실제 Chromium 검수를 사용할 수 있습니다. 서버 시작 시 실행 환경 점검이 실패하면 사용자 코드 실행을 막고 원인을 표시합니다. 실행 비활성화가 필요하면 `ALLOW_CUSTOM_EXECUTION=false`로 바꾸고 재시작합니다.
- 실제 AI 분석이 필요하면 `.env`의 `AI_MODE=live`, `OPENAI_API_KEY`, `OPENAI_MODEL`을 설정하고 재시작하세요. 화면의 전송 동의가 필요하며 API 비용이 발생할 수 있습니다. 키를 프런트엔드 파일이나 IIS 폴더에 넣지 마세요.
- 데이터와 증거는 `.data`에 저장되며 세션별 보관 기한은 24시간입니다. 같은 브라우저 쿠키로 결과를 조회합니다. 계정 로그인 서비스는 포함되지 않습니다. 개인용으로 접근을 제한하려면 HTTPS 프록시에 인증을 설정하세요.
- 프록시 뒤에서는 기본 요청 제한이 프록시 IP에 합산됩니다. 소규모 개인 사용 기준이며 프록시 신뢰 설정은 자동 활성화하지 않습니다.
- `logs\server.log`는 시작·종료·시작 오류 기록입니다. 2 MiB 초과 시 이전 로그 하나를 보관합니다. 실제 검수 결과와 증거는 앱에서 조회합니다.
- 502 오류: 앱 실행 여부, `CHECK.cmd`, 프록시 대상 포트와 ARR 활성화를 확인하세요. 403 오류: `.env`의 도메인과 실제 Origin/Host 전달을 확인하세요. 페이지는 열리지만 결과가 사라지면 HTTPS와 쿠키 전달을 확인하세요.
- Chromium 오류: 서버 폴더에서 `node --env-file=.env node_modules/playwright/cli.js install chromium`을 다시 실행하고 작업 계정의 권한과 운영체제 지원 여부를 확인하세요. 샌드박스를 끄는 방식으로 해결하지 마세요. [Playwright 브라우저 안내](https://playwright.dev/docs/browsers).
- 업데이트 시 앱을 먼저 중지하고 `.env`, `.data`, 필요한 로그를 비공개 위치에 백업합니다. 새 버전의 실행 파일을 배치하고 `INSTALL.cmd`로 의존성과 브라우저를 갱신한 뒤 다시 시작합니다.

외부 DNS·TLS·IIS·재부팅 후 실행 여부는 실제 서버에서 마지막으로 확인해야 합니다. 로컬 배포 검증 결과는 ZIP과 함께 제공되는 `Windows-배포-검증.md`를 참고하세요.
