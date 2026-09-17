# 전체 작업 보관 및 복원

대상 저장소: https://github.com/woohyun5689/-AI (기존 비공개 설정 유지)

Git에는 서비스 전체 소스, Windows 설치 도구, 테스트, 자료 수집·학습 스크립트, 검증 결과와 화면 근거를 보관합니다. 대용량 자료는 같은 저장소의 [codecheck-2026-09-17 릴리스](https://github.com/woohyun5689/-AI/releases/tag/codecheck-2026-09-17)에 업로드했습니다. 자산 21개, 총 13,296,469,172바이트이며 SHA256SUMS 자체를 제외한 20개 파일의 GitHub SHA-256이 로컬 기록과 일치합니다.

## 릴리스 파일

- `CodeCheck-source-20260917.zip`: 이 업로드에 사용한 소스 스냅샷.
- `CodeCheck-Windows-server.zip`: 빌드된 Windows 웹 서버 설치 패키지.
- `CodeCheck-AI-training-data.zip`: 정제된 학습 자료, 평가 자료, 출처·라이선스.
- `CodeCheck-QLoRA-pilot.zip`: 최종 학습 어댑터, 재개 상태와 시험 학습 기록.
- `CodeCheck-full-state.tar.partNNN`: 로컬 Ollama 실행 모델·런타임, 학습 기반 모델, 수집 자료, 모든 중간 checkpoint와 학습 기록을 포함하는 분할 보관본.
- `archive-manifest.json`: 각 파일 크기·SHA-256, 전체 보관 항목과 제외 사유.

전체 보관본에는 `.env`, API 키, 사용자 세션 `.data`, 브라우저 프로필, 의존성 캐시·Python 가상 환경, 임시 설치 파일 및 서버 접속 로그를 포함하지 않습니다. 의존성은 package-lock.json 및 training/README.md의 고정 버전으로 설치합니다. 공개 수집 원본에 발견되는 자격 증명 형태의 문자열은 보관본에서 삭제 표시로 치환하고, 원본 다운로드 해시는 출처 기록으로 유지합니다. 이 탐지는 모든 형태의 비밀값을 판별하는 보장은 아닙니다.

## 전체 보관본 복원

릴리스의 `archive-manifest.json`과 모든 `.partNNN`을 한 폴더에 다운로드합니다. Python 3.10 이상에서 소스 저장소 루트 기준으로 실행하세요.

```powershell
python scripts/restore-archive.py --assets C:/Downloads/CodeCheck --destination C:/CodeCheck-restored
```

해시 검증 후 비어 있는 목적지에 안전한 일반 파일만 복원합니다. 복원된 서비스의 의존성·Chromium은 Windows 설치 안내에 따라 설치합니다. 보관한 Ollama는 Windows용이며 `.local-ai/models` 경로를 사용합니다. 학습 가상 환경은 training/README.md에 따라 재생성합니다. 학습 어댑터의 기반 모델 경로는 새 PC 위치에 맞춰 지정해야 합니다.

## 학습 상태

Qwen2.5-Coder 7B 기반 QLoRA 시험 학습 128건 / 64스텝 완료. 검증 16건 loss 0.20145 → 0.15712. 전체 80,960건 학습 및 서비스 모델 교체는 아직 수행하지 않았습니다. 현재 서비스는 원래 Ollama 모델을 사용합니다.

Qwen·Ollama·학습 소스 등 제3자 파일에는 각 원본 라이선스가 적용됩니다. `artifacts/Qwen-LICENSE`, 모델 출처 manifest, 수집 자료 내 LICENSE/NOTICE를 함께 보관합니다. 서비스 설치 및 사용은 [루트 README](../README.md), [학습 안내](../training/README.md), [학습 결과](../outputs/AI-1차학습-결과.md)를 참고하세요.

## 보관본 검증 기록

전체 tar는 13,221,918,720바이트(약 13.22GB), 13개 분할 파일, 779개 파일입니다. 수집 원본의 자격 증명 패턴 8곳을 삭제 표시로 치환했습니다. 원본 파일은 로컬에 그대로 보존합니다. 정상 분할 복원, 손상 파일 거부, 상위 경로 탈출 거부를 확인했습니다. 복원 시 분할 파일 외에 결합 임시 파일과 복원 결과를 위해 약 27GB의 추가 여유 공간이 필요합니다. Ollama MIT 원문은 Ollama-LICENSE, 묶인 구성요소 고지는 보관본의 .local-ai/runtime/lib/ollama에 있습니다.
