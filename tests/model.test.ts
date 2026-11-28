import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, writeFile, mkdir, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  assessEmbedding,
  isClassifierHead,
  rankEmbedding,
  type ClassifierHead,
} from '../model/classifier.ts';
import { inspectModelAssets } from '../model/asset-files.ts';
import { isModelMessage, isModelReply } from '../shared/model-messages.ts';
import { trainingExamples } from '../model/training-data.ts';
import { evaluationCases } from '../evaluation/cases.ts';
import { additionalCases } from '../evaluation/additional-cases.ts';

const head = JSON.parse(
  await readFile(new URL('../model/head.json', import.meta.url), 'utf8'),
) as ClassifierHead;

test('the trained head has finite dimensions and unique framing labels', () => {
  assert.equal(isClassifierHead(head), true);
  assert.equal(
    isClassifierHead({ ...head, labels: Array(6).fill('negative') }),
    false,
  );
  assert.equal(isClassifierHead({ ...head, weights: [[Infinity]] }), false);
  assert.throws(() => rankEmbedding([NaN], head), /Invalid embedding/);
});

test('close class scores become review without fabricated word explanations', () => {
  const ambiguous = {
    ...head,
    minMargin: 0.1,
    weights: head.weights.map(() => Array(385).fill(0)),
  };
  const assessment = assessEmbedding(Array(384).fill(0), ambiguous);
  assert.equal(assessment.decision, 'review');
  assert.equal(assessment.framing, 'uncertain');
  assert.deepEqual(assessment.reasons, []);
});

test('fitting and validation groups are disjoint and exclude both evaluation sets', () => {
  const normalize = (text: string) =>
    text.normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim();
  const trainingTexts = new Set(
    trainingExamples.map((example) => normalize(example.text)),
  );
  assert.ok(
    [...evaluationCases, ...additionalCases].every(
      (example) => !trainingTexts.has(normalize(example.text)),
    ),
  );
  const trainGroups = new Set(
    trainingExamples
      .filter((example) => example.split === 'train')
      .map((example) => example.group),
  );
  assert.ok(
    trainingExamples
      .filter((example) => example.split === 'validation')
      .every((example) => !trainGroups.has(example.group)),
  );
});

test('the asset cap includes all files recursively and rejects exactly the limit', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'mewnich-asset-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await mkdir(join(directory, 'encoder'));
  await writeFile(join(directory, 'encoder/weights'), Buffer.alloc(90));
  await writeFile(join(directory, 'head'), Buffer.alloc(9));
  assert.equal(await inspectModelAssets(directory, 100), 99);
  await writeFile(join(directory, 'unexpected-second-model'), Buffer.alloc(1));
  await assert.rejects(inspectModelAssets(directory, 100), /strictly below/);
});

test('model messages bound payloads and reject invalid assessment replies', () => {
  const input = { text: 'Ein neuer Text.', language: 'de' };
  assert.equal(
    isModelMessage({ type: 'mewnich:model-classify', inputs: [input] }),
    true,
  );
  assert.equal(
    isModelMessage({
      type: 'mewnich:model-classify',
      inputs: Array(9).fill(input),
    }),
    false,
  );
  assert.equal(
    isModelMessage({
      type: 'mewnich:model-classify',
      inputs: [{ ...input, text: 'x'.repeat(1801) }],
    }),
    false,
  );
  assert.equal(isModelReply({ error: 'Missing model' }, 1), true);
  assert.equal(isModelReply({ assessments: [] }, 1), false);
  assert.equal(
    isModelReply(
      {
        assessments: [
          {
            framing: 'recovery',
            decision: 'flag',
            reasons: [],
            explanation: 'wrong',
          },
        ],
      },
      1,
    ),
    false,
  );
});
