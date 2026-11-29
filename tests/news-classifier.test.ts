import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assessText } from '../utils/news-classifier.ts';
import { evaluationCases } from '../evaluation/cases.ts';
import {
  GOOD_NEWS_BATCH_SIZE,
  GOOD_NEWS_SELECTION_VERSION,
  getLocalDayKey,
  isDailyCacheFresh,
  parseFeedXml,
  selectGoodNews,
  isGoodNewsPayload,
  goodNewsArticleKeys,
  rememberGoodNews,
  formatSummarySentences,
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

test('screening reaches good stories beyond the first 25 RSS entries and keeps a bounded feed size', () => {
  const xml = `<rss>${Array.from({ length: 120 }, (_, index) =>
    index === 40
      ? `<item><title>Ein neuer Gemeinschaftsgarten in München eröffnet</title><link>https://example.org/garden</link></item>`
      : `<item><title>Münchner Sitzungstermine ${index}</title><link>https://example.org/meeting-${index}</link></item>`,
  ).join('')}</rss>`;
  const rows = parseFeedXml(xml, 'Test', { language: 'de', region: 'munich' });
  assert.equal(rows.length, 100);
  assert.deepEqual(
    selectGoodNews(rows).stories.map((story) => story.url),
    ['https://example.org/garden'],
  );
});

test('clear summary benefits count without treating vague praise, negation, crime or foreign events as good news', () => {
  const examples = [
    [
      'Basteln für Familien in München',
      'Vom 30. November bis zum 5. Dezember lädt die Stadt zum kostenlosen Weihnachtsbasteln ein. Das Material wird gestellt.',
      true,
    ],
    [
      'Neue Angebote der Bibliothek in München',
      'Die Teilnahme am Kinder-Workshop ist kostenfrei.',
      true,
    ],
    [
      'Leitsystem erleichtert die Orientierung in Münchner Schulen',
      'Neue Schilder helfen Kindern und Familien.',
      true,
    ],
    [
      'Kultureller Ehrenpreis für eine Münchner Filmemacherin',
      'Die Auszeichnung würdigt ihr Werk.',
      true,
    ],
    [
      'Munich community art activities',
      'Families can enjoy free workshops this weekend.',
      true,
    ],
    [
      'Neue Angebote der Bibliothek in München',
      'Es gibt keine kostenlosen Workshops für Kinder.',
      false,
    ],
    [
      'Neue Angebote der Bibliothek in München',
      'Die Veranstalter sprechen von einem großen Erfolg.',
      false,
    ],
    [
      'Drogenrazzia in München',
      'Nebenan finden kostenlose Workshops für Familien statt.',
      false,
    ],
    [
      'Basteln für Familien in Kopenhagen',
      'Die Stadt bietet kostenlose Workshops an.',
      false,
    ],
  ] as const;
  for (const [title, summary, expected] of examples) {
    const selected = selectGoodNews([
      {
        id: 'summary-benefit',
        source: 'Test',
        title,
        summary,
        url: 'https://example.org/article',
        origin: 'live',
      },
    ]);
    assert.equal(selected.stories.length > 0, expected, title);
  }
});

test('summary sentences keep dates and common titles together', () => {
  assert.equal(
    formatSummarySentences(
      'Am 30. November eröffnet Dr. Bauer den Garten in München. Der Eintritt ist frei.',
      1,
      200,
    ),
    'Am 30. November eröffnet Dr. Bauer den Garten in München.',
  );
});

test('good-news selection shares context rules and does not treat every neutral story as uplifting', () => {
  const rows = parseFeedXml(
    `<rss>
    <item><title>Family reunited in Munich after the war</title><link>https://example.org/reunion</link><description>The community celebrates.</description></item>
    <item><title>Three killed near Munich community garden</title><link>https://example.org/harm</link></item>
    <item><title>Reports of an explosion in Munich remain unverified</title><link>https://example.org/review</link></item>
    <item><title>Munich quarterly meeting dates published</title><link>https://example.org/neutral</link></item>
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

test('prioritizes Munich good news first and fills remaining batch slots from Bayern', () => {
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
      <item><title>Erfolg für Konzert und Kulturfest am Chiemsee in Bayern</title><link>https://example.org/b1</link><description>Großer Erfolg für das Ehrenamt in Oberbayern.</description></item>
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
      `<item><title>Munich community solar park milestone #${index + 1}</title><link>https://example.org/story-${index + 1}</link><description>Clean energy grows in the park.</description></item>`,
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
    selectionVersion: GOOD_NEWS_SELECTION_VERSION,
  };
  assert.equal(isGoodNewsPayload(dailyPayload), true);
  assert.equal(isDailyCacheFresh(dailyPayload, afternoon), true);
  assert.equal(isDailyCacheFresh(dailyPayload, nextMorning), false);
  assert.equal(
    isDailyCacheFresh(
      { ...dailyPayload, selectionVersion: undefined },
      afternoon,
    ),
    false,
  );

  const oversized = {
    ...dailyPayload,
    stories: [...dailyPayload.stories, dailyPayload.stories[0]!],
  };
  assert.equal(isGoodNewsPayload(oversized), false);
});

test('good news requires an affirmative benefit and rejects crime, neutral places, and setbacks', () => {
  const rejected = [
    [
      'Großeinsatz in München: Drogen, Prostitution und Potenzhonig: Polizei und Zoll kontrollieren Läden im Bahnhofsviertel',
      '430 Beamte von Zoll und Polizei schlagen am Donnerstagabend in Friseurgeschäften, Kiosken und Shisha-Bars zu – sie finden jede Menge.',
      'de',
    ],
    [
      'Münchner Polizei feiert Erfolg nach Drogenrazzia',
      'Die Ermittlungen dauern an.',
      'de',
    ],
    [
      'München: Aktuelle Nachrichten aus der Stadt',
      'Neue Termine im Museum und am Marienplatz.',
      'de',
    ],
    [
      'Münchner Mietpreise steigen weiter',
      'Neue Preise für Familien in der Nachbarschaft.',
      'de',
    ],
    [
      'Kulturfestival in München abgesagt',
      'Die Eröffnung findet nicht statt.',
      'de',
    ],
    [
      'Keine Eröffnung des neuen Museums',
      'Das Museum wird nicht eröffnet.',
      'de',
    ],
    [
      'Familien warten auf Hilfe',
      'Hoffnung für Kinder in der Nachbarschaft.',
      'de',
    ],
    [
      'Luxus statt Pflege: Investor plant teures Wohnen im Preysing-Karree',
      'Wo früher Pflege und Nachbarschaft den Alltag prägten, plant ein Investor nun Luxuswohnungen.',
      'de',
    ],
    [
      'CSU will Mobilitätspunkte als Parkplätze freigeben',
      'Das Mobilitätsreferat widerspricht und plant keine Änderung.',
      'de',
    ],
    [
      'Großrazzia im Bahnhofsviertel: Drei Betriebe dichtgemacht',
      'Polizei und Zoll werten den Einsatz als vollen Erfolg. Ermittler entdeckten gravierende Verstöße.',
      'de',
    ],
    [
      'Söder spricht über Münchens Oberbürgermeister',
      'Im Theater spricht er trotz des Olympia-Erfolgs nicht von Freundschaft.',
      'de',
    ],
    [
      'Police raid near a new community garden',
      'Officers celebrate a successful drug bust.',
      'en',
    ],
    [
      'No breakthrough in solar research',
      'The community has no new milestone to celebrate.',
      'en',
    ],
  ];
  for (const [title, summary, language] of rejected) {
    const stories = selectGoodNews([
      {
        id: 'example',
        title: title!,
        summary: summary!,
        language: language as 'en' | 'de',
        source: 'Test',
        url: 'https://example.org/story',
        origin: 'live',
        region: 'munich',
      },
    ]).stories;
    assert.equal(stories.length, 0, title);
  }
  for (const [title, summary] of [
    [
      'Neuer Park an der Isar eröffnet',
      'Familien pflanzen gemeinsam Wildblumen.',
    ],
    [
      'Münchner Museum eröffnet kostenlose Ausstellung',
      'Mehr Kultur für die Nachbarschaft.',
    ],
    [
      'Ehrenamtliche spenden für die Bibliothek',
      'Die Gemeinschaft freut sich über neue Bücher.',
    ],
    [
      'Forschungsteam meldet Durchbruch bei erneuerbarer Energie',
      'Die Forschung verbessert Solarzellen.',
    ],
  ]) {
    assert.equal(
      selectGoodNews([
        {
          id: 'example',
          title: title!,
          summary: `${summary!} In München.`,
          language: 'de',
          source: 'Test',
          url: 'https://example.org/story',
          origin: 'live',
          region: 'munich',
        },
      ]).stories.length,
      1,
      title,
    );
  }
});

test('batches interleave eligible publishers instead of filling from the first feed', () => {
  const articles = ['A', 'B', 'C'].flatMap((source) =>
    Array.from({ length: 12 }, (_, index) => ({
      id: `${source}-${index}`,
      source,
      title: `Community garden opens in Munich ${source} ${index}`,
      summary: 'Volunteers celebrate.',
      url: `https://example.org/${source}/${index}`,
      origin: 'live' as const,
      region: 'munich' as const,
      language: 'en' as const,
    })),
  );
  const selected = selectGoodNews(articles).stories;
  assert.deepEqual(
    selected.map((story) => story.source),
    ['A', 'B', 'C', 'A', 'B', 'C', 'A', 'B', 'C', 'A'],
  );
  const syndicated = articles.map((article) => ({
    ...article,
    title: article.title.replace(` ${article.source} `, ' '),
    url: article.url.replace(`/${article.source}/`, '/'),
  }));
  const mixed = selectGoodNews(syndicated).stories;
  assert.equal(new Set(mixed.map((story) => story.url)).size, 10);
  assert.equal(new Set(mixed.map((story) => story.source)).size, 3);
});

test('article text must establish a Munich or Bavaria location, even with regional feed metadata', () => {
  const xml = `<rss>
    <item><title>Kopenhagen verbietet Werbung für klimaschädlichen Transport, Gericht stärkt Rechte queerer Menschen in Trinidad und Tobago</title><link>https://example.org/copenhagen-roundup</link><description>Gute Nachrichten für eine gute Wochenmitte.</description></item>
    <item><title>Neuer Gemeinschaftsgarten in Kopenhagen eröffnet</title><link>https://example.org/copenhagen-garden</link></item>
    <item><title>Neuer Solarpark in Berlin eröffnet</title><link>https://example.org/berlin</link></item>
    <item><title>Wald in den österreichischen Alpen aufgeforstet</title><link>https://example.org/austria</link></item>
    <item><title>Neuer Gemeinschaftsgarten eröffnet</title><link>https://example.org/unknown</link></item>
    <item><title>Neuer Gemeinschaftsgarten in Schwabing eröffnet</title><link>https://example.org/munich</link></item>
    <item><title>Neuer Naturpark in Regensburg eröffnet</title><link>https://example.org/bavaria</link></item>
  </rss>`;
  const candidates = parseFeedXml(xml, 'SZ München', {
    language: 'de',
    region: 'munich',
  });
  assert.equal(candidates[1]?.summary, '');
  assert.equal(candidates[1]?.region, 'munich');
  const selected = selectGoodNews(candidates);
  assert.deepEqual(
    selected.stories.map((story) => story.url),
    ['https://example.org/munich', 'https://example.org/bavaria'],
  );
  assert.deepEqual(
    selected.stories.map((story) => story.region),
    ['munich', 'bayern'],
  );
  // Cached articles from the old fallback may retain its metadata. Neither
  // that flag nor a forged local region can bypass the current location rule.
  const legacy = candidates.slice(0, 5).map((candidate) => ({
    ...candidate,
    summary: `Uplifting story from ${candidate.source}.`,
    curated: true,
    region: 'munich' as const,
  }));
  assert.equal(selectGoodNews(legacy).stories.length, 0);
});

test('unseen articles stay within Munich and Bavaria and keep their geographic ranking', () => {
  const candidates = [
    ...parseFeedXml(
      '<rss><item><title>Neuer Solarpark in Deutschland eröffnet</title><link>https://example.org/germany</link></item></rss>',
      'Other news',
      { language: 'de', region: 'other' },
    ),
    ...parseFeedXml(
      '<rss><item><title>Ein neuer Naturpark in Bayern eröffnet</title><link>https://example.org/bayern</link></item></rss>',
      'Bayern',
      { language: 'de', region: 'bayern' },
    ),
    ...parseFeedXml(
      '<rss><item><title>Ein neuer Naturpark in München eröffnet</title><link>https://example.org/munich</link></item></rss>',
      'München',
      { language: 'de', region: 'munich' },
    ),
  ];
  assert.deepEqual(
    selectGoodNews(candidates).stories.map((story) => story.region),
    ['munich', 'bayern'],
  );
  const seen = new Set(goodNewsArticleKeys(candidates[2]!));
  assert.deepEqual(
    selectGoodNews(candidates, 10, seen).stories.map((story) => story.region),
    ['bayern'],
  );
  const allRegionalRead = new Set([
    ...goodNewsArticleKeys(candidates[1]!),
    ...goodNewsArticleKeys(candidates[2]!),
  ]);
  assert.equal(
    selectGoodNews(candidates, 10, allRegionalRead).stories.length,
    0,
  );
});

test('new batches exclude consumed stories until the feed has no unseen articles', () => {
  const rows = parseFeedXml(
    `<rss>${Array.from(
      { length: 25 },
      (_, index) =>
        `<item><title>Munich community solar park milestone ${index}</title><link>https://example.org/story-${index}</link></item>`,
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
    '<rss><item><title>Community solar park opens in Munich</title><link>https://example.org/park?utm_source=rss#news</link></item></rss>',
    'Test',
  );
  assert.ok(story);
  const history = rememberGoodNews([], [story]);
  const renamed = {
    ...story,
    title: 'Volunteers open a new solar garden in Munich',
    url: 'https://example.org/park?fbclid=123',
  };
  const syndicated = {
    ...story,
    title: '  COMMUNITY   solar park opens in Munich ',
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
