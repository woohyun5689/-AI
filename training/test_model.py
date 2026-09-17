"""Loopback-only manual inference UI for the completed CodeCheck QLoRA adapter."""
import contextlib
import hashlib
import json
import os
from pathlib import Path
import threading
import time
import traceback
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from review_prompt import build_messages

os.environ['HF_HUB_OFFLINE'] = '1'
os.environ['HF_HUB_DISABLE_TELEMETRY'] = '1'
os.environ['TOKENIZERS_PARALLELISM'] = 'false'
ROOT = Path(__file__).resolve().parents[1]
BASE = ROOT / 'work/training-model/Qwen2.5-Coder-7B-Instruct-bnb-4bit'
IS_LONG = os.environ.get('CODECHECK_TEST_PROFILE') == 'long'
ADAPTER = ROOT / ('work/training-long/run-001/checkpoint-0016' if IS_LONG else 'work/training-pilot/run-001/checkpoint-0064')
INPUT_LIMIT = 6144
OUTPUT_LIMIT = 2048
TIME_LIMIT = 240
ORIGIN = 'http://127.0.0.1:3002'
BASE_HASH = 'ae0fafb4df71c85c020891278004a13f01b99c242e0e5905970e26d7f0554ae3'
ADAPTER_HASH = 'ebdc1721e90b13e2f62f5edf6e7646eb6dffb8159862fb0e7b215010389da919'
state = {'phase': 'loading', 'message': '학습 모델을 GPU에 불러오는 중입니다.', 'busy': False,
         'checkpoint': ADAPTER.name, 'training_rows': 32 if IS_LONG else 128, 'steps': 16 if IS_LONG else 64,
         'task': 'review', 'default_mode': 'base', 'review_finetuned': False,
         'adapter_task': 'generation' if IS_LONG else 'edit', 'input_limit': INPUT_LIMIT,
         'output_limit': OUTPUT_LIMIT, 'time_limit': TIME_LIMIT}
generation_lock = threading.Lock()
model = tokenizer = None


def digest(path):
    h = hashlib.sha256()
    with path.open('rb') as stream:
        for chunk in iter(lambda: stream.read(8 * 1024 * 1024), b''):
            h.update(chunk)
    return h.hexdigest()


def load_model():
    global model, tokenizer, ADAPTER_HASH
    try:
        import torch
        from peft import PeftModel
        from transformers import AutoModelForCausalLM, AutoTokenizer
        if not torch.cuda.is_available():
            raise RuntimeError('CUDA GPU를 사용할 수 없습니다.')
        if digest(BASE / 'model.safetensors') != BASE_HASH:
            raise RuntimeError('학습 기반 모델의 해시가 일치하지 않습니다.')
        if IS_LONG:
            completed = json.loads((ADAPTER.parent / 'status.json').read_text(encoding='utf-8'))
            if completed['phase'] != 'completed':
                raise RuntimeError('긴 코드 학습이 아직 완료되지 않았습니다.')
            ADAPTER_HASH = json.loads((ADAPTER / 'complete.json').read_text(encoding='utf-8'))['adapter_sha256']
        if digest(ADAPTER / 'adapter_model.safetensors') != ADAPTER_HASH:
            raise RuntimeError('학습 어댑터의 해시가 일치하지 않습니다.')
        torch.set_num_threads(4)
        tokenizer = AutoTokenizer.from_pretrained(str(BASE), local_files_only=True, trust_remote_code=False)
        base = AutoModelForCausalLM.from_pretrained(
            str(BASE), local_files_only=True, trust_remote_code=False, use_safetensors=True,
            torch_dtype=torch.bfloat16, device_map={'': 0}, low_cpu_mem_usage=True,
            attn_implementation='sdpa')
        model = PeftModel.from_pretrained(base, str(ADAPTER), is_trainable=False, local_files_only=True)
        model.eval()
        model.config.use_cache = True
        adapter_parameters = [(name, p) for name, p in model.named_parameters() if 'lora_' in name]
        if len(adapter_parameters) != 112 or not any(
                bool(torch.any(p != 0).item()) for name, p in adapter_parameters if 'lora_B' in name):
            raise RuntimeError('학습 어댑터가 올바르게 로드되지 않았습니다.')
        state.update(phase='ready', message='로컬 코드 검토 준비 완료', gpu=torch.cuda.get_device_name(0),
                     adapter_sha256=ADAPTER_HASH, adapter_tensors=len(adapter_parameters))
        print('Trained adapter ready at ' + ORIGIN, flush=True)
    except Exception as error:
        state.update(phase='error', message='모델 로드 실패: ' + str(error))
        traceback.print_exc()


def generate(payload):
    import torch
    from transformers import StoppingCriteria, StoppingCriteriaList
    messages, mode = build_messages(payload)
    ids = tokenizer.apply_chat_template(messages, tokenize=True, add_generation_prompt=True, return_tensors='pt')
    if ids.shape[1] > INPUT_LIMIT:
        raise ValueError(f'줄 번호와 검토 지침을 포함한 입력이 {ids.shape[1]:,}토큰으로 {INPUT_LIMIT:,}토큰 한도를 넘습니다. 관련 함수·HTML·CSS를 함께 유지하며 범위를 줄여 주세요. 입력을 임의로 자르지 않았습니다.')
    started = time.monotonic()

    class Deadline(StoppingCriteria):
        def __call__(self, input_ids, scores, **kwargs):
            return time.monotonic() - started > TIME_LIMIT

    adapter_context = model.disable_adapter() if mode == 'base' else contextlib.nullcontext()
    with adapter_context, torch.inference_mode(), torch.autocast('cuda', dtype=torch.bfloat16):
        ids = ids.to('cuda')
        output = model.generate(input_ids=ids, attention_mask=torch.ones_like(ids),
            max_new_tokens=OUTPUT_LIMIT, do_sample=False, temperature=None, top_p=None, top_k=None,
            pad_token_id=tokenizer.pad_token_id or tokenizer.eos_token_id,
            stopping_criteria=StoppingCriteriaList([Deadline()]))
    completion = output[0, ids.shape[1]:]
    elapsed = time.monotonic() - started
    return {'text': tokenizer.decode(completion, skip_special_tokens=True), 'mode': mode,
            'task': 'review', 'execution_verified': False, 'review_finetuned': False,
            'checkpoint': ADAPTER.name if mode == 'trained' else None,
            'seconds': round(elapsed, 2), 'input_tokens': ids.shape[1], 'output_tokens': len(completion),
            'limited': len(completion) >= OUTPUT_LIMIT or elapsed >= TIME_LIMIT,
            'lines': len(tokenizer.decode(completion, skip_special_tokens=True).splitlines())}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass  # Prompts and code are not written to access logs.

    def send_body(self, code, data, content_type='application/json; charset=utf-8'):
        if isinstance(data, dict):
            data = json.dumps(data, ensure_ascii=False).encode('utf-8')
        self.send_response(code)
        self.send_header('Content-Type', content_type)
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
        self.end_headers()
        self.wfile.write(data)

    def valid_host(self):
        if self.headers.get('Host') != '127.0.0.1:3002':
            self.send_body(403, {'error': '로컬 주소로 접속하세요.'})
            return False
        return True

    def do_GET(self):
        if not self.valid_host():
            return
        if self.path == '/api/health':
            self.send_body(200, dict(state))
            return
        if self.path == '/examples/task-manager.html':
            self.send_body(200, (ROOT / 'samples/generated-task-manager/original.html').read_bytes(), 'text/plain; charset=utf-8')
            return
        files = {'/': ('test-ui.html', 'text/html'), '/test-ui.js': ('test-ui.js', 'text/javascript'),
                 '/test-ui.css': ('test-ui.css', 'text/css')}
        if self.path not in files:
            self.send_body(404, {'error': 'Not found'})
            return
        name, kind = files[self.path]
        self.send_body(200, (ROOT / 'training' / name).read_bytes(), kind + '; charset=utf-8')

    def do_POST(self):
        if not self.valid_host():
            return
        if self.path != '/api/review':
            self.send_body(404, {'error': 'Not found'})
            return
        if (self.headers.get('Origin') != ORIGIN or self.headers.get('X-CodeCheck-Test') != '1'
                or self.headers.get('Content-Type', '').split(';')[0] != 'application/json'):
            self.send_body(403, {'error': '테스트 화면에서 요청하세요.'})
            return
        try:
            size = int(self.headers.get('Content-Length', '0'))
            if not 0 < size <= 700000:
                raise ValueError('요청 크기를 줄여 주세요.')
            self.connection.settimeout(15)
            payload = json.loads(self.rfile.read(size))
        except (ValueError, UnicodeError, TimeoutError):
            self.send_body(400, {'error': '올바른 크기의 JSON 입력이 필요합니다.'})
            return
        if state['phase'] != 'ready':
            self.send_body(503, {'error': state['message']})
            return
        if not generation_lock.acquire(blocking=False):
            self.send_body(409, {'error': '다른 답변을 생성 중입니다. 잠시 기다려 주세요.'})
            return
        state['busy'] = True
        try:
            result = generate(payload)
            self.send_body(200, result)
        except ValueError as error:
            self.send_body(400, {'error': str(error)})
        except Exception:
            traceback.print_exc()
            self.send_body(500, {'error': '생성에 실패했습니다. GPU 여유 메모리와 서버 로그를 확인하세요.'})
        finally:
            state['busy'] = False
            generation_lock.release()


if __name__ == '__main__':
    server = ThreadingHTTPServer(('127.0.0.1', 3002), Handler)
    threading.Thread(target=load_model, daemon=True).start()
    print('Manual test UI: ' + ORIGIN, flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
