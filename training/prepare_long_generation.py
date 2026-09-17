"""Select complete 200+ line web implementations for a separate generation pilot."""
import collections
import hashlib
import json
from pathlib import Path
import re
import shutil
import subprocess

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / 'work/long-code-data/codefeedback'
OUT = ROOT / 'work/training-long/data'
MODEL = ROOT / 'work/training-model/Qwen2.5-Coder-7B-Instruct-bnb-4bit'
SYSTEM = 'Write the complete implementation requested by the user. Return only the complete code without Markdown fences. Do not omit functions or use placeholders.'


def sha(value):
    return hashlib.sha256(value).hexdigest()


def shingles(text):
    tokens = re.findall(r'[A-Za-z_]+|\d+', text.lower())
    return set(zip(*(tokens[n:] for n in range(5))))


def main():
    from transformers import AutoTokenizer
    manifest = json.loads((SOURCE / 'manifest.json').read_text(encoding='utf-8'))
    for item in manifest['files']:
        if sha((SOURCE / item['name']).read_bytes()) != item['sha256']:
            raise RuntimeError('Source hash mismatch: ' + item['name'])
    candidates, counts = [], collections.Counter()
    secret = re.compile(r'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|\bAKIA[0-9A-Z]{16}\b|\bgh[pousr]_[A-Za-z0-9]{30,}\b|\bsk-[A-Za-z0-9_-]{32,}\b')
    with (SOURCE / 'CodeFeedback-Filtered-Instruction.jsonl').open(encoding='utf-8') as stream:
        for line in stream:
            row = json.loads(line)
            counts['source_rows'] += 1
            if row['lang'] not in {'javascript', 'html'}:
                continue
            blocks = re.findall(r'```[^\n]*\n(.*?)```', row['answer'], re.S)
            if len(blocks) > 1:
                counts['multiple_code_blocks'] += 1
                continue
            code = (blocks[0] if blocks else row['answer']).strip()
            language = 'html' if re.search(r'<html[\s>]', code, re.I) else 'javascript'
            if language == 'html':
                full = re.search(r'(?:<!doctype[^>]*>\s*)?<html[\s>].*</html>', code, re.I | re.S)
                if not full:
                    continue
                code = full.group(0)
            lines = code.splitlines()
            nonblank = sum(bool(s.strip()) for s in lines)
            if len(lines) < 200 or nonblank < 120:
                continue
            counts['long_web_candidates'] += 1
            if secret.search(code + row['query']):
                counts['credential_pattern'] += 1
                continue
            if re.search(r'\bTODO\b|your code here|rest of (?:the )?code|implementation goes here|^\s*\.\.\.\s*$|(?://|<!--)\s*\.\.\.|add more .*here|implement .*here', code, re.I | re.M):
                counts['placeholder'] += 1
                continue
            candidates.append({'code': code, 'language': language, 'query': row['query'],
                'resource': row['resource'], 'code_lines': len(lines), 'nonblank_lines': nonblank})
    parsed = subprocess.run(['node', str(ROOT / 'training/check_training_syntax.mjs')],
        input=json.dumps(candidates), capture_output=True, text=True, encoding='utf-8', check=True)
    syntax = json.loads(parsed.stdout)
    tokenizer = AutoTokenizer.from_pretrained(str(MODEL), local_files_only=True, trust_remote_code=False)
    examples, exact = [], set()
    for row, result in zip(candidates, syntax):
        if not result['valid']:
            counts['syntax_or_external_assets'] += 1
            continue
        code_key = sha(re.sub(r'\s+', '', row['code']).encode())
        if code_key in exact:
            counts['duplicate_code'] += 1
            continue
        exact.add(code_key)
        messages = [{'role': 'system', 'content': SYSTEM}, {'role': 'user', 'content': row['query']}]
        prefix = tokenizer.apply_chat_template(messages, tokenize=True, add_generation_prompt=True)
        messages.append({'role': 'assistant', 'content': row['code']})
        tokens = tokenizer.apply_chat_template(messages, tokenize=True, add_generation_prompt=False)
        if len(tokens) > 2048:
            counts['over_2048_tokens_not_truncated'] += 1
            continue
        assert tokens[:len(prefix)] == prefix
        examples.append({**row, 'id': sha((row['query'] + '\0' + row['code']).encode()),
            'messages': messages, 'input_ids': tokens, 'labels': [-100]*len(prefix) + tokens[len(prefix):]})
    # Group near-duplicate requirements and implementation templates before splitting.
    parent = list(range(len(examples)))
    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i
    code_sets = [shingles(r['code']) for r in examples]
    query_sets = [shingles(r['query']) for r in examples]
    for i in range(len(examples)):
        for j in range(i):
            similarities = [len(a & b)/max(1, len(a | b)) for a, b in
                [(code_sets[i], code_sets[j]), (query_sets[i], query_sets[j])]]
            if max(similarities) >= 0.55:
                parent[find(i)] = find(j)
    groups = collections.defaultdict(list)
    for i, row in enumerate(examples):
        groups[find(i)].append(row)
    groups = sorted(groups.values(), key=lambda g: min(r['id'] for r in g))
    if len(groups) < 4 or len(examples) < 10:
        raise RuntimeError(f'Too few distinct long examples: {len(examples)} rows / {len(groups)} groups')
    validation, train = [], []
    validation_groups = set()
    for language in ['javascript', 'html']:
        match = next((i for i, group in enumerate(groups) if any(r['language'] == language for r in group)), None)
        if match is not None:
            validation_groups.add(match)
    for i in range(len(groups)):
        if len(validation_groups) >= 5:
            break
        validation_groups.add(i)
    for i, group in enumerate(groups):
        group_id = min(r['id'] for r in group)
        for row in group:
            row['repositoryGroup'] = group_id  # Historical trainer field; here it is a similarity group.
            row['provenance'] = {'dataset': manifest['source'], 'revision': manifest['revision'],
                'resource': row['resource'], 'license': 'apache-2.0 (dataset card)',
                'quality': 'syntax checked; behavior and requirement satisfaction not execution verified'}
        (validation if i in validation_groups else train).extend(group)
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / 'licenses').mkdir(exist_ok=True)
    shutil.copy2(SOURCE / 'README.md', OUT / 'licenses/DATASET-CARD.md')
    license_hash = sha((OUT / 'licenses/DATASET-CARD.md').read_bytes())
    summary = {'task': 'long_code_generation_pilot', 'min_code_lines': 200, 'max_sequence_length': 2048,
        'full_answers_preserved': True, 'source': manifest, 'selection': dict(counts),
        'similarity_groups': len(groups), 'split_unit': 'connected code/query 5-gram similarity groups, threshold 0.55',
        'quality': 'Syntax-only filtering. Not an execution-verified gold dataset.', 'splits': {}}
    for split, rows in [('train', train), ('validation', validation)]:
        for row in rows:
            row['licenseAudit'] = {'file': 'licenses/DATASET-CARD.md', 'sha256': license_hash,
                'scope': 'dataset card license and upstream resource recorded; individual answer rights not independently audited'}
        destination = OUT / (split + '.jsonl')
        destination.write_text(''.join(json.dumps(r, ensure_ascii=False)+'\n' for r in rows), encoding='utf-8')
        summary['splits'][split] = {'rows': len(rows), 'sha256': sha(destination.read_bytes()),
            'tokens': sum(len(r['input_ids']) for r in rows),
            'min_lines': min(r['code_lines'] for r in rows), 'max_lines': max(r['code_lines'] for r in rows),
            'max_tokens': max(len(r['input_ids']) for r in rows),
            'languages': dict(collections.Counter(r['language'] for r in rows))}
    assert not {r['repositoryGroup'] for r in train} & {r['repositoryGroup'] for r in validation}
    (OUT / 'dataset.json').write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(summary, ensure_ascii=False, indent=2), flush=True)


if __name__ == '__main__':
    main()
