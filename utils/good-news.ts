import { assessText } from './news-classifier.ts';

export type NewsRegion = 'munich' | 'bayern' | 'other';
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
export const GOOD_NEWS_SELECTION_VERSION = 5;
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
  selectionVersion?: number;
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
  // The city's own search publishes RSS pages with 20 news reports each.
  // Include the latest 100 reports, rather than appointments and roadworks.
  ...Array.from({ length: 5 }, (_, page) => ({
    id: `rathaus-umschau-${page}`,
    name: 'Rathaus Umschau',
    url: `https://ru.muenchen.de/suche?types%5B0%5D=3&format=rss&offset=${page * 20}`,
    region: 'munich' as const,
    language: 'de' as const,
    requireRegionalMention: true,
  })),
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
  /(?<![\p{L}])(?:bayern\p{L}*|bayerisch\p{L}*|bavaria\p{L}*|oberbayern|niederbayern|oberpfalz|franken|schwaben|allgäu|chiemsee|starnberg\p{L}*|tegernsee|ammersee|zugspitze|neuschwanstein|augsburg|nürnberg|regensburg|würzburg|ingolstadt|rosenheim|passau|bamberg|freising|dachau|landsberg|berchtesgaden|garmisch)(?![\p{L}])/iu;

function detectRegion(text: string): 'munich' | 'bayern' | undefined {
  if (MUNICH_SIGNALS.test(text)) return 'munich';
  if (BAYERN_SIGNALS.test(text)) return 'bayern';
}

// Location establishes eligibility, not positivity. Topics still need an
// affirmative benefit; a neutral museum or family mention is not enough.
const POSITIVE_TOPICS = [
  {
    topic: 'Community',
    pattern:
      /(?<![\p{L}])(?:volunteer\p{L}*|community|kindness|ehrenamt\p{L}*|nachbarschaft\p{L}*|gemeinschaft\p{L}*|spend\p{L}*)(?![\p{L}])/iu,
  },
  {
    topic: 'Nature',
    pattern:
      /(?<![\p{L}])(?:garden\p{L}*|park\p{L}*|wildlife|forest\p{L}*|tree\p{L}*|ocean|coral|natur\p{L}*|wildblumen|arten\p{L}*|wald\p{L}*|bäume|garten|gärten)(?![\p{L}])/iu,
  },
  {
    topic: 'Culture',
    pattern:
      /(?<![\p{L}])(?:museum|library|music\p{L}*|concert\p{L}*|festival|kultur\p{L}*|konzert\p{L}*|ausstellung\p{L}*|bücherei|bibliothek)(?![\p{L}])/iu,
  },
  {
    topic: 'Clean energy',
    pattern:
      /(?<![\p{L}])(?:solar\p{L}*|renewable\p{L}*|clean energy|erneuerbar\p{L}*|energiewende|windkraft\p{L}*)(?![\p{L}])/iu,
  },
  {
    topic: 'Mobility',
    pattern:
      /(?<![\p{L}])(?:bike\p{L}*|cycling|fahrrad\p{L}*|radweg\p{L}*|radwege\p{L}*|nahverkehr)(?![\p{L}])/iu,
  },
  {
    topic: 'Science',
    pattern:
      /(?<![\p{L}])(?:research\p{L}*|science|breakthrough|forschung\p{L}*|wissenschaft\p{L}*|durchbruch)(?![\p{L}])/iu,
  },
  {
    topic: 'Health',
    pattern:
      /(?<![\p{L}])(?:recover\p{L}*|cure\p{L}*|vaccine\p{L}*|heal\p{L}*|heilung|genesung|therapie\p{L}*|gesundheit\p{L}*)(?![\p{L}])/iu,
  },
  {
    topic: 'Achievement',
    pattern:
      /(?<![\p{L}])(?:award\p{L}*|milestone|auszeichnung\p{L}*|ehrenpreis\p{L}*|geehrt|erfolg\p{L}*|gewonnen)(?![\p{L}])/iu,
  },
  {
    topic: 'Together',
    pattern:
      /(?<![\p{L}])(?:family|families|children|familie\p{L}*|kinder\p{L}*|reunit\p{L}*|wiedervereint)(?![\p{L}])/iu,
  },
];
const positiveOutcome = {
  en: /(?<![\p{L}])(?:open(?:s|ed|ing)?|reopen\p{L}*|brighten\p{L}*|restore\p{L}*|rebuild\p{L}*|plant(?:s|ed|ing)?|clean(?:s|ed|ing)?|improve\p{L}*|protect\p{L}*|donat\p{L}*|reunit\p{L}*|rescued|recover\p{L}*|cured?|celebrat\p{L}*|breakthrough|milestone|award\p{L}*)(?![\p{L}])/giu,
  de: /(?<![\p{L}])(?:eröffn\p{L}*|wiedereröffn\p{L}*|eingeweiht|restauriert|gepflanzt|aufgeforstet|gereinigt|verbessert|erleichter\p{L}*|erschließ\p{L}*|erschliess\p{L}*|geschützt|gerettet|wiedervereint|genesen|geheilt|heilung|durchbruch|auszeichnung\p{L}*|ausgezeichnet|ehrung\p{L}*|ehrenpreis\p{L}*|geehrt|gewonnen|erfolg\p{L}*|spend\p{L}*|blüh\p{L}*|nachwuchs|kostenlos\p{L}*|kostenfrei\p{L}*|gratis)(?![\p{L}])/giu,
};
// A summary may establish a concrete benefit, but vague praise such as
// "success" or "hope" must not turn an unrelated neutral headline into news.
const summaryBenefit = {
  en: /(?<![\p{L}])(?:free (?:entry|admission|workshop\p{L}*|activit\p{L}*)|reopened|restored|reunited|rescued|recovered|cured)(?![\p{L}])/giu,
  de: /(?<![\p{L}])(?:kostenlos\p{L}*|kostenfrei\p{L}*|gratis|wiedereröffnet|restauriert|gepflanzt|aufgeforstet|verbessert|erleichtert|geschützt|gerettet|wiedervereint|genesen|geheilt)(?![\p{L}])/giu,
};
const negativeReport =
  /(?<![\p{L}])(?:großeinsatz\p{L}*|grosseinsatz\p{L}*|polizeieinsatz\p{L}*|\p{L}*razzia\p{L}*|durchsuchung\p{L}*|drogen\p{L}*|prostitution|potenzhonig|festnahm\p{L}*|verhaft\p{L}*|ermittl\p{L}*|verstöße\p{L}*|betrug\p{L}*|straftat\p{L}*|police (?:raid|operation)\p{L}*|drug (?:raid|bust|trafficking)\p{L}*|arrest\p{L}*|fraud|abgesagt|gescheitert|scheitert|verzögert|bedroht|schließung\p{L}*|preissteigerung\p{L}*|cancelled|canceled|failed|delayed|threatened)(?![\p{L}])/iu;
const promotion =
  /(?<![\p{L}])(?:abos?|abonnement\p{L}*|rabattcode\p{L}*|gewinnspiel\p{L}*|partnerangebot\p{L}*)(?![\p{L}])|unsere.{0,25}kampagne|good news challenge/iu;

function hasAffirmativeMatch(text: string, pattern: RegExp): boolean {
  for (const match of text.matchAll(pattern)) {
    const prefix = text.slice(Math.max(0, match.index - 70), match.index);
    if (
      !/(?:^|\s)(?:no|not|never|without|kein(?:e|en|em|er|es)?|nicht|ohne)\s+(?:[\p{L}'-]+\s+){0,3}$/iu.test(
        prefix,
      )
    )
      return true;
  }
  return false;
}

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
    // Dates and common titles are not sentence endings ("30. November", "Dr.").
    .split(
      /(?<=[.!?])(?<!\b\d{1,2}\.)(?<!\b(?:Dr|Prof|Mr|Mrs|Ms|St|bzw|ca|vgl|z|B)\.)\s+/u,
    )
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

    // Keep missing summaries empty. A publisher name such as "SZ München"
    // must never become invented article text or evidence of its location.
    const summary = rawSummary.slice(0, 1200);
    const region = detectRegion(`${title} ${summary}`);
    if (options.requireRegionalMention && !region) continue;

    items.push({
      id: `${sourceName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${items.length}`,
      source: sourceName,
      title,
      summary,
      url,
      publishedAt,
      origin: 'live',
      region: region ?? options.region,
      language: options.language,
    });

    if (items.length >= 100) break;
  }

  return items;
}

function detectArticleLanguage(article: CandidateArticle): FeedLanguage {
  if (article.language) return article.language;
  const text = `${article.title} ${article.summary}`;
  if (
    /[äöüß]/iu.test(text) ||
    /(?<![\p{L}])(?:der|die|das|und|für|mit|bei|aus|nach|über|münchen|bayern)(?![\p{L}])/iu.test(
      text,
    )
  ) {
    return 'de';
  }
  return 'en';
}

function evaluatePositivity(
  article: CandidateArticle,
  language: FeedLanguage,
): {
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

  if (
    negativeReport.test(haystack) ||
    promotion.test(article.title) ||
    (!hasAffirmativeMatch(article.title, positiveOutcome[language]) &&
      !hasAffirmativeMatch(
        formatSummarySentences(article.summary, 2, 600),
        summaryBenefit[language],
      ))
  )
    return { score: 0, matchedTopics: [] };
  for (const entry of POSITIVE_TOPICS) {
    if (entry.pattern.test(haystack)) {
      topics.add(entry.topic);
      score += 2;
    }
  }
  if (!topics.size) return { score: 0, matchedTopics: [] };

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

/** Select unseen uplifting Munich stories, then Bayern; never elsewhere. */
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

    // Older caches used the publisher name as a placeholder summary. Remove
    // that invented text before it can supply a misleading location.
    const article = {
      ...candidate,
      summary:
        candidate.summary === `Uplifting story from ${candidate.source}.`
          ? ''
          : candidate.summary,
    };
    const combinedText = `${article.title} ${article.summary}`;
    // Recheck article text even for cached stories. Old feed metadata and
    // publisher names cannot admit international stories after an update.
    const region = detectRegion(combinedText);
    if (!region) {
      filteredOutCount++;
      continue;
    }
    const language = detectArticleLanguage(article);
    if (assessText(combinedText, language).decision !== 'leave') {
      filteredOutCount += 1;
      continue;
    }

    const { score, matchedTopics } = evaluatePositivity(
      { ...article, region },
      language,
    );
    if (!score) {
      filteredOutCount++;
      continue;
    }

    const story: GoodNewsStory = {
      ...article,
      region,
      score,
      matchedTopics,
    };

    if (region === 'munich') munichStories.push(story);
    else bayernStories.push(story);
  }

  const stories: GoodNewsStory[] = [];
  // Take one eligible article per publisher each round. Deduplicate while
  // choosing, so syndicated copies cannot give the first feed every slot.
  for (const regionalStories of [munichStories, bayernStories]) {
    const sources = new Map<string, GoodNewsStory[]>();
    for (const story of regionalStories.sort((a, b) => b.score - a.score)) {
      const queue = sources.get(story.source) ?? [];
      queue.push(story);
      sources.set(story.source, queue);
    }
    let added = true;
    while (added && stories.length < limit) {
      added = false;
      for (const queue of sources.values()) {
        let story = queue.shift();
        while (story && goodNewsArticleKeys(story).some((key) => seen.has(key)))
          story = queue.shift();
        if (!story) continue;
        goodNewsArticleKeys(story).forEach((key) => seen.add(key));
        stories.push(story);
        added = true;
        if (stories.length >= limit) break;
      }
    }
  }
  return {
    stories,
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
  if (payload.selectionVersion !== GOOD_NEWS_SELECTION_VERSION) return false;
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
    (payload.selectionVersion === undefined ||
      (typeof payload.selectionVersion === 'number' &&
        Number.isInteger(payload.selectionVersion) &&
        payload.selectionVersion > 0)) &&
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
          item.region === 'bayern' ||
          item.region === 'other') &&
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
