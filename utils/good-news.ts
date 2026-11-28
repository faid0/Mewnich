import { assessText } from './news-classifier.ts';

export type NewsRegion = 'munich' | 'bayern';
export type FeedLanguage = 'de' | 'en';

export interface FeedSource {
  id: string;
  name: string;
  url: string;
  region: NewsRegion;
  language: FeedLanguage;
  requireRegionalMention?: boolean;
}

export interface CandidateArticle {
  id: string;
  source: string;
  title: string;
  summary: string;
  url: string;
  publishedAt?: string;
  origin: 'live';
  region?: NewsRegion;
  language?: FeedLanguage;
}

export interface GoodNewsStory extends CandidateArticle {
  score: number;
  matchedTopics: string[];
}

export const GOOD_NEWS_BATCH_SIZE = 10;
export const DAILY_GOOD_NEWS_TTL_MS = 24 * 60 * 60_000;
const historyKeyLimit = 2000;

export interface GoodNewsPayload {
  stories: GoodNewsStory[];
  fetchedAt: number;
  filteredOutCount: number;
  dayKey?: string;
  startIndex?: number;
  stale?: boolean;
  unavailable?: boolean;
}

export const MUNICH_FEEDS: readonly FeedSource[] = [
  {
    id: 'sz-muenchen',
    name: 'SZ München',
    url: 'https://rss.sueddeutsche.de/rss/Muenchen',
    region: 'munich',
    language: 'de',
  },
  {
    id: 'az-muenchen',
    name: 'Abendzeitung München',
    url: 'https://www.abendzeitung-muenchen.de/storage/rss/rss/muenchen-news-abendzeitung.xml',
    region: 'munich',
    language: 'de',
  },
  {
    id: 'tz-muenchen',
    name: 'tz München',
    url: 'https://www.tz.de/muenchen/rssfeed.rdf',
    region: 'munich',
    language: 'de',
  },
  {
    id: 'merkur-muenchen',
    name: 'Merkur München',
    url: 'https://www.merkur.de/lokales/muenchen/rssfeed.rdf',
    region: 'munich',
    language: 'de',
  },
];

export const BAYERN_FEEDS: readonly FeedSource[] = [
  {
    id: 'merkur-bayern',
    name: 'Merkur Bayern',
    url: 'https://www.merkur.de/bayern/rssfeed.rdf',
    region: 'bayern',
    language: 'de',
  },
  {
    id: 'tz-bayern',
    name: 'tz Bayern',
    url: 'https://www.tz.de/bayern/rssfeed.rdf',
    region: 'bayern',
    language: 'de',
  },
  {
    id: 'br24-bayern',
    name: 'BR24 Bayern',
    url: 'https://feeds.br24.de/rss/nachrichten',
    region: 'bayern',
    language: 'de',
    requireRegionalMention: true,
  },
];

export const GOOD_NEWS_FEEDS: readonly FeedSource[] = [
  ...MUNICH_FEEDS,
  ...BAYERN_FEEDS,
];

const MUNICH_SIGNALS =
  /(?<![\p{L}])(?:münchen\p{L}*|munich\p{L}*|münchner\p{L}*|isar|englischer? garten|olympiapark|marienplatz|viktualienmarkt|nymphenburg|schwabing|sendling|haidhausen|glockenbach|giesing|neuhausen|bogenhausen|pasing|trudering|hellabrunn|oktoberfest|wiesn|deutsches museum|pinakothek|allianz arena|mvg|s-bahn münchen)(?![\p{L}])/iu;

const BAYERN_SIGNALS =
  /(?<![\p{L}])(?:bayern\p{L}*|bayerisch\p{L}*|bavaria\p{L}*|oberbayern|niederbayern|oberpfalz|franken|schwaben|allgäu|alpen|chiemsee|starnberg\p{L}*|tegernsee|ammersee|zugspitze|neuschwanstein|augsburg|nürnberg|regensburg|würzburg|ingolstadt|rosenheim|passau|bamberg|freising|dachau|landsberg|berchtesgaden|garmisch)(?![\p{L}])/iu;

const POSITIVE_TOPICS: ReadonlyArray<{ keyword: string; topic: string }> = [
  // Munich & Bavaria places
  { keyword: 'munich', topic: 'Munich' },
  { keyword: 'münchen', topic: 'München' },
  { keyword: 'münchner', topic: 'München' },
  { keyword: 'isar', topic: 'Isar' },
  { keyword: 'englischer garten', topic: 'München' },
  { keyword: 'olympiapark', topic: 'München' },
  { keyword: 'marienplatz', topic: 'München' },
  { keyword: 'viktualienmarkt', topic: 'München' },
  { keyword: 'hellabrunn', topic: 'München' },
  { keyword: 'bayern', topic: 'Bayern' },
  { keyword: 'bayerisch', topic: 'Bayern' },
  { keyword: 'bavaria', topic: 'Bayern' },
  { keyword: 'oberbayern', topic: 'Bayern' },
  { keyword: 'alpen', topic: 'Bayern' },
  { keyword: 'chiemsee', topic: 'Bayern' },
  { keyword: 'tegernsee', topic: 'Bayern' },
  { keyword: 'starnberg', topic: 'Bayern' },
  // German uplifting, culture, nature & community topics
  { keyword: 'eröffn', topic: 'Neues' },
  { keyword: 'auszeichnung', topic: 'Erfolg' },
  { keyword: 'preis', topic: 'Erfolg' },
  { keyword: 'geehr', topic: 'Erfolg' },
  { keyword: 'erfolg', topic: 'Erfolg' },
  { keyword: 'rekord', topic: 'Erfolg' },
  { keyword: 'gewinn', topic: 'Erfolg' },
  { keyword: 'sieg', topic: 'Sport' },
  { keyword: 'jubel', topic: 'Freude' },
  { keyword: 'freude', topic: 'Freude' },
  { keyword: 'hoffnung', topic: 'Hoffnung' },
  { keyword: 'rettung', topic: 'Hilfe' },
  { keyword: 'gerettet', topic: 'Hilfe' },
  { keyword: 'hilfe', topic: 'Hilfe' },
  { keyword: 'spende', topic: 'Gemeinschaft' },
  { keyword: 'ehrenamt', topic: 'Gemeinschaft' },
  { keyword: 'nachbarschaft', topic: 'Gemeinschaft' },
  { keyword: 'gemeinschaft', topic: 'Gemeinschaft' },
  { keyword: 'kultur', topic: 'Kultur' },
  { keyword: 'konzert', topic: 'Kultur' },
  { keyword: 'festival', topic: 'Kultur' },
  { keyword: 'fest', topic: 'Kultur' },
  { keyword: 'museum', topic: 'Kultur' },
  { keyword: 'ausstellung', topic: 'Kultur' },
  { keyword: 'natur', topic: 'Natur' },
  { keyword: 'blüh', topic: 'Natur' },
  { keyword: 'wildblumen', topic: 'Natur' },
  { keyword: 'artenschutz', topic: 'Natur' },
  { keyword: 'naturschutz', topic: 'Natur' },
  { keyword: 'klimaschutz', topic: 'Umwelt' },
  { keyword: 'erneuerbar', topic: 'Energie' },
  { keyword: 'fahrrad', topic: 'Mobilität' },
  { keyword: 'radweg', topic: 'Mobilität' },
  { keyword: 'forschung', topic: 'Wissenschaft' },
  { keyword: 'durchbruch', topic: 'Wissenschaft' },
  { keyword: 'heilung', topic: 'Gesundheit' },
  { keyword: 'familien', topic: 'Familie' },
  { keyword: 'kinder', topic: 'Familie' },
  { keyword: 'kostenlos', topic: 'Tipp' },
  { keyword: 'gratis', topic: 'Tipp' },
  { keyword: 'christkindlmarkt', topic: 'Kultur' },
  { keyword: 'weihnachtsmarkt', topic: 'Kultur' },
  // English uplifting topics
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
  options: {
    region?: NewsRegion;
    language?: FeedLanguage;
    requireRegionalMention?: boolean;
  } = {},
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

    const combined = `${title} ${summary}`;
    const mentionsMunich = MUNICH_SIGNALS.test(combined);
    const mentionsBayern = BAYERN_SIGNALS.test(combined);

    if (options.requireRegionalMention && !mentionsMunich && !mentionsBayern) {
      continue;
    }

    const region: NewsRegion | undefined = mentionsMunich
      ? 'munich'
      : (options.region ?? (mentionsBayern ? 'bayern' : undefined));

    items.push({
      id: `${sourceName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${items.length}`,
      source: sourceName,
      title,
      summary,
      url,
      publishedAt,
      origin: 'live',
      region,
      language: options.language,
    });

    if (items.length >= 25) break;
  }

  return items;
}

function detectArticleLanguage(article: CandidateArticle): FeedLanguage {
  if (article.language) return article.language;
  const text = `${article.title} ${article.summary}`;
  if (
    /[äöüß]/iu.test(text) ||
    /(?<![\p{L}])(?:der|die|das|und|für|mit|bei|aus|nach|über|münchen|bayern|war)(?![\p{L}])/iu.test(
      text,
    )
  ) {
    return 'de';
  }
  return 'en';
}

function evaluatePositivity(article: CandidateArticle): {
  score: number;
  matchedTopics: string[];
} {
  const haystack = `${article.title} ${article.summary}`.toLowerCase();
  const topics = new Set<string>();
  let score = 0;

  if (article.region === 'munich' || MUNICH_SIGNALS.test(haystack)) {
    score += 4;
  } else if (article.region === 'bayern' || BAYERN_SIGNALS.test(haystack)) {
    score += 1;
  }

  let topicHits = 0;
  for (const entry of POSITIVE_TOPICS) {
    const pattern = new RegExp(
      String.raw`(?<![\p{L}])${entry.keyword}[\p{L}]*`,
      'u',
    );
    if (pattern.test(haystack)) {
      topics.add(entry.topic);
      score += 2;
      topicHits += 1;
    }
  }

  if (topicHits === 0) {
    return { score: 0, matchedTopics: [] };
  }

  if (topics.size === 0) {
    topics.add('Good News');
  }

  return { score, matchedTopics: Array.from(topics).slice(0, 3) };
}

// Match stories across tracking links and headline casing/whitespace changes.
export function goodNewsArticleKeys(
  article: Pick<CandidateArticle, 'url' | 'title'>,
): string[] {
  const url = new URL(article.url);
  url.hash = '';
  for (const key of [...url.searchParams.keys()]) {
    if (/^(?:utm_|fbclid$|gclid$|mc_cid$|mc_eid$)/iu.test(key))
      url.searchParams.delete(key);
  }
  url.searchParams.sort();
  return [
    `url:${url.href.replace(/\/$/u, '')}`,
    `title:${article.title.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase()}`,
  ];
}

export function rememberGoodNews(
  history: readonly string[],
  articles: readonly CandidateArticle[],
): string[] {
  const keys = new Set(history);
  for (const article of articles) {
    for (const key of goodNewsArticleKeys(article)) {
      keys.delete(key);
      keys.add(key);
    }
  }
  return [...keys].slice(-historyKeyLimit);
}

/** Select unseen uplifting stories, prioritizing Munich before Bayern. */
export function selectGoodNews(
  candidates: readonly CandidateArticle[],
  limit = GOOD_NEWS_BATCH_SIZE,
  excluded: ReadonlySet<string> = new Set(),
): { stories: GoodNewsStory[]; filteredOutCount: number } {
  const seen = new Set(excluded);
  const munichStories: GoodNewsStory[] = [];
  const bayernStories: GoodNewsStory[] = [];
  let filteredOutCount = 0;

  for (const candidate of candidates) {
    if (!candidate.title.trim() || !isArticleUrl(candidate.url)) continue;
    const keys = goodNewsArticleKeys(candidate);
    if (keys.some((key) => seen.has(key))) continue;
    keys.forEach((key) => seen.add(key));

    const combinedText = `${candidate.title} ${candidate.summary}`;
    const language = detectArticleLanguage(candidate);
    if (assessText(combinedText, language).decision !== 'leave') {
      filteredOutCount += 1;
      continue;
    }

    const { score, matchedTopics } = evaluatePositivity(candidate);
    if (!score) {
      filteredOutCount++;
      continue;
    }

    const story: GoodNewsStory = {
      ...candidate,
      score,
      matchedTopics,
    };

    if (candidate.region === 'munich' || MUNICH_SIGNALS.test(combinedText)) {
      munichStories.push({ ...story, region: 'munich' });
    } else {
      bayernStories.push(story);
    }
  }

  munichStories.sort((a, b) => b.score - a.score);
  bayernStories.sort((a, b) => b.score - a.score);

  return {
    stories: [...munichStories, ...bayernStories].slice(0, limit),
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

export function getLocalDayKey(timestamp = Date.now()): string {
  const date = new Date(timestamp);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function isDailyCacheFresh(
  payload: GoodNewsPayload | undefined,
  now = Date.now(),
): payload is GoodNewsPayload {
  if (!payload || !payload.stories.length) return false;
  const age = now - payload.fetchedAt;
  if (age < 0 || age >= DAILY_GOOD_NEWS_TTL_MS) return false;
  return payload.dayKey === getLocalDayKey(now);
}

export function isGoodNewsPayload(value: unknown): value is GoodNewsPayload {
  if (!value || typeof value !== 'object') return false;
  const payload = value as Partial<GoodNewsPayload>;
  return (
    typeof payload.fetchedAt === 'number' &&
    Number.isFinite(payload.fetchedAt) &&
    typeof payload.filteredOutCount === 'number' &&
    Number.isFinite(payload.filteredOutCount) &&
    (payload.dayKey === undefined ||
      (typeof payload.dayKey === 'string' && payload.dayKey.length <= 20)) &&
    (payload.startIndex === undefined ||
      (typeof payload.startIndex === 'number' &&
        Number.isInteger(payload.startIndex) &&
        payload.startIndex >= 0)) &&
    (payload.stale === undefined || typeof payload.stale === 'boolean') &&
    (payload.unavailable === undefined ||
      typeof payload.unavailable === 'boolean') &&
    Array.isArray(payload.stories) &&
    payload.stories.length <= GOOD_NEWS_BATCH_SIZE &&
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
        (item.region === undefined ||
          item.region === 'munich' ||
          item.region === 'bayern') &&
        (item.language === undefined ||
          item.language === 'de' ||
          item.language === 'en') &&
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
