# CodeCheck AI 학습 자료 수집 — 2026-09-17

공개 코드 변경 사례 **93,148건**을 내려받아 **80,960건**을 1차 학습 후보로 선별했습니다. 이 자료를 수집하면서 모델 학습을 실행하거나 운영 모델을 교체하지 않았습니다.

## 수집 결과

| 언어 | 원본 사례 | 선별된 후보 |
|---|---:|---:|
| JavaScript | 52,989 | 48,283 |
| TypeScript | 5,868 | 4,945 |
| HTML | 20,214 | 15,690 |
| CSS | 5,049 | 4,206 |
| JSX | 2,199 | 1,815 |
| SCSS | 6,829 | 6,021 |
| 합계 | **93,148** | **80,960** |

추가로 Playwright 브라우저 테스트 소스 **137개 파일**, HumanEvalPack JavaScript 평가용 Parquet 파일, CodeCheck 한국어 계획 예제 **6건**을 준비했습니다. 한국어 예제는 독립 문제 3개(메모·장바구니·입력 폼)의 결함/수정 버전입니다. 숫자를 늘리기 위한 6개의 독립 문제로 집계하지 않습니다.

## 파일과 활용

- `prepared/train.jsonl`: **73,524건**의 코드 변경 학습 후보.
- `prepared/validation.jsonl`: **3,558건**의 조정·검증 후보.
- `prepared/test.jsonl`: **3,878건**의 보류 평가 후보.
- `reference/playwright`: 실제 브라우저 테스트 작성 방식을 참고할 소스와 LICENSE/NOTICE. 의존 fixture가 필요하며 이 파일만으로 전체 테스트를 실행할 수는 없습니다.
- `evaluation/humanevalpack-js.parquet`: 공개 벤치마크. 학습용 파일에 합치지 않았습니다. 기존 기반 모델이 이미 본 데이터일 수 있으므로 새 문제에 대한 정확도 보장에 쓰지 않습니다.
- `seeds/codecheck-korean-verified.jsonl`: 한국어 요구사항·소스 → 현재 서버 AI의 제한된 계획 JSON 형식 → 실제 브라우저 결과. 작성한 예제이며 모델 응답을 대량 생성한 자료가 아닙니다. 스키마 검증과 결함/수정 판정 확인을 수행했습니다.
- `manifest.json`: 원본 URL, 고정 리비전, 크기, SHA-256, 역할.
- `verification.json`: 파일 해시·레코드 수·분할 중복 검사 결과.
- `licenses`: 원본 데이터 카드와 관련 라이선스 기록.

대량 후보의 한 줄에는 `instruction`, `input.code`, `output.code`, `language`, `provenance`, `quality`, `split`, `repositoryGroup`이 있습니다. 원본 저장소·커밋·파일 위치·라이선스 표기를 유지했습니다. **이 8만 건은 코드 수정 전후 자료이며, CodeCheck 검사 계획의 정답 JSON 8만 건이 아닙니다.** 주로 영어 변경 설명과 코드로 구성되어 있습니다. 한국어 요구사항 분석·검사 계획 생성에 특화하려면 해당 형식의 다양한 정답과 실행 검증을 추가해야 합니다. JSX·TypeScript·SCSS 자료의 수집이 현재 서비스의 실행 지원 범위를 확장하지는 않습니다.

## 선별과 검증

제외한 자료는 라이선스 표기가 허용 목록 밖인 7,310건, 입력/출력/설명이 빈 3,342건, 코드가 그대로인 17건, 완전히 동일한 수정 전후 쌍 1,516건, 자격증명 패턴이 의심되는 3건입니다. JSONL 안의 유니코드 줄 구분자는 이스케이프하여 일반적인 줄 단위 리더와 호환되게 저장했습니다.

MIT, Apache-2.0, BSD-2-Clause, BSD-3-Clause, ISC, CC0-1.0, Unlicense라는 **데이터셋의 행별 표기**를 기준으로 선별했습니다. 이 표기만으로 개별 원본 코드의 모든 권리·고지 조건을 독립 검증한 것은 아닙니다. `licenseVerification=dataset_label_only`를 각 후보에 명시했습니다. 학습·재배포에 적용하기 전 원본 저장소의 해당 커밋과 필요한 고지를 확인해야 하며, 묶음 전체를 새 MIT 라이선스로 취급하지 않습니다. 파일 안에 있던 원문 고지는 유지했습니다.

학습·검증·테스트는 저장소 그룹의 해시로 약 90/5/5 비율로 나눴습니다. 여러 저장소가 함께 기재된 항목과 동일 코드 쌍으로 연결된 저장소를 같은 그룹에 묶었습니다. 분할 간 동일 레코드·명시된 저장소 중복이 없음을 검사했습니다. 유사 코드의 완전한 제거, 모든 포크 관계 추적, 외부 벤치마크와의 근접 중복 제거는 수행하지 않았습니다. 자격증명 검사는 제한된 패턴 검사이며 모든 개인정보를 탐지한 것으로 볼 수 없습니다.

공개 원본 코드는 실행하지 않았습니다. 80,960건은 기능 정답이 확인된 사례가 아니라 **추가 검토할 학습 후보**입니다. 별도 `seeds`의 프로젝트 작성 예제 6건만 CodeCheck 엔진으로 실행 검증했습니다. 사용자 세션 저장소나 개인 업로드 코드는 수집에 사용하지 않았습니다.

## 원본과 이용 조건

1. [BigCode CommitPackFT](https://huggingface.co/datasets/bigcode/commitpackft): 자연어 변경 지시와 수정 전후 코드. 데이터 카드 및 행별 라이선스를 함께 보존했습니다. 고정 리비전 `fc56fe33c030c6daa414c2b112c932b8eed085e6`.
2. [Microsoft Playwright](https://github.com/microsoft/playwright): `tests/page` 소스, Apache-2.0 LICENSE와 NOTICE. 고정 커밋 `f42448423652de3c28e3396f2f7fc7ee81275c28`.
3. [BigCode HumanEvalPack](https://huggingface.co/datasets/bigcode/humanevalpack): 코드 이해·수정 평가 자료, 데이터 카드의 MIT 표기 보존. 고정 리비전 `9a41762f73a8cb23bb5811b73d5aab164efcf378`.

## 다시 수집하기

CodeCheck 프로젝트 루트에서 Node.js로 아래 스크립트를 실행합니다. 최초 수집에는 인터넷이 필요하고, 받은 파일은 URL과 SHA-256이 일치하면 재사용합니다. 원본 및 정제 자료는 `work/training-data/codecheck-20260917`에 저장됩니다. CodeCheck 설치 의존성과 빌드 결과는 한국어 예제 실행 검증에만 필요합니다.

```powershell
node scripts/collect-training-data.mjs
node scripts/build-training-seeds.mjs
node scripts/verify-training-data.mjs
```

다운로드 ZIP에는 정제 자료·참고 소스·평가 파일·한국어 예제·출처·재수집 스크립트를 넣었습니다. 원본 93,148건과 중간 후보 통합 파일은 작업 폴더에 보존하며 용량 중복을 줄이기 위해 ZIP에서 제외했습니다. 수집 스크립트를 다시 실행하면 동일 고정 버전의 원본을 받을 수 있습니다.
