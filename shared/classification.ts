// Keep these decisions independent of how text is classified. A future small
// model can return the same shape without changing extraction or the popup.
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

export interface Assessment {
  framing: Framing;
  decision: Decision;
  explanation: string;
}
