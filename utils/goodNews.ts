export interface FeedSource {
  id: string;
  name: string;
  url: string;
}

export interface CandidateArticle {
  id: string;
  source: string;
  title: string;
  summary: string;
  url: string;
  publishedAt?: string;
  origin: 'live' | 'curated';
  isBadNews?: boolean;
}

export interface GoodNewsStory extends CandidateArticle {
  score: number;
  matchedTopics: string[];
}

export interface GoodNewsPayload {
  stories: GoodNewsStory[];
  fetchedAt: number;
  liveCount: number;
  filteredOutCount: number;
  usedLiveFeeds: boolean;
}

export const GOOD_NEWS_FEEDS: readonly FeedSource[] = [
  {
    id: 'good-news-network',
    name: 'Good News Network',
    url: 'https://www.goodnewsnetwork.org/feed/',
  },
  {
    id: 'positive-news',
    name: 'Positive News',
    url: 'https://www.positive.news/feed/',
  },
];

const NEGATIVE_KEYWORDS: readonly string[] = [
  'war',
  'attack',
  'killing',
  'killed',
  'murder',
  'crash',
  'fatal',
  'disaster',
  'crisis',
  'outage',
  'blackout',
  'recession',
  'sell-off',
  'layoff',
  'bankrupt',
  'scandal',
  'terror',
  'bomb',
  'flood',
  'wildfire',
  'shooting',
  'unfall',
  'krieg',
  'krise',
  'katastrophe',
  'anschlag',
];

const POSITIVE_TOPICS: ReadonlyArray<{ keyword: string; topic: string }> = [
  { keyword: 'munich', topic: 'Munich' },
  { keyword: 'münchen', topic: 'Munich' },
  { keyword: 'isar', topic: 'Isar' },
  { keyword: 'englischer garten', topic: 'Munich' },
  { keyword: 'bavaria', topic: 'Bavaria' },
  { keyword: 'solar', topic: 'Clean Energy' },
  { keyword: 'renewable', topic: 'Clean Energy' },
  { keyword: 'wind', topic: 'Clean Energy' },
  { keyword: 'clean', topic: 'Environment' },
  { keyword: 'wildlife', topic: 'Nature' },
  { keyword: 'wildflower', topic: 'Nature' },
  { keyword: 'forest', topic: 'Nature' },
  { keyword: 'tree', topic: 'Nature' },
  { keyword: 'ocean', topic: 'Nature' },
  { keyword: 'coral', topic: 'Nature' },
  { keyword: 'restore', topic: 'Restoration' },
  { keyword: 'restoration', topic: 'Restoration' },
  { keyword: 'conservation', topic: 'Conservation' },
  { keyword: 'rescue', topic: 'Kindness' },
  { keyword: 'community', topic: 'Community' },
  { keyword: 'volunteer', topic: 'Community' },
  { keyword: 'garden', topic: 'Nature' },
  { keyword: 'park', topic: 'Parks' },
  { keyword: 'bike', topic: 'Green Transit' },
  { keyword: 'cycling', topic: 'Green Transit' },
  { keyword: 'breakthrough', topic: 'Science' },
  { keyword: 'research', topic: 'Science' },
  { keyword: 'cure', topic: 'Health' },
  { keyword: 'vaccine', topic: 'Health' },
  { keyword: 'library', topic: 'Culture' },
  { keyword: 'museum', topic: 'Culture' },
  { keyword: 'music', topic: 'Culture' },
  { keyword: 'art', topic: 'Culture' },
  { keyword: 'kindness', topic: 'Kindness' },
  { keyword: 'hope', topic: 'Uplifting' },
  { keyword: 'recover', topic: 'Recovery' },
  { keyword: 'milestone', topic: 'Progress' },
  { keyword: 'record', topic: 'Progress' },
];

/**
 * Mixed candidate pool used as a reliable fallback (and to demonstrate filtering
 * out bad-news stories while selecting uplifting stories).
 */
export const CURATED_CANDIDATES: readonly CandidateArticle[] = [
  {
    id: 'munich-isar-otters',
    source: 'Munich Nature',
    title: 'River Restoration Brings New Wildlife Back Along Munich Isar',
    summary:
      'Renaturalized gravel banks along the Isar are supporting native fish, birds, and wildflower meadows.',
    url: 'https://www.muenchen.de/en',
    origin: 'curated',
  },
  {
    id: 'munich-solar-schools',
    source: 'Munich Green',
    title: 'Community Solar Roofs Expand Clean Energy Across Munich Schools',
    summary:
      'Local neighborhood cooperatives helped fund rooftop solar panels powering classrooms and community gyms.',
    url: 'https://www.muenchen.de/en',
    origin: 'curated',
  },
  {
    id: 'munich-english-garden',
    source: 'Munich Sun',
    title: 'Spring Wildflowers and Pollinator Meadows Thrive in English Garden',
    summary:
      'Park stewards report stronger bee and butterfly populations after expanding native meadow zones.',
    url: 'https://www.muenchen.de/en',
    origin: 'curated',
  },
  {
    id: 'munich-bike-lanes',
    source: 'Bavaria Transit',
    title:
      'New Protected Bike Corridors Connect Munich Parks and Neighborhoods',
    summary:
      'Expanded cycling routes make daily trips quieter and greener across central districts.',
    url: 'https://www.muenchen.de/en',
    origin: 'curated',
  },
  {
    id: 'distractor-storm',
    source: 'Daily Wire',
    title: 'Severe Storm Causes Transit Delays and Power Outage',
    summary: 'Heavy winds disrupted regional travel.',
    url: 'https://example.com/storm',
    origin: 'curated',
    isBadNews: true,
  },
  {
    id: 'distractor-market',
    source: 'Global Finance',
    title: 'Market Sell-Off Sparks Recession Concerns',
    summary: 'Shares fell sharply amid supply worries.',
    url: 'https://example.com/market',
    origin: 'curated',
    isBadNews: true,
  },
];

function decodeXmlEntities(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code: string) =>
      String.fromCharCode(Number.parseInt(code, 10)),
    );
}

function stripHtml(input: string): string {
  return decodeXmlEntities(input)
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTag(block: string, tag: string): string {
  const pattern = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i');
  const match = block.match(pattern);
  return match?.[1] ? stripHtml(match[1]) : '';
}

function extractAtomLink(block: string): string {
  const hrefMatch = block.match(/<link[^>]*href=["']([^"']+)["'][^>]*\/?>/i);
  if (hrefMatch?.[1]) return decodeXmlEntities(hrefMatch[1]).trim();
  return extractTag(block, 'link');
}

/**
 * Extracts up to `maxSentences` complete sentences (within `maxChars`) from text.
 */
export function formatSummarySentences(
  input: string,
  maxSentences = 2,
  maxChars = 220,
): string {
  const cleaned = input.replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';

  const sentences = cleaned
    .split(/(?<=[.!?])\s+/)
    .map((part) => part.trim())
    .filter(Boolean);

  let selected = '';
  for (const sentence of sentences.slice(0, maxSentences)) {
    const candidate = selected ? `${selected} ${sentence}` : sentence;
    if (candidate.length <= maxChars) {
      selected = candidate;
    } else {
      break;
    }
  }

  if (selected) return selected;
  if (cleaned.length <= maxChars) return cleaned;
  const sliced = cleaned.slice(0, maxChars - 1);
  const lastSpace = sliced.lastIndexOf(' ');
  return `${(lastSpace > 40 ? sliced.slice(0, lastSpace) : sliced).trimEnd()}…`;
}

/**
 * Parses RSS `<item>` or Atom `<entry>` blocks without requiring `DOMParser`
 * (safe inside MV3 service workers).
 */
export function parseFeedXml(
  xml: string,
  sourceName: string,
): CandidateArticle[] {
  const items: CandidateArticle[] = [];
  const itemMatches = xml.matchAll(
    /<(?:item|entry)\b[^>]*>([\s\S]*?)<\/(?:item|entry)>/gi,
  );

  for (const match of itemMatches) {
    const block = match[1];
    if (!block) continue;

    const title = extractTag(block, 'title');
    const url = extractAtomLink(block);
    const rawSummary =
      extractTag(block, 'description') ||
      extractTag(block, 'summary') ||
      extractTag(block, 'content');
    const publishedAt =
      extractTag(block, 'pubDate') || extractTag(block, 'updated');

    if (!title || !url || !/^https?:\/\//i.test(url)) continue;

    const summary =
      formatSummarySentences(rawSummary, 2, 220) ||
      `Uplifting story from ${sourceName}.`;

    items.push({
      id: `${sourceName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${items.length}`,
      source: sourceName,
      title,
      summary,
      url,
      publishedAt,
      origin: 'live',
    });

    if (items.length >= 12) break;
  }

  return items;
}

function hasNegativeSignal(text: string): boolean {
  const padded = ` ${text.toLowerCase()} `;
  return NEGATIVE_KEYWORDS.some((word) => {
    const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`\\b${escaped}\\b`, 'i').test(padded);
  });
}

function evaluatePositivity(article: CandidateArticle): {
  score: number;
  matchedTopics: string[];
} {
  const haystack = `${article.title} ${article.summary}`.toLowerCase();
  const topics = new Set<string>();
  let score = article.origin === 'live' ? 2 : 1;

  for (const entry of POSITIVE_TOPICS) {
    if (haystack.includes(entry.keyword)) {
      topics.add(entry.topic);
      score += 2;
    }
  }

  if (topics.size === 0) {
    topics.add('Good News');
  }

  return { score, matchedTopics: Array.from(topics).slice(0, 3) };
}

/**
 * Filters out bad news and selects top uplifting stories across candidate articles.
 */
export function selectGoodNews(
  candidates: readonly CandidateArticle[],
  limit = 6,
): { stories: GoodNewsStory[]; filteredOutCount: number } {
  const seenTitles = new Set<string>();
  const selected: GoodNewsStory[] = [];
  let filteredOutCount = 0;

  for (const candidate of candidates) {
    const normalizedTitle = candidate.title.trim().toLowerCase();
    if (!normalizedTitle || seenTitles.has(normalizedTitle)) continue;
    seenTitles.add(normalizedTitle);

    const combinedText = `${candidate.title} ${candidate.summary}`;
    if (candidate.isBadNews || hasNegativeSignal(combinedText)) {
      filteredOutCount += 1;
      continue;
    }

    const { score, matchedTopics } = evaluatePositivity(candidate);
    selected.push({
      ...candidate,
      score,
      matchedTopics,
    });
  }

  selected.sort((a, b) => b.score - a.score);
  return {
    stories: selected.slice(0, limit),
    filteredOutCount,
  };
}
