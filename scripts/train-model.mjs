import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile, stat } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import LogisticRegression from 'ml-logistic-regression';
import { Matrix } from 'ml-matrix';
import { trainingExamples } from '../model/training-data.ts';
import {
  modelLabels,
  assessEmbedding,
  rankEmbedding,
} from '../model/classifier.ts';
import { evaluationCases } from '../evaluation/cases.ts';
import { additionalCases } from '../evaluation/additional-cases.ts';
import { decisionFor } from '../shared/classification.ts';
import { embedTexts } from './model-embeddings.mjs';
import { inspectModelAssets } from '../model/asset-files.ts';
import { fileURLToPath } from 'node:url';

const manifest = JSON.parse(
  await readFile(new URL('../model/encoder.json', import.meta.url), 'utf8'),
);
const normalize = (text) =>
  text.normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim();
const evaluationTexts = new Set(
  [...evaluationCases, ...additionalCases].map((example) =>
    normalize(example.text),
  ),
);
assert.ok(
  trainingExamples.every(
    (example) => !evaluationTexts.has(normalize(example.text)),
  ),
  'Training overlaps evaluation.',
);
const trainingGroups = new Set(
  trainingExamples
    .filter((example) => example.split === 'train')
    .map((example) => example.group),
);
assert.ok(
  trainingExamples
    .filter((example) => example.split === 'validation')
    .every((example) => !trainingGroups.has(example.group)),
  'Translation group crosses splits.',
);

const embeddings = await embedTexts(
  trainingExamples.map((example) => example.text),
);
const train = trainingExamples
  .map((example, index) => ({ ...example, embedding: embeddings[index] }))
  .filter((example) => example.split === 'train');
const validation = trainingExamples
  .map((example, index) => ({ ...example, embedding: embeddings[index] }))
  .filter((example) => example.split === 'validation');
const x = new Matrix(train.map((example) => [...example.embedding, 1]));
const y = Matrix.columnVector(
  train.map((example) => modelLabels.indexOf(example.framing)),
);
const trainingHash = createHash('sha256')
  .update(JSON.stringify(trainingExamples))
  .digest('hex');
const candidates = [];
console.log(
  `Training ${train.length} examples; selecting settings using ${validation.length} separate validation examples.`,
);
for (const steps of [600, 1600, 5000]) {
  const start = performance.now();
  const classifier = new LogisticRegression({
    numSteps: steps,
    learningRate: 1 / train.length,
  });
  classifier.train(x, y);
  const serialized = JSON.parse(JSON.stringify(classifier));
  const head = {
    version: 1,
    encoderRevision: manifest.revision,
    embeddingBackend: 'wasm',
    embeddingBatchSize: 1,
    dimensions: manifest.dimensions,
    labels: modelLabels,
    // ml-logistic-regression learns "this is NOT class k". Negating each
    // row gives the corresponding class-k logit used by the browser.
    weights: serialized.classifiers.map((item) =>
      item.weights[0].map((weight) => Number((-weight).toFixed(9))),
    ),
    minScore: 0,
    minMargin: 0,
    trainingHash,
    trainingLibrary: 'ml-logistic-regression@2.0.0',
  };
  // Verify our compact browser head agrees with the library's own prediction.
  const native = classifier.predict(x);
  assert.ok(
    train.every(
      (example, index) =>
        modelLabels.indexOf(
          rankEmbedding(example.embedding, head)[0].framing,
        ) === native[index],
    ),
  );
  for (const minScore of [0, 0.25, 0.4, 0.55, 0.7])
    for (const minMargin of [0, 0.08, 0.16]) {
      const configured = { ...head, minScore, minMargin };
      let correct = 0;
      let falseFlags = 0;
      let missedFlags = 0;
      for (const example of validation) {
        const result = assessEmbedding(example.embedding, configured);
        const expected = decisionFor(example.framing);
        if (result.decision === expected) correct++;
        if (result.decision === 'flag' && expected !== 'flag') falseFlags++;
        if (result.decision !== 'flag' && expected === 'flag') missedFlags++;
      }
      // Select using validation only. Wrong automatic flags carry extra weight.
      candidates.push({
        head: configured,
        steps,
        correct,
        falseFlags,
        missedFlags,
        objective: correct - falseFlags,
      });
    }
  console.log(
    `Fitted ${steps} steps in ${((performance.now() - start) / 1000).toFixed(1)} seconds.`,
  );
}
candidates.sort(
  (a, b) =>
    b.objective - a.objective || b.correct - a.correct || a.steps - b.steps,
);
const best = candidates[0];
const headJson = JSON.stringify(best.head, null, 2) + '\n';
const encoderBytes = manifest.files.reduce((sum, file) => sum + file.bytes, 0);
const totalBytes = encoderBytes + Buffer.byteLength(headJson);
assert.ok(
  totalBytes < manifest.maxModelBytes,
  'Combined model assets must be strictly below 200 MB.',
);
for (const file of manifest.files)
  assert.equal(
    (
      await stat(
        new URL(`../.cache/model/encoder/${file.path}`, import.meta.url),
      )
    ).size,
    file.bytes,
  );
const inspectedBytes = await inspectModelAssets(
  fileURLToPath(new URL('../.cache/model/encoder', import.meta.url)),
  manifest.maxModelBytes - Buffer.byteLength(headJson),
);
await writeFile(new URL('../model/head.json', import.meta.url), headJson);
const report = {
  encoderRevision: manifest.revision,
  totalModelBytes: inspectedBytes + Buffer.byteLength(headJson),
  trainingHash,
  trainingExamples: train.length,
  validationExamples: validation.length,
  selected: {
    steps: best.steps,
    minScore: best.head.minScore,
    minMargin: best.head.minMargin,
    correct: best.correct,
    falseFlags: best.falseFlags,
    missedFlags: best.missedFlags,
  },
  note: 'Frozen quantized encoder plus a supervised logistic regression head; no SetFit body fine-tuning. Synthetic training/validation examples; evaluation excluded from fitting and selection.',
};
await writeFile(
  new URL('../model/training-report.json', import.meta.url),
  JSON.stringify(report, null, 2) + '\n',
);
console.log(JSON.stringify(report, null, 2));
