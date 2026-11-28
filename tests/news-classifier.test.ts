import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assessText } from '../utils/news-classifier.ts';
import { evaluationCases } from '../evaluation/cases.ts';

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
