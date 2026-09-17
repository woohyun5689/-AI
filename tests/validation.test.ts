import { describe, it, expect } from 'vitest';
import { samples } from '../samples/index.js';
import {
  canonical,
  codeHash,
  hash,
  staticAnalysis,
  validateFiles,
  validatePlan,
} from '../server/validation.js';
import { StepSchema, compareRuns, type Revision, type Run } from '../shared/schema.js';
import { DemoPlanProvider, LiveAiProvider, aiError } from '../server/ai.js';
import { dockerArgs, hostEnvironment } from '../server/adapters.js';
import { report, markdown } from '../server/report.js';
describe('contracts and security boundaries', () => {
  it.each([
    '../app.js',
    '/root.js',
    'a/../../app.js',
    'C:\\app.js',
    '.env',
    'package.json',
    'app.exe',
    'a%2fapp.js',
    'a//app.js',
    'con.js',
  ])('rejects unsafe path %s', (name) =>
    expect(() =>
      validateFiles([
        { path: 'index.html', content: '' },
        { path: name, content: '' },
      ]),
    ).toThrow(),
  );
  it('validates duplicates, bytes, count, encoding, entrypoint and nested relative resources', () => {
    expect(() =>
      validateFiles([
        { path: 'index.html', content: '' },
        { path: 'INDEX.html', content: '' },
      ]),
    ).toThrow(/중복/);
    expect(() => validateFiles([{ path: 'index.html', content: '한글' }], 20, 5)).toThrow(/바이트/);
    expect(() => validateFiles([{ path: 'index.html', content: '\uFFFD' }])).toThrow(/UTF/);
    expect(() => validateFiles([{ path: 'app.js', content: '' }])).toThrow(/index/);
    expect(() =>
      validateFiles(Array.from({ length: 21 }, (_, i) => ({ path: `${i}.html`, content: '' }))),
    ).toThrow();
    expect(
      validateFiles([
        { path: 'index.html', content: '' },
        { path: 'assets/app.js', content: '' },
      ]),
    ).toHaveLength(2);
  });
  it.each([
    { op: 'evaluate', code: 'alert(1)' },
    { op: 'openApp', url: 'http://127.0.0.1' },
    { op: 'press', target: { by: 'css', value: '#x' }, key: 'Control+L' },
    { op: 'click', target: { by: 'css', value: 'body:has(*)' } },
  ])('rejects executable/unsupported commands', (value) =>
    expect(StepSchema.safeParse(value).success).toBe(false),
  );
  it('semantic validation rejects unknown references, omitted requirements and changed raw evidence', () => {
    const p = structuredClone(samples[0].plan);
    p.tests[0].requirementId = 'REQ-999';
    expect(() => validatePlan(p, samples[0].requirements)).toThrow(/ID/);
    expect(() => validatePlan(samples[0].plan, '다른 요구사항')).toThrow(/원문/);
    expect(() =>
      validatePlan(samples[0].plan, samples[0].requirements + '\n추가 요구사항'),
    ).toThrow(/모든 줄/);
  });
  it('hashing normalizes object key and file order, detects plan changes', () => {
    expect(canonical({ b: 2, a: 1 })).toBe(canonical({ a: 1, b: 2 }));
    expect(codeHash(samples[0].bug)).toBe(codeHash([...samples[0].bug].reverse()));
    const p = structuredClone(samples[0].plan);
    p.tests[0].expected += 'changed';
    expect(hash(p)).not.toBe(hash(samples[0].plan));
    const run = {
      state: 'completed',
      planHash: 'a',
      requirementsVersion: 'r',
      results: [],
    } as unknown as Run;
    expect(() => compareRuns(run, { ...run, planHash: 'b' })).toThrow(/달라/);
    expect(() => compareRuns(run, { ...run, state: 'running' })).toThrow(/완료/);
  });
  it('reports only narrow parser-confirmed findings and valid inline line positions', () => {
    expect(staticAnalysis([{ path: 'app.js', content: 'const = ;' }])[0]).toMatchObject({
      kind: 'confirmed',
      file: 'app.js',
      line: 1,
    });
    expect(
      staticAnalysis([
        { path: 'index.html', content: '<html>\n<script>\nconst = ;\n</script></html>' },
      ])[0].line,
    ).toBe(3);
    expect(staticAnalysis(samples[0].fixed)).toEqual([]);
  });
  it('demo mode does not pretend to understand arbitrary requirements', async () => {
    const revision = {
      requirements: '잘 동작해야 한다.\nDB에 저장해야 한다.',
      files: samples[0].bug,
    } as Revision;
    const p = await new DemoPlanProvider().analyze(revision);
    expect(p.tests).toEqual([]);
    expect(p.requirements.every((r) => r.status === 'needs_clarification')).toBe(true);
  });
  it('AI missing credentials and invalid output errors are explicit without network calls', async () => {
    await expect(
      new LiveAiProvider(undefined, undefined).analyze({} as Revision),
    ).rejects.toMatchObject({ code: 'AI_KEY_MISSING' });
    await expect(
      new LiveAiProvider('fake-test-key', undefined).analyze({} as Revision),
    ).rejects.toMatchObject({ code: 'AI_MODEL_MISSING' });
    expect(aiError(new SyntaxError('invalid JSON')).code).toBe('AI_INVALID_JSON');
  });
  it('isolated adapter uses constrained network, user, resources, readonly input, no host secrets', () => {
    const args = dockerArgs('safe-job', '/data/session/job/input');
    expect(args).toContain('none');
    expect(args).toContain('1000:1000');
    expect(args).toContain('--read-only');
    expect(args).toContain('--pids-limit');
    expect(args).toContain('ALL');
    expect(args.join(' ')).not.toMatch(/no-sandbox|privileged|docker.sock|--env|ipc=host/);
    expect(Object.keys(hostEnvironment())).not.toContain('OPENAI_API_KEY');
  });
  it('exports current run and excludes source by default', () => {
    const revision = { ...samples[0], files: samples[0].bug, findings: [] } as unknown as Revision;
    const plan = { plan: samples[0].plan } as Parameters<typeof report>[2];
    const run = {
      id: 'run-evidence',
      results: [],
      events: [],
      planHash: 'exact-hash',
      codeHash: 'code-hash',
    } as unknown as Run;
    expect(report(run, revision, plan).revision).not.toHaveProperty('files');
    expect(report(run, revision, plan, true).revision.files).toEqual(samples[0].bug);
    expect(markdown(report(run, revision, plan))).toContain('exact-hash');
  });
});
