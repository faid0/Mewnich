import { assessText } from './news-classifier.ts';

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
  origin: 'live';
}

export interface GoodNewsStory extends CandidateArticle {
  score: number;
  matchedTopics: string[];
}

export interface GoodNewsPayload {
  stories: GoodNewsStory[];
  fetchedAt: number;
  filteredOutCount: number;
  stale?: boolean;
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

function decodeXmlEntities(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(x[0-9a-f]+|\d+);/gi, (_, code: string) => {
      const number = code.toLowerCase().startsWith('x')
        ? Number.parseInt(code.slice(1), 16)
        : Number.parseInt(code, 10);
      return number > 0 && number <= 0x10ffff
        ? String.fromCodePoint(number)
        : '\uFFFD';
    });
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
  for (const [tag] of block.matchAll(/<link\b[^>]*>/gi)) {
    const rel = tag.match(/\brel=["']([^"']+)["']/i)?.[1];
    const href = tag.match(/\bhref=["']([^"']+)["']/i)?.[1];
    if (href && (!rel || rel === 'alternate'))
      return decodeXmlEntities(href).trim();
  }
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

    const title = extractTag(block, 'title').slice(0, 400);
    const url = extractAtomLink(block);
    const rawSummary =
      extractTag(block, 'description') ||
      extractTag(block, 'summary') ||
      extractTag(block, 'content');
    const publishedAt =
      extractTag(block, 'pubDate') || extractTag(block, 'updated');

    if (!title || !isArticleUrl(url)) continue;

    const summary =
      rawSummary.slice(0, 1200) || `Uplifting story from ${sourceName}.`;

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

function evaluatePositivity(article: CandidateArticle): {
  score: number;
  matchedTopics: string[];
} {
  const haystack = `${article.title} ${article.summary}`.toLowerCase();
  const topics = new Set<string>();
  let score = 0;

  for (const entry of POSITIVE_TOPICS) {
    const pattern = new RegExp(
      String.raw`(?<![\p{L}])${entry.keyword}[\p{L}]*`,
      'u',
    );
    if (pattern.test(haystack)) {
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
    if (
      assessText(combinedText, 'en').decision !== 'leave' ||
      !isArticleUrl(candidate.url)
    ) {
      filteredOutCount += 1;
      continue;
    }

    const { score, matchedTopics } = evaluatePositivity(candidate);
    if (!score) {
      filteredOutCount++;
      continue;
    }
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

export function isArticleUrl(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 2048) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch {
    return false;
  }
}

export function isGoodNewsPayload(value: unknown): value is GoodNewsPayload {
  if (!value || typeof value !== 'object') return false;
  const payload = value as Partial<GoodNewsPayload>;
  return (
    typeof payload.fetchedAt === 'number' &&
    Number.isFinite(payload.fetchedAt) &&
    typeof payload.filteredOutCount === 'number' &&
    Number.isFinite(payload.filteredOutCount) &&
    (payload.stale === undefined || typeof payload.stale === 'boolean') &&
    Array.isArray(payload.stories) &&
    payload.stories.length <= 6 &&
    payload.stories.every((story: unknown) => {
      if (!story || typeof story !== 'object') return false;
      const item = story as Partial<GoodNewsStory>;
      return (
        item.origin === 'live' &&
        typeof item.id === 'string' &&
        typeof item.source === 'string' &&
        item.source.length <= 100 &&
        typeof item.title === 'string' &&
        item.title.length <= 400 &&
        typeof item.summary === 'string' &&
        item.summary.length <= 1200 &&
        isArticleUrl(item.url) &&
        typeof item.score === 'number' &&
        Number.isFinite(item.score) &&
        Array.isArray(item.matchedTopics) &&
        item.matchedTopics.length <= 3 &&
        item.matchedTopics.every(
          (topic) => typeof topic === 'string' && topic.length <= 50,
        )
      );
    })
  );
}
