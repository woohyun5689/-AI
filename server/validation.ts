import { createHash } from 'node:crypto';
import { parse } from 'acorn';
import { load } from 'cheerio';
import { PlanSchema, type Plan, type SourceFile, type StaticFinding } from '../shared/schema.js';

export function canonical(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object')
    return (
      '{' +
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b, 'en'))
        .map(([k, v]) => JSON.stringify(k) + ':' + canonical(v))
        .join(',') +
      '}'
    );
  return JSON.stringify(value);
}
export function hash(value: unknown) {
  return createHash('sha256').update(canonical(value)).digest('hex');
}
export function codeHash(files: SourceFile[]) {
  return hash([...files].sort((a, b) => a.path.localeCompare(b.path, 'en')));
}
export function validateFiles(files: SourceFile[], maxFiles = 20, maxBytes = 1048576) {
  if (!files.length || files.length > maxFiles)
    throw new Error(`파일 수는 1~${maxFiles}개여야 합니다.`);
  const seen = new Set<string>();
  let bytes = 0;
  for (const f of files) {
    if (
      f.path !== f.path.normalize('NFC') ||
      !/^(?:[A-Za-z0-9_가-힣-]+\/)*[A-Za-z0-9_가-힣-]+\.(?:html|css|js)$/.test(f.path)
    )
      throw new Error('경로는 상대 경로의 HTML·CSS·JS만 허용합니다.');
    if (f.path.split('/').some((p) => /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(p)))
      throw new Error('예약된 파일명입니다.');
    if (seen.has(f.path.toLowerCase())) throw new Error('중복 경로입니다.');
    seen.add(f.path.toLowerCase());
    if (/[\u0000\uFFFD]/u.test(f.content) || !f.content.isWellFormed())
      throw new Error('유효한 UTF-8 텍스트만 지원합니다.');
    bytes += Buffer.byteLength(f.content, 'utf8');
  }
  if (bytes > maxBytes) throw new Error(`코드 합계가 ${maxBytes}바이트를 초과합니다.`);
  if (!files.some((f) => f.path === 'index.html'))
    throw new Error('진입점 index.html이 필요합니다.');
  return files;
}
export function validatePlan(input: unknown, requirements: string): Plan {
  const p = PlanSchema.parse(input);
  if (
    new Set(p.requirements.map((r) => r.id)).size !== p.requirements.length ||
    new Set(p.tests.map((t) => t.testId)).size !== p.tests.length
  )
    throw new Error('요구사항·검사 ID가 중복되었습니다.');
  for (const r of p.requirements) {
    if (!requirements.includes(r.source))
      throw new Error(`${r.id}: 원문에서 근거를 찾지 못했습니다.`);
    if (r.status !== 'testable' && !r.reason)
      throw new Error(`${r.id}: 검사 불가 이유가 필요합니다.`);
  }
  // Every nonempty user-authored line must be represented, never silently dropped.
  for (const line of requirements
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)) {
    if (!p.requirements.some((r) => r.source.includes(line)))
      throw new Error('요구사항 원문의 모든 줄을 계획에 포함하세요.');
  }
  for (const t of p.tests) {
    const r = p.requirements.find((r) => r.id === t.requirementId);
    if (!r || r.status !== 'testable')
      throw new Error(`${t.testId}: 검사 가능한 요구사항 ID가 필요합니다.`);
    if (t.steps[0].op !== 'openApp' || t.steps.slice(1).some((s) => s.op === 'openApp'))
      throw new Error('첫 단계에서만 openApp을 사용하세요.');
    if (!t.steps.some((s) => s.op.startsWith('assert')))
      throw new Error('명시적인 assertion이 최소 1개 필요합니다.');
  }
  return p;
}
export function targetWarnings(plan: Plan, files: SourceFile[]) {
  const $ = load(
    files
      .filter((f) => f.path.endsWith('.html'))
      .map((f) => f.content)
      .join('\n'),
  );
  const warnings = new Set<string>();
  for (const t of plan.tests)
    for (const s of t.steps) {
      if (!('target' in s)) continue;
      const target = s.target;
      let found = false;
      if (target.by === 'css') found = $(target.value).length > 0;
      if (target.by === 'testId')
        found = $('[data-testid]')
          .toArray()
          .some((el) => $(el).attr('data-testid') === target.value);
      if (target.by === 'label')
        found =
          $('label')
            .toArray()
            .some((el) => $(el).text().trim() === target.value) ||
          $('[aria-label]')
            .toArray()
            .some((el) => $(el).attr('aria-label') === target.value);
      if (target.by === 'role')
        found = $('*')
          .toArray()
          .some((el) => ($(el).attr('aria-label') || $(el).text().trim()) === target.name);
      if (!found)
        warnings.add(
          `${t.testId}: ${JSON.stringify(target)} 대상은 정적 HTML에서 확인되지 않았습니다. 동적 생성 대상인지 승인 전에 확인하세요.`,
        );
    }
  return [...warnings];
}
export function staticAnalysis(files: SourceFile[]): StaticFinding[] {
  const findings: StaticFinding[] = [];
  function check(file: string, source: string, lineOffset = 0, module = true) {
    try {
      parse(source, {
        ecmaVersion: 'latest',
        sourceType: module ? 'module' : 'script',
        locations: true,
      });
    } catch (e) {
      const err = e as Error & { loc?: { line: number } };
      findings.push({
        kind: 'confirmed',
        file,
        line: (err.loc?.line ?? 1) + lineOffset,
        message: err.message,
        source: 'Acorn 구문 분석 — 실행 결과와 별도',
      });
    }
  }
  for (const f of files) {
    if (f.path.endsWith('.js')) check(f.path, f.content);
    if (f.path.endsWith('.html')) {
      const $ = load(f.content);
      for (const el of $('script:not([src])').toArray()) {
        const type = $(el).attr('type');
        if (type && !['module', 'text/javascript', 'application/javascript'].includes(type))
          continue;
        const text = $(el).html() ?? '';
        const offset = f.content.indexOf(text);
        check(f.path, text, f.content.slice(0, offset).split('\n').length - 1, type === 'module');
      }
      if (
        $('script[src],link[href]')
          .toArray()
          .some((el) => /^(https?:)?\/\//.test($(el).attr('src') || $(el).attr('href') || ''))
      )
        findings.push({
          kind: 'suspected',
          file: f.path,
          message: '외부 리소스가 있습니다. 검사 환경에서는 외부 네트워크가 차단됩니다.',
          source: '정적 범위 점검',
        });
    }
  }
  return findings;
}
