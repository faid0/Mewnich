import {
  decisionFor,
  framingLabels,
  type Framing,
  type TextAssessment,
} from '../shared/classification.ts';

export const modelLabels = Object.keys(framingLabels) as Framing[];

export interface ClassifierHead {
  version: 1;
  encoderRevision: string;
  embeddingBackend: 'wasm';
  embeddingBatchSize: 1;
  dimensions: number;
  labels: Framing[];
  weights: number[][];
  minScore: number;
  minMargin: number;
  trainingHash: string;
  trainingLibrary: string;
}

export function isClassifierHead(
  value: unknown,
  expectedDimensions = 384,
): value is ClassifierHead {
  if (!value || typeof value !== 'object') return false;
  const head = value as Partial<ClassifierHead>;
  return (
    head.version === 1 &&
    head.dimensions === expectedDimensions &&
    typeof head.encoderRevision === 'string' &&
    head.embeddingBackend === 'wasm' &&
    head.embeddingBatchSize === 1 &&
    typeof head.trainingHash === 'string' &&
    typeof head.trainingLibrary === 'string' &&
    typeof head.minScore === 'number' &&
    head.minScore >= 0 &&
    head.minScore <= 1 &&
    typeof head.minMargin === 'number' &&
    head.minMargin >= 0 &&
    head.minMargin <= 1 &&
    Array.isArray(head.labels) &&
    head.labels.length === modelLabels.length &&
    new Set(head.labels).size === modelLabels.length &&
    head.labels.every((label) => modelLabels.includes(label)) &&
    Array.isArray(head.weights) &&
    head.weights.length === head.labels.length &&
    head.weights.every(
      (weights) =>
        Array.isArray(weights) &&
        weights.length === head.dimensions! + 1 &&
        weights.every(Number.isFinite),
    )
  );
}

export function rankEmbedding(embedding: number[], head: ClassifierHead) {
  if (embedding.length !== head.dimensions || !embedding.every(Number.isFinite))
    throw new Error('Invalid embedding.');
  return head.labels
    .map((framing, row) => {
      const weights = head.weights[row]!;
      let logit = weights[head.dimensions]!; // Last coefficient is the intercept.
      for (let column = 0; column < embedding.length; column++)
        logit += weights[column]! * embedding[column]!;
      return { framing, score: 1 / (1 + Math.exp(-logit)) };
    })
    .sort((a, b) => b.score - a.score);
}

export function assessEmbedding(
  embedding: number[],
  head: ClassifierHead,
): TextAssessment {
  const ranked = rankEmbedding(embedding, head);
  const first = ranked[0]!;
  const unclear =
    first.score < head.minScore ||
    first.score - ranked[1]!.score < head.minMargin;
  const framing = unclear ? 'uncertain' : first.framing;
  return {
    framing,
    decision: decisionFor(framing),
    reasons: [],
    explanation: unclear
      ? 'The small model did not choose a clear outcome.'
      : `The small model classified this as ${framingLabels[framing].toLowerCase()}.`,
  };
}
