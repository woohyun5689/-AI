# CodeCheck 실행 보고서

승인된 정적 웹앱 검사만 검증합니다. 버그 부재나 전체 안전성을 보증하지 않습니다.

실행 ID: 624e240b-c0c8-4394-83b8-aea61abdbca6
생성: 2026-09-17T02:20:03.957Z
코드 해시: 5db753476f1e2a60a6d3dd86f38dc1b392738d9c589d9b76f52e162a07ea783b
계획 해시: b1fe8abce6e1cde658ea9ccc84d410c2073146f4cf7dca43144db769c92c77e4
요구사항 버전: 7965dec1cabf2a5d88b6468cbf08f3f1ce237d8234f7dbc0d98336113610bd16
환경: Chromium 153.0.8010.12 · Playwright 1.63.0 · engine-v1 · builtin

통과 3 · 실패 0 · 확인 필요 0 · 미실행 0

## TEST-001 · 저장한 메모가 목록에 표시됨
요구사항: REQ-001 · 상태: passed · 397ms
승인된 단계와 assertion을 모두 확인했습니다.

| 단계 | 명령 | 상태 | 기대 | 실제 |
|---|---|---|---|---|
| 1 | openApp | passed |  |  |
| 2 | fill | passed |  |  |
| 3 | click | passed |  |  |
| 4 | assertText | passed | 테스트 메모 | 테스트 메모 |

실행 전 증거: TEST-001-before.png
실행 후 증거: TEST-001-after.png

## TEST-002 · 새로고침 후 메모 유지
요구사항: REQ-002 · 상태: passed · 331ms
승인된 단계와 assertion을 모두 확인했습니다.

| 단계 | 명령 | 상태 | 기대 | 실제 |
|---|---|---|---|---|
| 1 | openApp | passed |  |  |
| 2 | fill | passed |  |  |
| 3 | click | passed |  |  |
| 4 | assertText | passed | 테스트 메모 | 테스트 메모 |
| 5 | reload | passed |  |  |
| 6 | assertText | passed | 테스트 메모 | 테스트 메모 |

실행 전 증거: TEST-002-before.png
새로고침 직전 증거 (단계 5): TEST-002-step-5.png
실행 후 증거: TEST-002-after.png

## TEST-003 · 빈 메모와 공백 메모 저장 방지
요구사항: REQ-003 · 상태: passed · 304ms
승인된 단계와 assertion을 모두 확인했습니다.

| 단계 | 명령 | 상태 | 기대 | 실제 |
|---|---|---|---|---|
| 1 | openApp | passed |  |  |
| 2 | click | passed |  |  |
| 3 | assertCount | passed | 0 | 0 |
| 4 | fill | passed |  |  |
| 5 | click | passed |  |  |
| 6 | assertCount | passed | 0 | 0 |

실행 전 증거: TEST-003-before.png
실행 후 증거: TEST-003-after.png

## 정적 분석 (동적 실패 건수와 별도)

## 실행 로그
2026-09-17T02:20:03.957Z 실행 대기열에 등록했습니다.
2026-09-17T02:20:03.964Z 실행 프로세스 시작 · 동시 실행 1개
2026-09-17T02:20:05.069Z 저장한 메모가 목록에 표시됨: 새 브라우저 컨텍스트 생성
2026-09-17T02:20:05.250Z 1/4 openApp 시작
2026-09-17T02:20:05.340Z 2/4 fill 시작
2026-09-17T02:20:05.365Z 3/4 click 시작
2026-09-17T02:20:05.409Z 4/4 assertText 시작
2026-09-17T02:20:05.456Z 저장한 메모가 목록에 표시됨: passed
2026-09-17T02:20:05.462Z 새로고침 후 메모 유지: 새 브라우저 컨텍스트 생성
2026-09-17T02:20:05.553Z 1/6 openApp 시작
2026-09-17T02:20:05.634Z 2/6 fill 시작
2026-09-17T02:20:05.656Z 3/6 click 시작
2026-09-17T02:20:05.690Z 4/6 assertText 시작
2026-09-17T02:20:05.719Z 5/6 reload 시작
2026-09-17T02:20:05.737Z 6/6 assertText 시작
2026-09-17T02:20:05.787Z 새로고침 후 메모 유지: passed
2026-09-17T02:20:05.792Z 빈 메모와 공백 메모 저장 방지: 새 브라우저 컨텍스트 생성
2026-09-17T02:20:05.883Z 1/6 openApp 시작
2026-09-17T02:20:05.968Z 2/6 click 시작
2026-09-17T02:20:06.007Z 3/6 assertCount 시작
2026-09-17T02:20:06.012Z 4/6 fill 시작
2026-09-17T02:20:06.019Z 5/6 click 시작
2026-09-17T02:20:06.054Z 6/6 assertCount 시작
2026-09-17T02:20:06.090Z 빈 메모와 공백 메모 저장 방지: passed
2026-09-17T02:20:06.171Z 모든 예약 검사 처리가 완료되었습니다.