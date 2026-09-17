import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const root = fileURLToPath(new URL('../', import.meta.url));
const folder = path.join(root, 'work/training-data/codecheck-20260917');
const stats = JSON.parse(await readFile(path.join(folder, 'stats.json'), 'utf8'));
const manifest = JSON.parse(await readFile(path.join(folder, 'manifest.json'), 'utf8'));
const hash = async (file) => {
  const h = createHash('sha256');
  for await (const chunk of createReadStream(file)) h.update(chunk);
  return h.digest('hex');
};
for (const source of manifest.files)
  assert.equal(await hash(path.join(folder, source.path)), source.sha256, source.path);
const ids = new Set(),
  groups = new Map(),
  repositories = new Map(),
  prepared = [];
for (const split of ['train', 'validation', 'test']) {
  let count = 0;
  const file = path.join(folder, `prepared/${split}.jsonl`);
  for await (const text of createInterface({
    input: createReadStream(file),
    crlfDelay: Infinity,
  })) {
    const row = JSON.parse(text);
    assert.equal(row.split, split);
    assert.equal(row.quality.executed, false);
    assert(row.input.code && row.output.code && row.instruction && row.provenance.commit);
    assert(!ids.has(row.id), 'Duplicate record across splits');
    ids.add(row.id);
    assert.equal(
      row.id,
      'commitpackft-' +
        createHash('sha256')
          .update(row.input.code + '\0' + row.output.code)
          .digest('hex'),
    );
    for (const [map, keys] of [
      [groups, [row.repositoryGroup]],
      [repositories, row.provenance.repositories],
    ])
      for (const key of keys) {
        if (map.has(key)) assert.equal(map.get(key), split, 'Repository leakage');
        map.set(key, split);
      }
    count++;
  }
  assert.equal(count, stats.splits[split]);
  prepared.push({ path: `prepared/${split}.jsonl`, rows: count, sha256: await hash(file) });
}
assert.equal(ids.size, stats.accepted);
assert.equal(
  stats.rawRows,
  stats.accepted + Object.values(stats.rejected).reduce((a, b) => a + b, 0),
);
const seeds = (await readFile(path.join(folder, 'seeds/codecheck-korean-verified.jsonl'), 'utf8'))
  .trim()
  .split('\n')
  .map(JSON.parse);
assert.equal(seeds.length, 6);
for (const row of seeds) {
  assert(row.quality.browserExecuted && row.quality.schemaValidated);
  assert(row.results.every((r) => ['passed', 'failed'].includes(r.status)));
}
const result = {
  verifiedAt: new Date().toISOString(),
  sourceFiles: manifest.files.length,
  downloadedBytes: manifest.files.reduce((sum, f) => sum + f.bytes, 0),
  prepared,
  uniqueRecords: ids.size,
  repositoryGroups: groups.size,
  repositories: repositories.size,
  exactDuplicateAcrossSplits: 0,
  repositoryOverlapAcrossSplits: 0,
  nearDuplicateScan: false,
  publicCorpusExecution: false,
  seedRows: seeds.length,
  independentSeedApplications: 3,
  modelTrainingPerformed: false,
};
await writeFile(path.join(folder, 'verification.json'), JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));
