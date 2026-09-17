# CodeCheck 첫 QLoRA 학습

수집 자료 중 짧은 코드 변경 사례 128건으로 시작하는 시험 학습입니다. 별도 저장소의 16건은 학습에 사용하지 않고 학습 전후 손실을 비교합니다. 한국어 검사 계획 생성의 성능 향상을 검증한 본 학습으로 간주하지 않습니다.

## 구성

- 기반 모델: Qwen2.5-Coder-7B-Instruct.
- 학습용 체크포인트: Unsloth가 배포한 NF4 4비트 버전, 리비전 `4858886f896bd05db823557fc5cbc4ac28342af7`.
- 장치: 현재 PC의 RTX 3060 12GB / Windows, PyTorch CUDA 12.8.
- 방법: QLoRA, q_proj/v_proj에 rank 8 / alpha 16, dropout 0.05. 원래 모델 가중치는 고정하고 추가 어댑터만 학습합니다.
- 기본 64 optimizer steps, 배치 1 × 누적 2, 데이터 128건을 한 번 처리. 최대 768토큰이며 긴 예제는 잘라 정답을 손상시키지 않고 제외합니다.
- 학습률 0.00005, 최초 4스텝 warmup, AdamW, BF16, gradient checkpointing.
- 입력 지시문과 원본 코드는 loss에서 마스킹하고 assistant의 수정 코드 부분만 감독합니다.
- 8스텝마다 어댑터·optimizer 상태·RNG 상태·토크나이저를 저장합니다.

Ollama에서 사용하는 GGUF 파일을 직접 학습하는 구성은 아닙니다. 현재 웹 서비스 모델은 그대로 유지하며 어댑터를 자동 등록하거나 교체하지 않습니다. 저장된 어댑터를 배포하려면 적합한 기반 모델과 결합하고 서비스 기능 검증 및 필요한 형식 변환을 별도로 수행해야 합니다.

## 상태와 중지

- `outputs/training-status.json`: 현재 단계, 완료 스텝, loss, GPU 메모리, 최근 checkpoint 경로.
- `work/training-pilot/run-001/metrics.jsonl`: 스텝별 손실·속도·GPU 메모리 기록.
- `work/training-pilot-console.log`: 최초 실행의 콘솔 로그.
- `training/CHECK-TRAINING.cmd`: 상태 확인.
- `training/STOP-TRAINING.cmd`: STOP 파일을 만들어 현재 optimizer step 이후 저장하고 중단하도록 요청.
- `training/RESUME-TRAINING.cmd`: STOP 표시를 제거하고 가장 최근 완료 checkpoint에서 기본 64스텝까지 재개. 이미 64스텝을 완료했다면 추가 학습을 하지는 않습니다.

강제로 프로세스를 종료하면 다음 checkpoint까지의 진행은 소실될 수 있습니다. 현재 실행을 두 번 시작하지 않도록 run 폴더에 PID가 기록된 lock 파일을 사용합니다. 프로세스를 강제 종료한 뒤 lock이 남으면 해당 PID가 종료됐는지 확인한 후에만 lock 파일을 제거합니다.

## 파일

- `training/prepare_pilot.py`: 지정한 공개 저장소의 짧은 예제를 고르고 해당 소스 커밋의 LICENSE를 내려받아 MIT/Apache 문구와 데이터 표기의 일치를 확인합니다. 파일별 예외나 모든 권리 관계까지 독립 검증한 것은 아닙니다.
- `work/training-pilot/data`: train/validation 토큰·마스크, 원문 메시지, 출처, license 파일 및 해시.
- `training/train_pilot.py`: GPU 점검, 모델/데이터 해시 검증, 학습 전후 validation loss, checkpoint 및 상태 기록.
- `work/training-pilot/run-001/run-config.json`: 실제 버전·설정·입력 해시.
- `checkpoint-NNNN/complete.json`: 저장 완료된 checkpoint와 어댑터 SHA-256.

공개 자료의 코드나 패키지 설치 스크립트를 실행하지 않습니다. 코드 내용을 학습용 텍스트로만 읽습니다. 학습 중 데이터나 모델을 외부 서비스로 업로드하지 않으며 유료 API는 사용하지 않습니다. 최초 모델·라이브러리·라이선스 준비에 인터넷이 필요했습니다.

## 현재 환경 재현

프로젝트별 `work/training-venv`를 사용합니다. 현재 PC에서는 기존 Python 3.10 환경의 라이브러리를 읽되 추가 설치는 이 가상 환경 안에서 수행했습니다. 시스템의 CPU용 torch 설치는 변경하지 않았습니다. 다른 PC에서는 별도 venv에 아래 버전을 설치하고, GPU CUDA 연산을 먼저 확인하세요.

```powershell
python -m venv work/training-venv
work/training-venv/Scripts/python.exe -m pip install torch==2.10.0+cu128 torchvision==0.25.0+cu128 --index-url https://download.pytorch.org/whl/cu128
work/training-venv/Scripts/python.exe -m pip install transformers==4.50.0 peft==0.17.1 accelerate==1.13.0 bitsandbytes==0.49.2 safetensors==0.7.0 huggingface-hub==0.36.2
```

모델 파일은 `work/training-model/Qwen2.5-Coder-7B-Instruct-bnb-4bit`에 보관했습니다. 출처 manifest 및 원본 LICENSE를 포함하며, 실행 전 weights SHA-256을 upstream의 고정 리비전과 대조합니다. 수집된 전체 데이터와 모델 파일은 별도 준비가 필요합니다.

```powershell
work/training-venv/Scripts/python.exe training/prepare_pilot.py
work/training-venv/Scripts/python.exe -u training/train_pilot.py
```

완료 후 `final_validation_loss`가 낮아졌더라도 작은 코드 변경 표본에서의 teacher-forced loss 결과입니다. 실제 코드 수정 성공률, 한국어 요구사항 이해, 검사 계획의 정확도, 이전 기능 유지 여부는 별도 평가가 필요합니다.

공식 참고: [PEFT 4비트 학습 안내](https://huggingface.co/docs/peft/developer_guides/quantization), [학습용 체크포인트](https://huggingface.co/unsloth/Qwen2.5-Coder-7B-Instruct-bnb-4bit), [bitsandbytes 설치](https://huggingface.co/docs/bitsandbytes/installation).
