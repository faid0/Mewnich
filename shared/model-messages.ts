import {
  maxTextLength,
  framingLabels,
  decisionFor,
  type TextAssessment,
  type TextInput,
} from './classification.ts';

export type DetectorMode = 'rules' | 'model';
export const modelBatchSize = 8;

export interface ModelMessage {
  type: 'mewnich:model-classify';
  inputs: TextInput[];
}
export type ModelReply = { assessments: TextAssessment[] } | { error: string };

export function isDetectorMode(value: unknown): value is DetectorMode {
  return value === 'rules' || value === 'model';
}

export function isModelMessage(value: unknown): value is ModelMessage {
  if (!value || typeof value !== 'object') return false;
  const message = value as Partial<ModelMessage>;
  return (
    message.type === 'mewnich:model-classify' &&
    Array.isArray(message.inputs) &&
    message.inputs.length > 0 &&
    message.inputs.length <= modelBatchSize &&
    message.inputs.every((input: unknown) => {
      if (!input || typeof input !== 'object') return false;
      const item = input as Partial<TextInput>;
      return (
        typeof item.text === 'string' &&
        item.text.trim().length >= 3 &&
        item.text.length <= maxTextLength &&
        typeof item.language === 'string' &&
        item.language.length <= 35
      );
    })
  );
}

export function isModelReply(
  value: unknown,
  expectedLength: number,
): value is ModelReply {
  if (!value || typeof value !== 'object') return false;
  if ('error' in value) return typeof value.error === 'string';
  if (
    !('assessments' in value) ||
    !Array.isArray(value.assessments) ||
    value.assessments.length !== expectedLength
  )
    return false;
  return value.assessments.every((item: unknown) => {
    if (!item || typeof item !== 'object') return false;
    const assessment = item as Partial<TextAssessment>;
    return (
      typeof assessment.framing === 'string' &&
      Object.hasOwn(framingLabels, assessment.framing) &&
      assessment.decision ===
        decisionFor(assessment.framing as TextAssessment['framing']) &&
      typeof assessment.explanation === 'string' &&
      assessment.explanation.length <= 500 &&
      Array.isArray(assessment.reasons) &&
      assessment.reasons.length === 0
    );
  });
}
