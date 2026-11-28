import { performance } from 'node:perf_hooks';
import { evaluationCases, type EvaluationCase } from '../evaluation/cases.ts';
import { assessBaseline } from '../evaluation/keyword-baseline.ts';
import { assessText } from '../utils/news-classifier.ts';

function metrics(cases: EvaluationCase[], classifier: 'baseline' | 'context') {
  let trueFlags = 0;
  let falseFlags = 0;
  let missedFlags = 0;
  let correctDecisions = 0;
  let correctFraming = 0;
  const start = performance.now();
  for (const example of cases) {
    const assessment =
      classifier === 'context'
        ? assessText(example.text, example.language)
        : {
            decision: assessBaseline(example.text, example.language).flagged
              ? 'flag'
              : 'leave',
            framing: undefined,
          };
    const flagged = assessment.decision === 'flag';
    if (flagged && example.decision === 'flag') trueFlags++;
    if (flagged && example.decision !== 'flag') falseFlags++;
    if (!flagged && example.decision === 'flag') missedFlags++;
    if (assessment.decision === example.decision) correctDecisions++;
    if (assessment.framing === example.framing) correctFraming++;
  }
  const percent = (n: number, d: number) =>
    d ? `${((100 * n) / d).toFixed(1)}%` : 'n/a';
  return {
    classifier,
    cases: cases.length,
    decisions: `${correctDecisions}/${cases.length}`,
    framing:
      classifier === 'context' ? `${correctFraming}/${cases.length}` : 'n/a',
    precision: percent(trueFlags, trueFlags + falseFlags),
    recall: percent(trueFlags, trueFlags + missedFlags),
    falseFlags,
    missedFlags,
    ms: (performance.now() - start).toFixed(1),
  };
}

console.log(
  'Curated regression examples, NOT a held-out or representative news benchmark.',
);
console.log(
  'CNN excerpts were supplied by the user; other headlines are synthetic.',
);
for (const [name, cases] of [
  ['All examples', evaluationCases],
  [
    'CNN examples',
    evaluationCases.filter((c) => c.source === 'user-provided CNN excerpt'),
  ],
  [
    'English synthetic',
    evaluationCases.filter(
      (c) => c.source === 'synthetic' && c.language === 'en',
    ),
  ],
  [
    'German synthetic',
    evaluationCases.filter(
      (c) => c.source === 'synthetic' && c.language === 'de',
    ),
  ],
] as const) {
  console.log(`\n${name}`);
  console.table([metrics(cases, 'baseline'), metrics(cases, 'context')]);
}

const framingDifferences = evaluationCases.filter(
  (c) => assessText(c.text, c.language).framing !== c.framing,
);
if (framingDifferences.length) {
  console.log(
    '\nFraming differences (some retain the correct leave decision):',
  );
  for (const example of framingDifferences) {
    const result = assessText(example.text, example.language);
    console.log(
      `${example.id}: expected ${example.framing}, got ${result.framing} (${result.decision})`,
    );
  }
}
