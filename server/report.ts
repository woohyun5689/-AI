import { summary, type Run, type Revision, type PlanRecord } from '../shared/schema.js';
export function report(run: Run, revision: Revision, plan: PlanRecord, includeCode = false) {
  const { files, ...revisionInfo } = revision;
  return {
    product: 'CodeCheck',
    scope: '승인된 정적 웹앱 검사만 검증합니다. 버그 부재나 전체 안전성을 보증하지 않습니다.',
    summary: summary(run),
    run,
    plan,
    revision: { ...revisionInfo, ...(includeCode ? { files } : {}) },
  };
}
const safe = (s: unknown) =>
  String(typeof s === 'string' ? s : JSON.stringify(s))
    .replace(
      /[<>&`|]/g,
      (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '`': '&#96;', '|': '&#124;' })[c]!,
    )
    .replace(/\n/g, ' ');
export function markdown(data: ReturnType<typeof report>) {
  const { run } = data;
  return [
    `# CodeCheck 실행 보고서`,
    '',
    data.scope,
    '',
    `실행 ID: ${run.id}`,
    `생성: ${run.createdAt}`,
    `코드 해시: ${run.codeHash}`,
    `계획 해시: ${run.planHash}`,
    `요구사항 버전: ${run.requirementsVersion}`,
    `환경: ${safe(run.environment)}`,
    '',
    `통과 ${data.summary.passed} · 실패 ${data.summary.failed} · 확인 필요 ${data.summary.inconclusive} · 미실행 ${data.summary.not_run}`,
    '',
    ...run.results.flatMap((r) => [
      `## ${r.testId} · ${safe(r.title)}`,
      `요구사항: ${r.requirementId} · 상태: ${r.status} · ${r.durationMs}ms`,
      safe(r.message),
      '',
      '| 단계 | 명령 | 상태 | 기대 | 실제 |',
      '|---|---|---|---|---|',
      ...r.steps.map(
        (s) =>
          `| ${s.index + 1} | ${s.op} | ${s.status} | ${safe(s.expected ?? '')} | ${safe(s.actual ?? '')} |`,
      ),
      '',
      ...r.console.map((c) => `콘솔: ${safe(c)}`),
      ...(r.before ? [`실행 전 증거: ${r.before}`] : []),
      ...(r.checkpoints ?? []).map((c) => `${safe(c.label)} 증거 (단계 ${c.step}): ${c.name}`),
      ...(r.after ? [`실행 후 증거: ${r.after}`] : []),
      '',
    ]),
    '## 정적 분석 (동적 실패 건수와 별도)',
    ...data.revision.findings.map(
      (f) => `${safe(f.file)}:${f.line ?? '?'} — ${safe(f.source)} — ${safe(f.message)}`,
    ),
    '',
    '## 실행 로그',
    ...run.events.map((e) => `${e.time} ${safe(e.message)}`),
    ...(data.revision.files
      ? [
          '',
          '## 원문 코드 (사용자 선택으로 포함)',
          ...data.revision.files.flatMap((f) => [
            `### ${safe(f.path)}`,
            '<pre>',
            safe(f.content),
            '</pre>',
          ]),
        ]
      : []),
  ].join('\n');
}
