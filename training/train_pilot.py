"""Windows CUDA QLoRA pilot. Trains adapters only; does not execute corpus code or deploy a model."""
import argparse
import hashlib
import importlib.metadata
import json
import math
import os
import pathlib
import random
import signal
import time
import traceback

os.environ['HF_HUB_OFFLINE'] = '1'
os.environ['HF_HUB_DISABLE_TELEMETRY'] = '1'
os.environ['TOKENIZERS_PARALLELISM'] = 'false'
os.environ['WANDB_DISABLED'] = 'true'

ROOT = pathlib.Path(__file__).resolve().parents[1]
MODEL = ROOT / 'work/training-model/Qwen2.5-Coder-7B-Instruct-bnb-4bit'
DATA = ROOT / 'work/training-pilot/data'
OUT = ROOT / 'work/training-pilot/run-001'
STATUS = ROOT / 'outputs/training-status.json'
EXPECTED_MODEL_HASH = 'ae0fafb4df71c85c020891278004a13f01b99c242e0e5905970e26d7f0554ae3'
stop_requested = False

def atomic_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(path.suffix + '.tmp')
    temp.write_text(json.dumps(value, ensure_ascii=False, indent=2), encoding='utf-8')
    for attempt in range(6):
        try:
            os.replace(temp, path)
            break
        except PermissionError:
            if attempt == 5:
                raise
            time.sleep(0.05 * (attempt + 1))

def file_hash(path):
    h = hashlib.sha256()
    with path.open('rb') as source:
        for chunk in iter(lambda: source.read(8 * 1024 * 1024), b''):
            h.update(chunk)
    return h.hexdigest()

def request_stop(*_):
    global stop_requested
    stop_requested = True

def main():
    global DATA, OUT, STATUS
    import torch
    from peft import LoraConfig, get_peft_model, prepare_model_for_kbit_training
    from transformers import AutoModelForCausalLM, AutoTokenizer

    parser = argparse.ArgumentParser()
    parser.add_argument('--steps', type=int, default=64)
    parser.add_argument('--resume', action='store_true')
    parser.add_argument('--data-dir', type=pathlib.Path, default=DATA)
    parser.add_argument('--output-dir', type=pathlib.Path, default=OUT)
    parser.add_argument('--status-file', type=pathlib.Path, default=STATUS)
    parser.add_argument('--max-length', type=int, default=768)
    parser.add_argument('--initial-adapter', type=pathlib.Path)
    args = parser.parse_args()
    DATA, OUT, STATUS = args.data_dir.resolve(), args.output_dir.resolve(), args.status_file.resolve()
    if not DATA.is_relative_to(ROOT / 'work') or not OUT.is_relative_to(ROOT / 'work'):
        raise ValueError('Training data and output must stay in the project work directory')
    if DATA == OUT or not STATUS.is_relative_to(ROOT):
        raise ValueError('Use separate data/output directories and a project-local status file')
    if not 128 <= args.max_length <= 4096:
        raise ValueError('max-length must be between 128 and 4096; examples are never truncated')
    if args.resume and args.initial_adapter:
        raise ValueError('Use either resume or initial-adapter, not both')
    if args.steps < 1 or args.steps > 1024:
        raise ValueError('steps must be between 1 and 1024')
    if not torch.cuda.is_available():
        raise RuntimeError('CUDA is unavailable. CPU training is not started.')
    if not torch.cuda.is_bf16_supported():
        raise RuntimeError('This pilot requires a GPU supporting BF16.')
    OUT.mkdir(parents=True, exist_ok=True)
    if list(OUT.glob('checkpoint-*')) and not args.resume:
        raise RuntimeError('Existing checkpoints found. Use --resume; do not overwrite a prior run.')
    lock = OUT / 'training.lock'
    descriptor = os.open(lock, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
    os.write(descriptor, str(os.getpid()).encode())
    os.close(descriptor)
    signal.signal(signal.SIGINT, request_stop)
    signal.signal(signal.SIGTERM, request_stop)
    started = time.time()
    state = {'run': 'run-001', 'pid': os.getpid(), 'phase': 'verifying_model', 'step': 0, 'total_steps': args.steps, 'started_at': time.strftime('%Y-%m-%dT%H:%M:%S%z'), 'base_model': 'Qwen/Qwen2.5-Coder-7B-Instruct', 'quantized_source': 'unsloth/Qwen2.5-Coder-7B-Instruct-bnb-4bit', 'revision': '4858886f896bd05db823557fc5cbc4ac28342af7', 'method': 'QLoRA NF4, rank 8, q_proj/v_proj', 'task': 'short_code_edit_pilot', 'deployed': False, 'output_directory': str(OUT)}

    def update(**values):
        state.update(values)
        state['updated_at'] = time.strftime('%Y-%m-%dT%H:%M:%S%z')
        state['elapsed_seconds'] = round(time.time() - started, 2)
        atomic_json(STATUS, state)
        atomic_json(OUT / 'status.json', state)
        print(json.dumps({key: state.get(key) for key in ['phase', 'step', 'total_steps', 'loss', 'elapsed_seconds', 'gpu_peak_gib']}, ensure_ascii=False), flush=True)

    try:
        update()
        if file_hash(MODEL / 'model.safetensors') != EXPECTED_MODEL_HASH:
            raise RuntimeError('Model SHA-256 does not match the pinned upstream weight file.')
        dataset = json.loads((DATA / 'dataset.json').read_text(encoding='utf-8'))
        if dataset.get('max_sequence_length') != args.max_length:
            raise ValueError('Dataset sequence length does not match the requested training configuration')
        state['task'] = dataset.get('task', 'code_edit_pilot')
        state['run'] = OUT.name
        for split in ['train', 'validation']:
            if file_hash(DATA / f'{split}.jsonl') != dataset['splits'][split]['sha256']:
                raise RuntimeError(f'{split} data integrity check failed')
        with (DATA / 'train.jsonl').open(encoding='utf-8') as source:
            train = [json.loads(line) for line in source]
        with (DATA / 'validation.jsonl').open(encoding='utf-8') as source:
            validation = [json.loads(line) for line in source]
        for row in train + validation:
            assert len(row['input_ids']) == len(row['labels']) <= args.max_length
            assert any(label != -100 for label in row['labels'])
            assert row['licenseAudit']['sha256'] == file_hash(DATA / row['licenseAudit']['file'])
        assert not {r['repositoryGroup'] for r in train}.intersection(r['repositoryGroup'] for r in validation)
        random.seed(20260917)
        torch.manual_seed(20260917)
        torch.cuda.manual_seed_all(20260917)
        torch.set_num_threads(4)
        torch.backends.cuda.matmul.allow_tf32 = True
        versions = {name: importlib.metadata.version(name) for name in ['torch', 'transformers', 'peft', 'accelerate', 'bitsandbytes', 'safetensors']}
        config = {'steps': args.steps, 'micro_batch_size': 1, 'gradient_accumulation': 2, 'learning_rate': 5e-5, 'max_sequence_length': args.max_length, 'lora_rank': 8, 'lora_alpha': 16, 'lora_dropout': 0.05, 'train_rows': len(train), 'validation_rows': len(validation), 'seed': 20260917, 'versions': versions, 'model_sha256': EXPECTED_MODEL_HASH, 'dataset': dataset, 'loss_scope': 'assistant completion tokens only', 'public_code_executed': False}
        config['initial_adapter'] = str(args.initial_adapter.resolve()) if args.initial_adapter else None
        if args.resume:
            previous_config = json.loads((OUT / 'run-config.json').read_text(encoding='utf-8'))
            if previous_config['dataset']['splits'] != dataset['splits'] or previous_config['max_sequence_length'] != args.max_length:
                raise ValueError('Resume must use the original dataset and sequence length')
            config['initial_adapter'] = previous_config.get('initial_adapter')
        atomic_json(OUT / 'run-config.json', config)
        update(phase='loading_model', gpu=torch.cuda.get_device_name(0), train_rows=len(train), validation_rows=len(validation))
        tokenizer = AutoTokenizer.from_pretrained(str(MODEL), local_files_only=True, trust_remote_code=False)
        model = AutoModelForCausalLM.from_pretrained(str(MODEL), local_files_only=True, trust_remote_code=False, use_safetensors=True, torch_dtype=torch.bfloat16, device_map={'': 0}, low_cpu_mem_usage=True, attn_implementation='sdpa')
        model.config.use_cache = False
        model = prepare_model_for_kbit_training(model, use_gradient_checkpointing=True, gradient_checkpointing_kwargs={'use_reentrant': False})
        # Frozen embedding/output matrices need no FP32 optimizer state. Keep norms FP32.
        model.get_input_embeddings().to(dtype=torch.bfloat16)
        model.get_output_embeddings().to(dtype=torch.bfloat16)
        model = get_peft_model(model, LoraConfig(r=8, lora_alpha=16, target_modules=['q_proj', 'v_proj'], lora_dropout=0.05, bias='none', task_type='CAUSAL_LM'))
        if args.initial_adapter:
            from peft import set_peft_model_state_dict
            from safetensors.torch import load_file
            initial = args.initial_adapter.resolve()
            receipt = json.loads((initial / 'complete.json').read_text(encoding='utf-8'))
            if file_hash(initial / 'adapter_model.safetensors') != receipt['adapter_sha256']:
                raise RuntimeError('Initial adapter integrity check failed')
            weights = load_file(str(initial / 'adapter_model.safetensors'))
            if len(weights) != 112:
                raise RuntimeError('Unexpected initial adapter tensor count')
            set_peft_model_state_dict(model, weights)
            update(initial_adapter=str(initial), initial_adapter_sha256=receipt['adapter_sha256'])
        params = [p for p in model.parameters() if p.requires_grad]
        optimizer = torch.optim.AdamW(params, lr=5e-5)
        update(trainable_parameters=sum(p.numel() for p in params), gpu_peak_gib=round(torch.cuda.max_memory_allocated()/1024**3, 3))
        completed = 0
        baseline = None
        if args.resume:
            checkpoints = sorted(p for p in OUT.glob('checkpoint-*') if (p / 'complete.json').exists())
            if not checkpoints:
                raise RuntimeError('No completed checkpoint available for resume')
            from peft import set_peft_model_state_dict
            from safetensors.torch import load_file
            checkpoint = checkpoints[-1]
            set_peft_model_state_dict(model, load_file(str(checkpoint / 'adapter_model.safetensors')))
            saved = torch.load(checkpoint / 'training-state.pt', map_location='cpu', weights_only=True)
            optimizer.load_state_dict(saved['optimizer'])
            torch.set_rng_state(saved['torch_rng'])
            torch.cuda.set_rng_state(saved['cuda_rng'])
            completed = saved['step']
            baseline = saved['baseline_loss']

        def batch(row):
            ids = torch.tensor([row['input_ids']], dtype=torch.long, device='cuda')
            labels = torch.tensor([row['labels']], dtype=torch.long, device='cuda')
            return {'input_ids': ids, 'attention_mask': torch.ones_like(ids), 'labels': labels}

        def evaluate():
            model.eval()
            weighted, tokens = 0.0, 0
            with torch.no_grad(), torch.autocast('cuda', dtype=torch.bfloat16):
                for row in validation:
                    n = sum(label != -100 for label in row['labels'])
                    loss = model(**batch(row)).loss.item()
                    if not math.isfinite(loss):
                        raise RuntimeError('Non-finite validation loss')
                    weighted += loss*n
                    tokens += n
            model.train()
            return weighted/tokens

        if baseline is None:
            update(phase='baseline_evaluation')
            baseline = evaluate()
        update(phase='training', step=completed, baseline_validation_loss=baseline)
        order = list(range(len(train)))
        random.Random(20260917).shuffle(order)
        train_started = time.time()
        initial_step = completed

        def save_checkpoint(step):
            checkpoint = OUT / f'checkpoint-{step:04d}'
            if (checkpoint / 'complete.json').exists():
                return checkpoint
            checkpoint.mkdir(exist_ok=True)
            model.save_pretrained(str(checkpoint), safe_serialization=True)
            tokenizer.save_pretrained(str(checkpoint))
            torch.save({'step': step, 'optimizer': optimizer.state_dict(), 'torch_rng': torch.get_rng_state(), 'cuda_rng': torch.cuda.get_rng_state(), 'baseline_loss': baseline}, checkpoint / 'training-state.pt')
            atomic_json(checkpoint / 'complete.json', {'step': step, 'adapter_sha256': file_hash(checkpoint / 'adapter_model.safetensors')})
            update(checkpoint=str(checkpoint))
            return checkpoint

        for step in range(completed, args.steps):
            if stop_requested or (OUT / 'STOP').exists():
                save_checkpoint(completed)
                update(phase='stopped', step=completed)
                return
            optimizer.zero_grad(set_to_none=True)
            for group in optimizer.param_groups:
                group['lr'] = 5e-5 * min(1.0, (step + 1)/4)
            step_loss = 0.0
            for micro in range(2):
                row = train[order[(step*2+micro) % len(order)]]
                with torch.autocast('cuda', dtype=torch.bfloat16):
                    loss = model(**batch(row)).loss
                if not torch.isfinite(loss):
                    raise RuntimeError('Non-finite training loss; deployment remains unchanged')
                step_loss += loss.detach().item()/2
                (loss/2).backward()
                del loss
            norm = torch.nn.utils.clip_grad_norm_(params, 1.0)
            if not torch.isfinite(norm):
                raise RuntimeError('Non-finite gradient')
            optimizer.step()
            completed = step+1
            metric = {'step': completed, 'loss': step_loss, 'gradient_norm': norm.item(), 'gpu_peak_gib': round(torch.cuda.max_memory_allocated()/1024**3, 3), 'mean_seconds_per_step': (time.time()-train_started)/(completed-initial_step)}
            with (OUT / 'metrics.jsonl').open('a', encoding='utf-8') as log:
                log.write(json.dumps(metric)+'\n')
            update(**metric)
            if completed % 8 == 0:
                save_checkpoint(completed)
        save_checkpoint(completed)
        update(phase='final_evaluation')
        final_loss = evaluate()
        update(phase='completed', final_validation_loss=final_loss, validation_loss_change=final_loss-baseline, note='Pilot completion is not evidence of service-plan accuracy. No deployment was performed.')
    except Exception as error:
        update(phase='failed', error_type=type(error).__name__, error=str(error))
        raise
    finally:
        lock.unlink(missing_ok=True)

if __name__ == '__main__':
    try:
        main()
    except Exception:
        traceback.print_exc()
        raise SystemExit(1)
