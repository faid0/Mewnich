import { readFile, writeFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { createHash } from 'node:crypto';
import { evaluationCases } from '../evaluation/cases.ts';
import { additionalCases } from '../evaluation/additional-cases.ts';
import { trainingExamples } from '../model/training-data.ts';
import { assessText } from '../utils/news-classifier.ts';
import { assessEmbedding, isClassifierHead } from '../model/classifier.ts';

const includeModel = process.argv.includes('--model');
const engines = includeModel ? ['rules', 'model'] : ['rules'];
const cases = [...evaluationCases, ...additionalCases];
const usedTexts = new Set(
  trainingExamples.map((example) =>
    example.text.normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim(),
  ),
);
if (
  cases.some((example) =>
    usedTexts.has(
      example.text.normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim(),
    ),
  )
)
  throw new Error('Evaluation overlaps fitting or validation.');
let head, embeddings, embeddingMilliseconds;
if (includeModel) {
  head = JSON.parse(
    await readFile(new URL('../model/head.json', import.meta.url), 'utf8'),
  );
  if (!isClassifierHead(head))
    throw new Error('Invalid model head. Run npm run model:train.');
  const { embedTexts } = await import('./model-embeddings.mjs');
  const start = performance.now();
  embeddings = await embedTexts(cases.map((example) => example.text));
  embeddingMilliseconds = performance.now() - start;
}
const results = cases.map((example, index) => ({
  ...example,
  rules: assessText(example.text, example.language),
  model: includeModel ? assessEmbedding(embeddings[index], head) : undefined,
}));

function metrics(rows, engine) {
  let correct = 0,
    falseFlags = 0,
    missedFlags = 0,
    trueFlags = 0,
    review = 0,
    framing = 0;
  for (const row of rows) {
    const result = row[engine];
    if (result.decision === row.decision) correct++;
    if (result.decision === 'flag' && row.decision === 'flag') trueFlags++;
    if (result.decision === 'flag' && row.decision !== 'flag') falseFlags++;
    if (result.decision !== 'flag' && row.decision === 'flag') missedFlags++;
    if (result.decision === 'review') review++;
    if (result.framing === row.framing) framing++;
  }
  const ratio = (n, d) => (d ? Number((n / d).toFixed(4)) : null);
  return {
    engine,
    cases: rows.length,
    correct,
    accuracy: ratio(correct, rows.length),
    framingCorrect: framing,
    precision: ratio(trueFlags, trueFlags + falseFlags),
    recall: ratio(trueFlags, trueFlags + missedFlags),
    falseFlags,
    missedFlags,
    review,
  };
}

const groups = {
  cnn: results.filter((example) => example.id.startsWith('cnn-')),
  existing: results.filter((example) => !example.id.startsWith('additional-')),
  additional: results.filter((example) => example.id.startsWith('additional-')),
  english: results.filter((example) => example.language === 'en'),
  german: results.filter((example) => example.language === 'de'),
  all: results,
};
const summary = Object.fromEntries(
  Object.entries(groups).map(([name, rows]) => [
    name,
    engines.map((engine) => metrics(rows, engine)),
  ]),
);
console.log(
  'Synthetic evaluation; no claim of representative live-news accuracy.',
);
console.log(
  'Model evaluation cases were excluded from fitting and model selection. The original rules were developed against the existing examples.',
);
for (const [name, rows] of Object.entries(summary)) {
  console.log(`\n${name}`);
  console.table(rows);
}
console.log('\nCNN decisions:');
for (const example of groups.cnn)
  console.log(
    `${example.id}: expected ${example.decision}; ${engines.map((engine) => `${engine} ${example[engine].decision} (${example[engine].framing})`).join('; ')}`,
  );
if (!includeModel) process.exit(0);
const report = {
  headHash: createHash('sha256').update(JSON.stringify(head)).digest('hex'),
  embeddingBackend: 'wasm',
  embeddingBatchSize: 1,
  trainingHash: head.trainingHash,
  embeddingMilliseconds,
  caveat:
    'Manually curated synthetic text and user-provided CNN excerpts; not representative or blinded live news. Separate from model training/validation; existing rules were developed using the existing set.',
  summary,
  results,
};
await writeFile(
  new URL('../evaluation/model-report.json', import.meta.url),
  JSON.stringify(report, null, 2) + '\n',
);
console.log(
  '\nDetailed errors and decisions saved to evaluation/model-report.json.',
);
