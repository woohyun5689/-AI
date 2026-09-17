import { z } from 'zod';

export const EMPTY_PLAN_MESSAGE =
  '실행할 검사 항목이 없습니다. 계획 JSON에 검사 단계를 추가하거나 AI 분석으로 계획을 생성하세요.';

export const limits = {
  files: 20,
  bytes: 1048576,
  tests: 10,
  steps: 20,
  stepMs: 5000,
  testMs: 30000,
  runMs: 120000,
} as const;
const short = z.string().min(1).max(1000);
const selector = z.string().min(1).max(200);
// Deliberately small CSS subset: tags, classes, IDs, attributes and descendant/child combinators.
export const cssPattern =
  /^(?:[a-zA-Z][\w-]*|[.#][\w-]+|\[[\w-]+(?:="[\w .-]+")?\])(?:[.#][\w-]+|\[[\w-]+(?:="[\w .-]+")?\]|[ >]+(?:[a-zA-Z][\w-]*|[.#][\w-]+|\[[\w-]+(?:="[\w .-]+")?\]))*$/;
export const TargetSchema = z.discriminatedUnion('by', [
  z
    .object({
      by: z.literal('role'),
      role: z.enum([
        'button',
        'textbox',
        'checkbox',
        'heading',
        'list',
        'listitem',
        'link',
        'status',
        'alert',
        'spinbutton',
        'combobox',
      ]),
      name: selector,
    })
    .strict(),
  z.object({ by: z.literal('label'), value: selector }).strict(),
  z.object({ by: z.literal('testId'), value: selector }).strict(),
  z
    .object({
      by: z.literal('css'),
      value: selector.regex(cssPattern, '지원하는 단순 CSS 선택자만 사용하세요.'),
    })
    .strict(),
]);
export const StepSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('openApp') }).strict(),
  z.object({ op: z.literal('reload') }).strict(),
  z.object({ op: z.literal('fill'), target: TargetSchema, value: z.string().max(2000) }).strict(),
  z.object({ op: z.literal('click'), target: TargetSchema }).strict(),
  z
    .object({
      op: z.literal('press'),
      target: TargetSchema,
      key: z.enum(['Enter', 'Tab', 'Escape', 'ArrowUp', 'ArrowDown', 'Space', 'Backspace']),
    })
    .strict(),
  z.object({ op: z.literal('assertVisible'), target: TargetSchema }).strict(),
  z.object({ op: z.literal('assertHidden'), target: TargetSchema }).strict(),
  z
    .object({
      op: z.literal('assertText'),
      target: TargetSchema,
      value: z.string().max(2000),
      match: z.enum(['exact', 'contains']),
    })
    .strict(),
  z
    .object({
      op: z.literal('assertCount'),
      target: TargetSchema,
      value: z.number().int().min(0).max(1000),
    })
    .strict(),
  z
    .object({ op: z.literal('assertValue'), target: TargetSchema, value: z.string().max(2000) })
    .strict(),
]);
export const RequirementSchema = z
  .object({
    id: z.string().regex(/^REQ-\d{3}$/),
    source: short,
    behavior: short,
    status: z.enum(['testable', 'needs_clarification', 'unsupported']),
    reason: z.string().max(1000),
    questions: z.array(short).max(5),
  })
  .strict();
export const PlanSchema = z
  .object({
    requirements: z.array(RequirementSchema).min(1).max(20),
    tests: z
      .array(
        z
          .object({
            testId: z.string().regex(/^TEST-\d{3}$/),
            requirementId: z.string().regex(/^REQ-\d{3}$/),
            title: short,
            preconditions: z.array(z.enum(['fresh_context'])).length(1),
            inputs: z.array(z.string().max(2000)).max(10),
            expected: short,
            steps: z.array(StepSchema).min(2).max(limits.steps),
          })
          .strict(),
      )
      .max(limits.tests),
  })
  .strict();
export type Plan = z.infer<typeof PlanSchema>;
export type Step = z.infer<typeof StepSchema>;
export type Target = z.infer<typeof TargetSchema>;
export const FileSchema = z
  .object({ path: z.string().min(1).max(180), content: z.string().max(limits.bytes) })
  .strict();
export const RevisionInputSchema = z
  .object({
    files: z.array(FileSchema).min(1).max(limits.files),
    requirements: z.string().min(1).max(12000),
    label: z.string().min(1).max(80),
    demoId: z.string().max(30).optional(),
  })
  .strict();
export type SourceFile = z.infer<typeof FileSchema>;
export type Status = 'passed' | 'failed' | 'inconclusive' | 'not_run';
export type StepResult = {
  index: number;
  op: string;
  status: Status;
  expected?: unknown;
  actual?: unknown;
  message: string;
  durationMs: number;
};
export type TestResult = {
  testId: string;
  requirementId: string;
  title: string;
  status: Status;
  message: string;
  durationMs: number;
  assertions: number;
  steps: StepResult[];
  console: string[];
  before?: string;
  after?: string;
  checkpoints?: { name: string; label: string; step: number }[];
};
export type RunEvent = { time: string; type: string; message: string; testId?: string };
export type StaticFinding = {
  kind: 'confirmed' | 'suspected';
  file: string;
  line?: number;
  message: string;
  source: string;
};
export type Revision = {
  id: string;
  createdAt: string;
  label: string;
  files: SourceFile[];
  requirements: string;
  requirementsVersion: string;
  codeHash: string;
  builtin?: { id: string; variant: 'bug' | 'fixed' };
  findings: StaticFinding[];
};
export type PlanRecord = {
  id: string;
  revisionId: string;
  requirementsVersion: string;
  plan: Plan;
  planHash: string;
  approved: boolean;
  warnings: string[];
  provider: string;
  createdAt: string;
};
export type Run = {
  id: string;
  revisionId: string;
  planId: string;
  codeHash: string;
  planHash: string;
  requirementsVersion: string;
  environment: string;
  state: 'queued' | 'running' | 'completed' | 'cancelled';
  createdAt: string;
  finishedAt?: string;
  results: TestResult[];
  events: RunEvent[];
};
export type SessionData = {
  createdAt: string;
  revisions: Revision[];
  plans: PlanRecord[];
  runs: Run[];
  aiCalls: number;
};
export const statusLabels: Record<Status, string> = {
  passed: '검사 통과',
  failed: '실패 재현',
  inconclusive: '확인 필요',
  not_run: '미실행',
};
export function summary(run: Run) {
  return run.results.reduce((s, r) => ({ ...s, [r.status]: s[r.status] + 1 }), {
    passed: 0,
    failed: 0,
    inconclusive: 0,
    not_run: 0,
  });
}
export function compareRuns(before: Run, after: Run) {
  if (
    before.planHash !== after.planHash ||
    before.requirementsVersion !== after.requirementsVersion
  )
    throw new Error(
      '검사 기준이 달라 비교할 수 없습니다. 두 리비전을 같은 계획으로 다시 검사하세요.',
    );
  if (before.state !== 'completed' || after.state !== 'completed')
    throw new Error('완료된 실행만 비교할 수 있습니다.');
  return after.results.map((r) => {
    const old = before.results.find(
      (t) => t.testId === r.testId && t.requirementId === r.requirementId,
    );
    return {
      testId: r.testId,
      title: r.title,
      before: old?.status ?? 'not_run',
      after: r.status,
      change:
        !old ||
        ['not_run', 'inconclusive'].includes(r.status) ||
        ['not_run', 'inconclusive'].includes(old.status)
          ? '판정 불가'
          : old.status === 'failed' && r.status === 'passed'
            ? '해결된 실패'
            : old.status === 'failed' && r.status === 'failed'
              ? '유지된 실패'
              : old.status === 'passed' && r.status === 'failed'
                ? '새로 발생한 실패'
                : '통과 유지',
    };
  });
}
