import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assessText } from '../utils/news-classifier.ts';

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
    assert.equal(result.flagged, true);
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
    assert.equal(assessText(text, 'en').flagged, false);
  });
}

test('does not interpret German "war" as English war', () => {
  assert.equal(
    assessText('Der Abend war ein voller Erfolg.', 'de').flagged,
    false,
  );
  assert.equal(assessText('Der Abend war ein voller Erfolg.').flagged, false);
});

test('explains a match with categories and words, not a confidence percentage', () => {
  assert.deepEqual(assessText('Three killed in shooting.', 'en').reasons, [
    { category: 'loss', term: 'killed' },
    { category: 'violence', term: 'shooting' },
  ]);
});

test('a negated match does not hide a later non-negated occurrence', () => {
  assert.equal(
    assessText('No murder here; police report a murder elsewhere.').flagged,
    true,
  );
});
