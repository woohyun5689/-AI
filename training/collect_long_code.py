from pathlib import Path
import urllib.request,json,hashlib,time,re,collections
root=Path(__file__).resolve().parents[1]
out=root/'work/long-code-data/codefeedback';out.mkdir(parents=True,exist_ok=True)
revision='a08c213a9748c66c15d0225814be80a2e77adf4a';base='https://huggingface.co/datasets/m-a-p/CodeFeedback-Filtered-Instruction/resolve/'+revision+'/'
for name in ['README.md','CodeFeedback-Filtered-Instruction.jsonl']:
 path=out/name
 if not path.exists():
  last=time.monotonic();size=0
  with urllib.request.urlopen(base+name,timeout=60) as response,path.with_suffix(path.suffix+'.partial').open('wb') as f:
   while chunk:=response.read(4*1024*1024):
    f.write(chunk);size+=len(chunk)
    if time.monotonic()-last>20:print('Downloaded',size,'bytes',flush=True);last=time.monotonic()
  path.with_suffix(path.suffix+'.partial').rename(path)
print('Downloaded dataset revision',revision,flush=True)
manifest={'source':'m-a-p/CodeFeedback-Filtered-Instruction','revision':revision,'url':base,'license':'apache-2.0 (dataset card)','files':[]}
for path in out.iterdir():
 if path.is_file() and path.name in ['README.md','CodeFeedback-Filtered-Instruction.jsonl']:
  h=hashlib.sha256()
  with path.open('rb') as f:
   for chunk in iter(lambda:f.read(8*1024*1024),b''):h.update(chunk)
  manifest['files'].append({'name':path.name,'bytes':path.stat().st_size,'sha256':h.hexdigest()})
(out/'manifest.json').write_text(json.dumps(manifest,indent=2),encoding='utf-8')
counts=collections.Counter();selected=[]
with (out/'CodeFeedback-Filtered-Instruction.jsonl').open(encoding='utf-8') as f:
 for line in f:
  row=json.loads(line);counts['all']+=1
  blocks=re.findall(r'```[^\n]*\n(.*?)```',row['answer'],re.S)
  code=max(blocks,key=lambda x:len(x.splitlines()),default=row['answer'])
  lines=len(code.splitlines());nonblank=sum(bool(x.strip()) for x in code.splitlines())
  if lines>=200 and nonblank>=120:
   counts['200plus']+=1;counts[row.get('lang','unknown')]+=1
   selected.append({**row,'code':code,'code_lines':lines,'nonblank_lines':nonblank})
(out/'long-candidates.jsonl').write_text(''.join(json.dumps(r,ensure_ascii=False)+'\n' for r in selected),encoding='utf-8')
print(json.dumps(dict(counts),ensure_ascii=False),flush=True)
print('Longest',sorted([(r['code_lines'],r['lang'],len(r['code'])) for r in selected],reverse=True)[:8],flush=True)

expected={'CodeFeedback-Filtered-Instruction.jsonl':'6dd3f7797cd86a7e437de660ad259c50835812f8e309d893f09de77b2ee80063','README.md':'1842787cdd4c324bacbc7e44239af3561d70e32a82b4ff27c2506ebaf1392de8'}
for item in manifest['files']:
 if item['sha256'] != expected[item['name']]: raise RuntimeError('Pinned upstream hash mismatch: '+item['name'])
