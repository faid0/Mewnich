// Both detectors use this contract. Nothing here depends on a browser or ML.
export const maxTextLength = 1800;

export const framingLabels = {
  negative: 'Harmful development',
  positive: 'Positive development',
  recovery: 'Recovery or improvement',
  neutral: 'Neutral context',
  mixed: 'Mixed context',
  uncertain: 'Uncertain context',
} as const;

export type Framing = keyof typeof framingLabels;
export type Decision = 'flag' | 'leave' | 'review';

export const categoryLabels = {
  violence: 'Violence and conflict',
  disaster: 'Disasters',
  accident: 'Serious accidents',
  health: 'Serious illness',
  loss: 'Death and injury',
  hardship: 'Financial hardship',
} as const;

export type NewsCategory = keyof typeof categoryLabels;

export interface DetectionReason {
  category: NewsCategory;
  term: string;
}

export interface TextInput {
  text: string;
  language: string;
}

export interface TextAssessment {
  framing: Framing;
  decision: Decision;
  explanation: string;
  reasons: DetectionReason[];
}

export function decisionFor(framing: Framing): Decision {
  if (framing === 'negative') return 'flag';
  if (framing === 'mixed' || framing === 'uncertain') return 'review';
  return 'leave';
}
