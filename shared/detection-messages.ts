import type { TextAssessment } from './classification.ts';
import type { DetectorMode } from './model-messages.ts';

export const resultLimit = 20;
export const reviewLimit = 10;

export interface DetectedPassage extends Omit<TextAssessment, 'decision'> {
  text: string;
}

export interface DetectionSnapshot {
  enabled: boolean;
  mode: DetectorMode;
  error?: string;
  scanning: boolean;
  scannedPassages: number;
  totalPassages: number;
  flaggedPassages: number;
  reviewPassages: number;
  highlights: boolean;
  limited: boolean;
  results: DetectedPassage[];
  reviews: DetectedPassage[];
  replacedImages?: number;
}

export type DetectionMessage =
  | { type: 'mewnich:get-detection' }
  | { type: 'mewnich:rescan' }
  | { type: 'mewnich:highlight'; enabled: boolean };

export function isDetectionMessage(value: unknown): value is DetectionMessage {
  if (typeof value !== 'object' || value === null || !('type' in value))
    return false;
  return (
    value.type === 'mewnich:get-detection' ||
    value.type === 'mewnich:rescan' ||
    (value.type === 'mewnich:highlight' &&
      'enabled' in value &&
      typeof value.enabled === 'boolean')
  );
}
