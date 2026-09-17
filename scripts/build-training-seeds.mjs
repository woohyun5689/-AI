// Execute only CodeCheck's own authored fixtures, never downloaded corpus code.
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { load } from 'cheerio';
import { samples } from '../dist/server/samples/index.js';
import { compileLocalPlan } from '../dist/server/server/local-ai.js';
import { execute } from '../dist/server/runner/engine.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const folder = path.join(root, 'work/training-data/codecheck-20260917/seeds');
await mkdir(folder, { recursive: true });
const sourceHash = createHash('sha256')
  .update(await readFile(path.join(root, 'samples/index.ts')))
  .digest('hex');
const records = [];
for (const sample of samples) {
  for (const variant of ['bug', 'fixed']) {
    const files = sample[variant],
      $ = load(files.find((f) => f.path === 'index.html').content);
    const selector = (target) => {
      if (target.by === 'css') return target.value;
      if (target.by === 'testId') return `[data-testid="${target.value}"]`;
      if (target.by === 'label') {
        const id = $('label')
          .filter((_, el) => $(el).text() === target.value)
          .attr('for');
        assert(id);
        return '#' + id;
      }
      const element = $(target.role === 'button' ? 'button' : `[role="${target.role}"]`).filter(
        (_, el) => ($(el).attr('aria-label') ?? $(el).text()) === target.name,
      );
      assert.equal(element.length, 1);
      const id = element.attr('id');
      if (id) return '#' + id;
      assert.equal($(`[role="${target.role}"]`).length, 1);
      return `[role="${target.role}"]`;
    };
    const output = {
      requirements: sample.plan.requirements.map((r, index) => ({
        index: index + 1,
        status: r.status,
        reason: r.reason,
        questions: r.questions,
        tests: sample.plan.tests
          .filter((t) => t.requirementId === r.id)
          .map((t) => ({
            title: t.title,
            expected: t.expected,
            steps: t.steps.map((s) => ({
              op: s.op,
              selector: s.target ? selector(s.target) : '',
              value: 'value' in s ? String(s.value) : 'key' in s ? s.key : '',
            })),
          })),
      })),
    };
    const plan = compileLocalPlan(output, sample.requirements);
    const results = [];
    await execute({ files, plan }, (event) => {
      if (event.type === 'result') results.push(event.result);
    });
    const expected =
      variant === 'fixed'
        ? sample.plan.tests.map(() => 'passed')
        : sample.id === 'memo'
          ? ['passed', 'failed', 'passed']
          : ['failed'];
    assert.deepEqual(
      results.map((r) => r.status),
      expected,
    );
    records.push({
      id: `codecheck-${sample.id}-${variant}`,
      task: 'requirements_to_local_plan',
      repositoryGroup: `codecheck-${sample.id}`,
      split: 'seed_only',
      input: {
        requirements: sample.requirements
          .split('\n')
          .filter(Boolean)
          .map((text, index) => ({ index: index + 1, text })),
        files,
      },
      output,
      provenance: {
        source: 'samples/index.ts',
        sha256: sourceHash,
        kind: 'project-authored synthetic fixture',
        independentProblems: 3,
        variant,
      },
      quality: { schemaValidated: true, browserExecuted: true, modelGenerated: false },
      results,
    });
    console.log(sample.id + ' ' + variant + ' ' + results.map((r) => r.status).join(','));
  }
}
await writeFile(
  path.join(folder, 'codecheck-korean-verified.jsonl'),
  records.map((r) => JSON.stringify(r)).join('\n') + '\n',
);
console.log(
  'Saved ' + records.length + ' Korean local-plan examples from 3 authored applications.',
);
