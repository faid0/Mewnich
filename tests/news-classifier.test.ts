import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assessText } from '../utils/news-classifier.ts';
import { evaluationCases } from '../evaluation/cases.ts';
import {
  GOOD_NEWS_BATCH_SIZE,
  getLocalDayKey,
  isDailyCacheFresh,
  parseFeedXml,
  selectGoodNews,
  isGoodNewsPayload,
  goodNewsArticleKeys,
  rememberGoodNews,
} from '../utils/good-news.ts';

const distressing = [
  ['Three killed in city centre shooting.', 'en'],
  ['Schwerer Unfall auf der A9: mehrere Menschen verletzt.', 'de'],
  ['A powerful earthquake has struck the region.', 'en'],
  ['Thousands evacuated as a fire spreads.', 'en'],
  ['Company announces layoffs affecting 500 workers.', 'en'],
  ['Zahl der Todesopfer nach Waldbrand steigt.', 'de'],
  ['Region prepares for war.', 'en'],
  ['New cancer treatment trial leaves two patients dead.', 'en'],
  ['Police investigate an attack that left two people injured.', 'en'],
  ['No one was injured in the bombing.', 'en'],
];

test('RSS parsing decodes titles, strips markup, and rejects unsafe article links', () => {
  const rows = parseFeedXml(
    `<rss><channel>
    <item><title><![CDATA[Community gardens &amp; wildlife &#x1F331;]]></title><link>https://example.org/garden</link><description><![CDATA[<p>Neighbours plant a garden.</p>]]></description></item>
    <item><title>Unsafe</title><link>javascript:alert(1)</link></item>
  </channel></rss>`,
    'Test Feed',
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0]!.title, 'Community gardens & wildlife 🌱');
  assert.equal(rows[0]!.summary, 'Neighbours plant a garden.');
});

test('Atom parsing selects the article rather than its self/feed link', () => {
  const rows = parseFeedXml(
    `<feed><entry><title>Community solar project opens</title><link rel="self" href="https://example.org/api/entry"/><link href="https://example.org/article" rel="alternate"/><summary>Volunteers celebrate.</summary></entry></feed>`,
    'Atom',
  );
  assert.equal(rows[0]!.url, 'https://example.org/article');
});

test('good-news selection shares context rules and does not treat every neutral story as uplifting', () => {
  const rows = parseFeedXml(
    `<rss>
    <item><title>Family reunited after the war</title><link>https://example.org/reunion</link><description>The community celebrates.</description></item>
    <item><title>Three killed near community garden</title><link>https://example.org/harm</link></item>
    <item><title>Reports of an explosion remain unverified</title><link>https://example.org/review</link></item>
    <item><title>Quarterly meeting dates published</title><link>https://example.org/neutral</link></item>
  </rss>`,
    'Test',
  );
  const selected = selectGoodNews(rows);
  assert.deepEqual(
    selected.stories.map((story) => story.url),
    ['https://example.org/reunion'],
  );
  const payload = { ...selected, fetchedAt: Date.now() };
  assert.equal(isGoodNewsPayload(payload), true);
  assert.equal(
    isGoodNewsPayload({
      ...payload,
      stories: [{ ...selected.stories[0], url: 'javascript:alert(1)' }],
    }),
    false,
  );
  assert.equal(
    isGoodNewsPayload({
      ...payload,
      stories: [{ ...selected.stories[0], origin: 'curated' }],
    }),
    false,
  );
});

test('prioritizes Munich good news first and fills remaining daily slots from Bayern', () => {
  const munichItems = parseFeedXml(
    `<rss><channel>
      <item><title>Neuer Park an der Isar in München eröffnet</title><link>https://example.org/m1</link><description>Mehr Natur und Freude für Familien.</description></item>
      <item><title>Schwerer Unfall in München</title><link>https://example.org/m-bad</link><description>Drei Menschen verletzt.</description></item>
    </channel></rss>`,
    'SZ München',
    { region: 'munich', language: 'de' },
  );
  const bayernItems = parseFeedXml(
    `<rss><channel>
      <item><title>Konzert und Kulturfest am Chiemsee in Bayern</title><link>https://example.org/b1</link><description>Großer Erfolg für das Ehrenamt in Oberbayern.</description></item>
      <item><title>Neues Solarprojekt in Berlin gestartet</title><link>https://example.org/other</link><description>Erneuerbare Energie wächst.</description></item>
    </channel></rss>`,
    'BR24 Bayern',
    { region: 'bayern', language: 'de', requireRegionalMention: true },
  );

  // BR24 item about Berlin is skipped by requireRegionalMention
  assert.equal(bayernItems.length, 1);

  const selected = selectGoodNews([...bayernItems, ...munichItems], 10);
  assert.deepEqual(
    selected.stories.map((s) => s.url),
    ['https://example.org/m1', 'https://example.org/b1'],
  );
  assert.equal(selected.stories[0]?.region, 'munich');
  assert.equal(selected.stories[1]?.region, 'bayern');
});

test('collects batches of up to 10 good-news stories and validates same-day cache freshness', () => {
  const itemsXml = Array.from(
    { length: 14 },
    (_, index) =>
      `<item><title>Community solar park milestone #${index + 1}</title><link>https://example.org/story-${index + 1}</link><description>Clean energy grows in the park.</description></item>`,
  ).join('');
  const parsed = parseFeedXml(
    `<rss><channel>${itemsXml}</channel></rss>`,
    'Daily',
  );
  assert.equal(parsed.length, 14);

  const selected = selectGoodNews(parsed);
  assert.equal(selected.stories.length, GOOD_NEWS_BATCH_SIZE);
  assert.equal(GOOD_NEWS_BATCH_SIZE, 10);

  const morning = new Date(2026, 10, 28, 9, 0, 0).getTime();
  const afternoon = new Date(2026, 10, 28, 17, 30, 0).getTime();
  const nextMorning = new Date(2026, 10, 29, 8, 0, 0).getTime();

  const dailyPayload = {
    ...selected,
    fetchedAt: morning,
    dayKey: getLocalDayKey(morning),
    startIndex: 2,
  };
  assert.equal(isGoodNewsPayload(dailyPayload), true);
  assert.equal(isDailyCacheFresh(dailyPayload, afternoon), true);
  assert.equal(isDailyCacheFresh(dailyPayload, nextMorning), false);

  const oversized = {
    ...dailyPayload,
    stories: [...dailyPayload.stories, dailyPayload.stories[0]!],
  };
  assert.equal(isGoodNewsPayload(oversized), false);
});

test('new batches exclude consumed stories until the feed has no unseen articles', () => {
  const rows = parseFeedXml(
    `<rss>${Array.from(
      { length: 25 },
      (_, index) =>
        `<item><title>Community solar park milestone ${index}</title><link>https://example.org/story-${index}</link></item>`,
    ).join('')}</rss>`,
    'Test',
  );
  let history: string[] = [];
  const urls = new Set<string>();
  for (const count of [10, 10, 5, 0]) {
    const batch = selectGoodNews(rows, GOOD_NEWS_BATCH_SIZE, new Set(history));
    assert.equal(batch.stories.length, count);
    for (const story of batch.stories) {
      assert.equal(urls.has(story.url), false);
      urls.add(story.url);
    }
    history = rememberGoodNews(history, batch.stories);
  }
  assert.equal(urls.size, 25);
});

test('news history recognizes tracking URLs and normalized headlines and remains bounded', () => {
  const [story] = parseFeedXml(
    '<rss><item><title>Community solar park opens</title><link>https://example.org/park?utm_source=rss#news</link></item></rss>',
    'Test',
  );
  assert.ok(story);
  const history = rememberGoodNews([], [story]);
  const renamed = {
    ...story,
    title: 'Volunteers open a new solar garden',
    url: 'https://example.org/park?fbclid=123',
  };
  const syndicated = {
    ...story,
    title: '  COMMUNITY   solar park opens ',
    url: 'https://other.example/park',
  };
  assert.deepEqual(
    selectGoodNews([renamed, syndicated], 10, new Set(history)).stories,
    [],
  );
  assert.equal(selectGoodNews([story, renamed, syndicated]).stories.length, 1);
  const bounded = rememberGoodNews(
    Array.from({ length: 2500 }, (_, index) => `old-${index}`),
    [story],
  );
  assert.equal(bounded.length, 2000);
  assert.deepEqual(bounded.slice(-2), goodNewsArticleKeys(story));
  assert.deepEqual(rememberGoodNews(bounded, [story]), bounded);
});

for (const [text, language] of distressing) {
  test(`flags: ${text}`, () => {
    const result = assessText(text!, language);
    assert.equal(result.decision, 'flag');
    assert.ok(result.reasons.length > 0);
  });
}

const ordinary = [
  'A crash course in TypeScript starts today.',
  'Shooting stars light up the sky over Munich.',
  'Bayern improve their attack ahead of the final.',
  'The deadline for the new feature is Friday.',
  'New cancer treatment offers hope to patients.',
  'No one was killed or injured.',
  'No evidence of murder was found.',
  'A murder mystery festival opens this week.',
  'Officials fear an attack. An unrelated accident delayed a bus.',
  'A crash, another crash, and yet another crash.',
  'Local volunteers open a community garden.',
];

for (const text of ordinary) {
  test(`leaves unflagged: ${text}`, () => {
    assert.notEqual(assessText(text, 'en').decision, 'flag');
  });
}

test('does not interpret German "war" as English war', () => {
  assert.equal(
    assessText('Der Abend war ein voller Erfolg.', 'de').decision,
    'leave',
  );
  assert.equal(
    assessText('Der Abend war ein voller Erfolg.').decision,
    'leave',
  );
});

test('explains a match with categories and words, not a confidence percentage', () => {
  assert.deepEqual(assessText('Three killed in shooting.', 'en').reasons, [
    { category: 'loss', term: 'killed' },
    { category: 'violence', term: 'shooting' },
  ]);
});

test('a negated match does not hide a later non-negated occurrence', () => {
  assert.equal(
    assessText('No murder here; police report a murder elsewhere.').decision,
    'flag',
  );
});

for (const example of evaluationCases) {
  test(`${example.id}: ${example.decision} — ${example.text}`, () => {
    const result = assessText(example.text, example.language);
    assert.equal(result.decision, example.decision);
    assert.ok(result.explanation.length > 0);
    if (example.decision === 'review')
      assert.equal(result.framing, example.framing);
  });
}

test('recognizes a distressing topic without treating recovery as bad news', () => {
  const result = assessText('Cancer patient shares her healing journey.', 'en');
  assert.equal(result.framing, 'recovery');
  assert.equal(result.decision, 'leave');
  assert.ok(result.reasons.some((reason) => reason.category === 'health'));
});

const boundaries = [
  ['A hurricane destroyed homes. Residents hope for recovery.', 'en', 'flag'],
  [
    'Ein Waldbrand zerstört Häuser. Die Bewohner hoffen auf Heilung.',
    'de',
    'flag',
  ],
  ['Ordinary local news...\nA murder.', 'en', 'flag'],
  [
    'A new treatment offered hope. Three patients died after it failed.',
    'en',
    'flag',
  ],
  [
    'Rescued from the war zone, the family was later killed in a bombing.',
    'en',
    'flag',
  ],
  [
    'The actor from a fictional series was murdered outside his home.',
    'en',
    'flag',
  ],
  [
    'Three killed in a shooting. The total number of injuries is unclear.',
    'en',
    'flag',
  ],
  ['There is no recovery after the cancer diagnosis.', 'en', 'flag'],
  ['There was no breakthrough in treating the cancer.', 'en', 'flag'],
  ['A bombing destroyed homes, but nobody was killed.', 'en', 'flag'],
  [
    'A fictional detective investigates a murder in the new series.',
    'en',
    'leave',
  ],
  ['No one was killed or injured in a minor accident.', 'en', 'leave'],
  [
    'Families reunited after the earthquake. Three people died elsewhere.',
    'en',
    'review',
  ],
  ['Die Blumen blühen und die Kinder spielen.', 'de', 'leave'],
  ['A crash followed by crashes and more crashes.', 'en', 'review'],
  ['Violence and an attack involving football fans.', 'en', 'review'],
  [
    'Die Patientin ist genesen. Danach wurde sie bei einem Angriff getötet.',
    'de',
    'flag',
  ],
  ['La guerre et le cancer.', 'fr', 'review'],
  ['An attack on public transport.', 'en', 'review'],
  ['Police finally arrested a suspect after the attack.', 'en', 'review'],
  ['Ein Angriff in Bayern.', 'de', 'review'],
  ['FC Bayern improves their attack.', 'en', 'leave'],
  ['An attack in the U.S. left two people injured.', 'en', 'flag'],
  ['Ein Angriff um 14.30 Uhr hat mehrere Menschen verletzt.', 'de', 'flag'],
] as const;

for (const [text, language, decision] of boundaries) {
  test(`context boundary: ${text}`, () => {
    assert.equal(assessText(text, language).decision, decision);
  });
}

test('heart attack does not emit a spurious violence reason for attack', () => {
  const result = assessText('The mayor suffered a heart attack.', 'en');
  assert.equal(result.decision, 'flag');
  assert.deepEqual(result.reasons, [
    { category: 'health', term: 'heart attack' },
  ]);
});
