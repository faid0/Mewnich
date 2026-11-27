export const BAD_NEWS_FLAG_ATTRIBUTE = 'data-mewnich-bad-news';

export interface BadNewsFilterResult {
  id: string;
  source: string;
  headline: string;
  summary: string;
  isBadNews: boolean;
}

/**
 * Mock bad-news filter output where bad-news stories are already flagged
 * with `isBadNews: true` and calm/positive stories have `isBadNews: false`.
 */
export const MOCK_FILTER_RESULTS: readonly BadNewsFilterResult[] = [
  {
    id: 'storm-disruption',
    source: 'Daily Wire',
    headline: 'Severe Storm Triggers Transit Delays Across Region',
    summary:
      'Flagged by the mock filter (isBadNews: true) so Mewnich replaces this thumbnail with a cat.',
    isBadNews: true,
  },
  {
    id: 'market-slump',
    source: 'Global Finance',
    headline: 'Market Sell-Off Deepens Amid Rising Supply Costs',
    summary:
      'Flagged by the mock filter (isBadNews: true) so Mewnich replaces this thumbnail with a cat.',
    isBadNews: true,
  },
  {
    id: 'park-bloom',
    source: 'Munich Sun',
    headline: 'Spring Wildflowers Return Early to English Garden',
    summary:
      'Marked safe by the mock filter (isBadNews: false), keeping the original thumbnail.',
    isBadNews: false,
  },
  {
    id: 'power-outage',
    source: 'Metro Alert',
    headline: 'Downtown Grid Strain Causes Evening Blackouts',
    summary:
      'Flagged by the mock filter (isBadNews: true) so Mewnich replaces this thumbnail with a cat.',
    isBadNews: true,
  },
];

/**
 * Applies a boolean bad-news filter decision to a thumbnail image element.
 */
export function applyBadNewsFlag(
  image: HTMLImageElement,
  isBadNews: boolean,
): void {
  image.setAttribute(BAD_NEWS_FLAG_ATTRIBUTE, String(isBadNews));
}

/**
 * Reads whether an image element is currently flagged as bad news.
 */
export function isBadNewsFlagged(image: HTMLImageElement): boolean {
  return image.getAttribute(BAD_NEWS_FLAG_ATTRIBUTE) === 'true';
}
