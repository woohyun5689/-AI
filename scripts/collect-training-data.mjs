import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const destination = path.join(root, 'work/training-data/codecheck-20260917');
const cpRevision = 'fc56fe33c030c6daa414c2b112c932b8eed085e6';
const heRevision = '9a41762f73a8cb23bb5811b73d5aab164efcf378';
const pwRevision = 'f42448423652de3c28e3396f2f7fc7ee81275c28';
const languages = ['javascript', 'typescript', 'html', 'css', 'jsx', 'scss'];
const allowedLicenses = new Set([
  'mit',
  'apache-2.0',
  'bsd-2-clause',
  'bsd-3-clause',
  'isc',
  'cc0-1.0',
  'unlicense',
]);
const manifest = {
  collectedAt: new Date().toISOString(),
  files: [],
  sources: {
    commitpackft: {
      url: 'https://huggingface.co/datasets/bigcode/commitpackft',
      revision: cpRevision,
      role: 'code-edit training candidates; individual license labels require upstream notice review',
    },
    playwright: {
      url: 'https://github.com/microsoft/playwright',
      revision: pwRevision,
      license: 'Apache-2.0',
      role: 'browser testing reference source; not standalone runnable fixtures',
    },
    humanevalpack: {
      url: 'https://huggingface.co/datasets/bigcode/humanevalpack',
      revision: heRevision,
      license: 'MIT',
      role: 'evaluation only; excluded from training',
    },
  },
};
const digest = (value) => createHash('sha256').update(value).digest('hex');
async function* lines(file) {
  let pending = '';
  for await (const chunk of createReadStream(file, { encoding: 'utf8' })) {
    pending += chunk;
    let end;
    while ((end = pending.indexOf('\n')) >= 0) {
      yield pending.slice(0, end).replace(/\r$/, '');
      pending = pending.slice(end + 1);
    }
  }
  if (pending) yield pending;
}
async function fileHash(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}
async function download(url, relative) {
  const target = path.resolve(destination, relative);
  if (!target.startsWith(destination + path.sep)) throw Error('Invalid destination');
  await mkdir(path.dirname(target), { recursive: true });
  const receipt = target + '.receipt.json';
  try {
    const cached = JSON.parse(await readFile(receipt, 'utf8'));
    if (cached.url === url && cached.sha256 === (await fileHash(target))) {
      manifest.files.push(cached);
      return target;
    }
  } catch {
    /* Missing or incomplete downloads are replaced only after validation. */
  }
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(300000) });
      if (!response.ok || !response.body) throw Error(`Download HTTP ${response.status}`);
      let size = 0;
      await pipeline(
        Readable.fromWeb(response.body),
        new Transform({
          transform(chunk, encoding, next) {
            size += chunk.length;
            next(size > 256 * 1024 * 1024 ? Error('File size cap exceeded') : null, chunk);
          },
        }),
        createWriteStream(target + '.part'),
      );
      if (!size) throw Error('Empty download');
      await rename(target + '.part', target);
      const entry = { path: relative, url, bytes: size, sha256: await fileHash(target) };
      await writeFile(receipt, JSON.stringify(entry, null, 2));
      manifest.files.push(entry);
      return target;
    } catch (error) {
      if (attempt === 2) throw error;
      await new Promise((resolve) => setTimeout(resolve, 1000 * (attempt + 1)));
    }
  }
}
async function group(items, fn, width = 4) {
  for (let i = 0; i < items.length; i += width) {
    const results = await Promise.allSettled(items.slice(i, i + width).map(fn));
    for (const r of results) if (r.status === 'rejected') throw r.reason;
  }
}
await mkdir(destination, { recursive: true });
await group(
  languages,
  async (language) => {
    await download(
      `https://huggingface.co/datasets/bigcode/commitpackft/resolve/${cpRevision}/data/${language}/data.jsonl`,
      `raw/commitpackft/${language}.jsonl`,
    );
    console.log('Downloaded CommitPackFT ' + language);
  },
  2,
);
await download(
  `https://huggingface.co/datasets/bigcode/commitpackft/resolve/${cpRevision}/README.md`,
  'licenses/CommitPackFT-DATASET-CARD.md',
);
await download(
  `https://huggingface.co/datasets/bigcode/humanevalpack/resolve/${heRevision}/README.md`,
  'licenses/HumanEvalPack-DATASET-CARD.md',
);
await download(
  'https://raw.githubusercontent.com/bigcode-project/octopack/e17a8f6470264286bc6a52eb8263582083bf3bf6/LICENSE',
  'licenses/OctoPack-LICENSE',
);
await download(
  `https://huggingface.co/datasets/bigcode/humanevalpack/resolve/${heRevision}/js/test-00000-of-00001.parquet`,
  'evaluation/humanevalpack-js.parquet',
);
const parquet = await readFile(path.join(destination, 'evaluation/humanevalpack-js.parquet'));
if (parquet.subarray(0, 4).toString() !== 'PAR1' || parquet.subarray(-4).toString() !== 'PAR1')
  throw Error('Invalid Parquet envelope');
const tree = await (
  await fetch(
    `https://api.github.com/repos/microsoft/playwright/git/trees/${pwRevision}?recursive=1`,
    { signal: AbortSignal.timeout(30000) },
  )
).json();
if (tree.truncated || !Array.isArray(tree.tree)) throw Error('Incomplete upstream file list');
const specs = tree.tree.filter(
  (f) => f.type === 'blob' && /^tests\/page\/[a-zA-Z0-9._-]+\.spec\.ts$/.test(f.path),
);
await group(['LICENSE', 'NOTICE', 'README.md', ...specs.map((f) => f.path)], async (file) => {
  await download(
    `https://raw.githubusercontent.com/microsoft/playwright/${pwRevision}/${file}`,
    'reference/playwright/' + file,
  );
});
console.log(`Downloaded ${specs.length} Playwright browser test source files`);

const stats = {
  rawRows: 0,
  byLanguage: {},
  accepted: 0,
  rejected: {},
  splits: { train: 0, validation: 0, test: 0 },
  licenseCounts: {},
  playwrightFiles: specs.length,
};
const seen = new Map();
const parent = new Map();
function find(x) {
  if (!parent.has(x)) parent.set(x, x);
  let p = parent.get(x);
  if (p !== x) {
    p = find(p);
    parent.set(x, p);
  }
  return p;
}
function union(a, b) {
  a = find(a);
  b = find(b);
  if (a !== b) parent.set(a < b ? b : a, a < b ? a : b);
}
const drop = (reason) => (stats.rejected[reason] = (stats.rejected[reason] ?? 0) + 1);
const secret =
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|\bAKIA[0-9A-Z]{16}\b|\bgh[pousr]_[A-Za-z0-9]{30,}\b|\bsk-[A-Za-z0-9_-]{32,}\b/;
async function line(stream, value) {
  const serialized = JSON.stringify(value)
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
  if (!stream.write(serialized + '\n')) await once(stream, 'drain');
}
async function close(stream) {
  stream.end();
  await once(stream, 'finish');
}
await mkdir(path.join(destination, 'prepared'), { recursive: true });
const curated = createWriteStream(path.join(destination, 'prepared/candidates.jsonl'));
for (const language of languages) {
  let rowNumber = 0;
  stats.byLanguage[language] = { raw: 0, accepted: 0 };
  for await (const text of lines(path.join(destination, `raw/commitpackft/${language}.jsonl`))) {
    if (!text.trim()) continue;
    rowNumber++;
    stats.rawRows++;
    stats.byLanguage[language].raw++;
    let row;
    try {
      row = JSON.parse(text);
    } catch {
      drop('malformed_json_line');
      continue;
    }
    if (!row || typeof row !== 'object' || Array.isArray(row)) {
      drop('malformed_record');
      continue;
    }
    const license = String(row.license ?? '').toLowerCase();
    if (!allowedLicenses.has(license)) {
      drop('license_not_allowlisted');
      continue;
    }
    if (
      ![row.old_contents, row.new_contents, row.subject].every(
        (v) => typeof v === 'string' && v.trim(),
      )
    ) {
      drop('missing_input_or_output');
      continue;
    }
    const before = row.old_contents.replaceAll('\r\n', '\n'),
      after = row.new_contents.replaceAll('\r\n', '\n');
    if (before === after) {
      drop('unchanged');
      continue;
    }
    if (Buffer.byteLength(before + after + row.subject) > 16000) {
      drop('combined_pair_over_16000_bytes');
      continue;
    }
    if (secret.test(before + after + row.subject)) {
      drop('possible_credential');
      continue;
    }
    const repositories = String(row.repos ?? '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter((s) => /^[a-z0-9_.-]+\/[a-z0-9_.-]+$/.test(s))
      .sort();
    if (!repositories.length) {
      drop('missing_repository');
      continue;
    }
    repositories.forEach((repo) => union(repositories[0], repo));
    const contentHash = digest(before + '\0' + after);
    if (seen.has(contentHash)) {
      union(repositories[0], seen.get(contentHash));
      drop('exact_pair_duplicate');
      continue;
    }
    seen.set(contentHash, repositories[0]);
    const item = {
      id: 'commitpackft-' + contentHash,
      language,
      task: 'code_edit',
      instruction: row.subject,
      input: { path: row.old_file, code: before },
      output: { path: row.new_file, code: after },
      provenance: {
        dataset: 'bigcode/commitpackft',
        revision: cpRevision,
        row: rowNumber,
        commit: row.commit,
        repositories,
        license,
        licenseVerification: 'dataset_label_only',
        sourceFile: `raw/commitpackft/${language}.jsonl`,
      },
      quality: { executed: false, manuallyReviewed: false, servicePlanLabel: false },
    };
    await line(curated, item);
    stats.accepted++;
    stats.byLanguage[language].accepted++;
    stats.licenseCounts[license] = (stats.licenseCounts[license] ?? 0) + 1;
  }
  console.log('Prepared ' + language + ' ' + JSON.stringify(stats.byLanguage[language]));
}
await close(curated);
const streams = Object.fromEntries(
  ['train', 'validation', 'test'].map((name) => [
    name,
    createWriteStream(path.join(destination, `prepared/${name}.jsonl`)),
  ]),
);
for await (const text of lines(path.join(destination, 'prepared/candidates.jsonl'))) {
  const row = JSON.parse(text),
    groupId = find(row.provenance.repositories[0]);
  const bucket = parseInt(digest(groupId).slice(0, 8), 16) % 100;
  const split = bucket < 90 ? 'train' : bucket < 95 ? 'validation' : 'test';
  await line(streams[split], { ...row, split, repositoryGroup: groupId });
  stats.splits[split]++;
}
for (const stream of Object.values(streams)) await close(stream);
manifest.stats = stats;
manifest.files.sort((a, b) => a.path.localeCompare(b.path));
await writeFile(path.join(destination, 'manifest.json'), JSON.stringify(manifest, null, 2));
await writeFile(path.join(destination, 'stats.json'), JSON.stringify(stats, null, 2));
console.log(JSON.stringify({ destination, ...stats }, null, 2));
