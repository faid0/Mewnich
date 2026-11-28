import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assessText } from '../utils/news-classifier.ts';
import { evaluationCases } from '../evaluation/cases.ts';

for (const example of evaluationCases) {
  test(`${example.id}: ${example.decision} — ${example.text}`, () => {
    const result = assessText(example.text, example.language);
    assert.equal(result.decision, example.decision);
    assert.equal(result.flagged, example.decision === 'flag');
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
] as const;

for (const [text, language, decision] of boundaries) {
  test(`context boundary: ${text}`, () => {
    assert.equal(assessText(text, language).decision, decision);
  });
}
