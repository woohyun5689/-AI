# CodeCheck AI 1차 시험 학습 결과

2026-09-17 현재 PC의 RTX 3060에서 **실제 QLoRA 학습을 완료**했습니다. 상태는 `completed`, 64/64스텝입니다. 준비한 80,960건 전체를 학습한 결과는 아닙니다.

| 항목 | 결과 |
|---|---|
| 기반 모델 | Qwen2.5-Coder-7B-Instruct의 Unsloth NF4 4비트 배포본 |
| 학습 범위 | 짧은 코드 변경 128건, 1회 처리 |
| 검증 범위 | 학습 저장소와 분리된 VS Code 변경 사례 16건 |
| 학습 방식 | QLoRA rank 8, q_proj/v_proj, 추가 가중치 2,523,136개 |
| 배치 | 1 × gradient accumulation 2 |
| 최대 길이 | 768토큰, 긴 예제는 제외하고 정답을 자르지 않음 |
| optimizer steps | 64 |
| 모델 검증·로딩·평가를 포함한 실행 시간 | 약 216초 |
| 실제 optimizer step 평균 | 약 2.66초 |
| 학습 프로세스 최대 GPU 할당 메모리 | 8.265 GiB; 다른 앱 사용량 제외 |
| 학습 전 validation loss | 0.2014485805 |
| 학습 후 validation loss | 0.1571227344 |
| 운영 모델 반영 | 미반영 |

검증 손실은 다음 정답 토큰을 예측하는 teacher-forced loss입니다. 소수의 짧은 코드 수정 표본에서 감소한 결과이며, 실제 수정 성공률이나 CodeCheck 한국어 검사 계획의 정확도가 약 22% 높아졌다는 뜻이 아닙니다. 전체 8만 건 학습이나 서비스 배포를 완료한 것으로 해석하면 안 됩니다.

학습 데이터는 CommitPackFT의 desktop/desktop, stdlib-js/stdlib, storybooks/storybook에서 선택했습니다. 정답 토큰에만 loss를 적용했고 요구사항·원본 코드 부분은 마스킹했습니다. 입력·정답을 합한 토큰 수는 64,028개, loss를 계산한 정답 토큰은 25,630개입니다. 원본 커밋의 MIT/Apache 저장소 LICENSE와 입력 해시를 함께 보관했습니다. 파일별 모든 라이선스 예외를 독립적으로 감사한 것은 아닙니다.

## 저장 결과

- 최종 checkpoint: `work/training-pilot/run-001/checkpoint-0064`
- 추가 가중치: `adapter_model.safetensors`, 10,107,280바이트
- 가중치 SHA-256: `ebdc1721e90b13e2f62f5edf6e7646eb6dffb8159862fb0e7b215010389da919`
- 8스텝 간격의 checkpoint 8개, optimizer 및 RNG 상태 포함
- 설정: `work/training-pilot/run-001/run-config.json`
- 스텝 로그: `work/training-pilot/run-001/metrics.jsonl`
- 현재 상태: `outputs/training-status.json`
- 학습·검증 자료와 원본 고지: `work/training-pilot/data`
- 도구 및 실행 설명: `training/README.md`

저장된 112개 어댑터 텐서의 값이 유한하고, 처음에 0이던 LoRA B 가중치가 실제로 바뀌었음을 확인했습니다. 최종 가중치 해시도 저장 완료 기록과 대조했습니다. GPU 4비트 forward/backward 및 64개 실제 optimizer update가 성공했습니다. 학습 종료 후 GPU 메모리는 반환됐으며 웹 서비스는 기존 모델로 정상 응답합니다.

## 사용 및 다음 단계

`CodeCheck-QLoRA-pilot.zip`에는 최종 어댑터·재개 상태·토크나이저·설정·학습 기록·라이선스·실행 스크립트를 담았습니다. 약 5.5GB의 기반 모델과 전체 수집 원본은 포함하지 않았습니다. 이 ZIP을 Ollama에 넣는 것만으로 적용되는 완성 GGUF 모델은 아닙니다. 어댑터 설정의 기반 경로는 원래 작업 PC 기준이므로 다른 PC에서는 보관된 고정 리비전의 기반 모델 경로에 맞춰 로드해야 합니다.

이번 실행으로 이 Windows PC에서 학습과 저장이 가능한 것을 확인했습니다. 본 학습을 확대하기 전에는 더 많은 저장소·변경 유형의 검증 표본과 실제 코드 수정 성공률을 평가하고, 한국어 요구사항→검사 계획 정답 데이터를 보강해야 합니다. 현재 서비스 모델을 교체하지 않았습니다. 학습 데이터의 코드 실행·사용자 자료 업로드·유료 AI API 호출도 수행하지 않았습니다.

환경: Python 3.10.6, torch 2.10.0+cu128, transformers 4.50.0, peft 0.17.1, bitsandbytes 0.49.2. 프로젝트 가상 환경에 GPU용 패키지를 추가했고 시스템 Python의 CPU용 torch는 유지했습니다. 가상 환경이 읽는 기존 시스템 패키지에는 학습과 무관한 faster-whisper의 onnxruntime 누락 경고가 있으며 이 학습에는 사용하지 않았습니다.

참고: [PEFT 양자화 학습](https://huggingface.co/docs/peft/developer_guides/quantization), [학습용 체크포인트](https://huggingface.co/unsloth/Qwen2.5-Coder-7B-Instruct-bnb-4bit).
