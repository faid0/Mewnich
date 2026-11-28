import type { Assessment, Framing } from '../shared/classification.ts';
import {
  findTopicSignals,
  type TopicSignal,
  type DetectionReason,
} from './topic-rules.ts';

export interface TextAssessment extends Assessment {
  flagged: boolean;
  reasons: DetectionReason[];
}

// Explicit framing evidence. These are deliberately readable rules, not a
// sentiment score: a cheerful word does not cancel a report of fresh harm.
const recovery =
  /recover(?:y|ing|ed|s)?|healing(?: journey)?|cured?|cures|successfully (?:treats?|treated)|successful treatment|cancer survival|new (?:\p{L}+ ){0,2}treatment|genesung|genesen|geheilt|heilt|heilung|erfolgreiche behandlung|neue (?:\p{L}+ ){0,2}therapie|rebuilt|rebuilding|wiederaufgebaut\p{L}*/gu;
const improvement =
  /reunit\p{L}*|rescued|brought safely home|found alive|ceasefire ends|ends the fighting|breakthrough|prevents?|overturns a wrongful|frees an innocent|vereint|wiedervereinigung|gerettet|lebend gefunden|waffenruhe beendet|durchbruch|verhindert|justizirrtum|kommt (?:\p{L}+ ){0,8}frei/gu;
const fictionOrAdvice =
  /murder mystery|fictional|detective novel|\bkrimi\b|fiktiv\p{L}*|(?:playing|role|rolle) (?:\p{L}+ ){0,5}(?:murderer|mord)|(?:guide|ratgeber|explains how|tipps).{0,100}(?:prepare|vorbereit|emergency kit)|(?:museum|exhibit|ausstellung|history|geschichte).{0,100}(?:world war|weltkrieg)/u;
const uncertain =
  /unconfirmed|unverified|not (?:yet )?(?:confirmed|verified)|unclear|not independently verified|unklar|unbestätigt|nicht (?:unabhängig )?bestätigt|ob menschen.{0,50}verletzt/u;
const unresolved =
  /(?:remain|still|others|people).{0,35}missing|remain.{0,25}trapped|(?:noch |weiterhin )vermisst|andere menschen.{0,40}vermisst/u;
const acuteHarm =
  /killed|killing|kills?|dies?|died|dying|dead|fatal|bodies|raped|assaulted|domestic abuse|destroy(?:s|ed)?|wipes? out|eviction|layoffs?|(?:new|fresh) (?:attacks?|outbreak)|critically ill|todesopfer|getötet|gestorben|sterben|stirbt|töten|tötet|tote(?:n|r)?|vergewaltigt|häusliche gewalt|zerstört|vernichtet|zwangsräumung|lebensgefahr/u;
const newHarm =
  /(?:but|however|yet|despite|aber|jedoch|dennoch|trotzdem).{0,100}(?:killed|died|dead|attacks?|injured|failed|sterben|gestorben|getötet|verletzt|schlägt fehl)|(?:fresh|new|erneute|neue) (?:attacks?|bombings?|luftangriffe)|(?:treatment|therapy|behandlung|therapie).{0,60}(?:failed|fails|schlägt fehl|gescheitert)/u;
const pastContext =
  /\bafter\b|\bsince\b|\bfollowing\b|\bamid\b|\bfrom the\b|\bnach\b|\bseit\b|\btrotz\b/u;
const noHarm =
  /no (?:one|body) (?:was |is )?(?:hurt|injured|killed)|niemand (?:wurde |ist )?verletzt/u;
const sports =
  /football|soccer|basketball|fußball|fussball|sport|bayern|match|finale?/u;
const realEvent =
  /\b(?:real|actual|tatsächlich)\b|(?:actor|actress|author|director|schauspieler\p{L}*|regisseur\p{L}*).{0,80}(?:was|wurde|ist).{0,30}(?:murdered|killed|injured|ermordet|getötet|verletzt)/u;

const idioms = [
  /\bcrash course\b/gu,
  /\bshooting stars?\b/gu,
  /\bmurder mystery\b/gu,
  /\bdead (?:heat|simple|centre|center)\b/gu,
  /\bto die for\b/gu,
  /\bkilled it\b/gu,
  /\b(?:application|software|browser|computer) crash\b/gu,
  /\babsturz der anwendung\b/gu,
];

function normalize(text: string) {
  return text.normalize('NFKC').toLowerCase().replace(/[’‘]/gu, "'");
}

function isNegated(text: string, index: number) {
  // Stop negation at a new clause or an event relation: "no one was hurt in
  // the bombing" negates injury, not the bombing itself.
  const prefix = text
    .slice(Math.max(0, index - 90), index)
    .split(
      /[.!?;\n]|\b(?:but|however|aber|jedoch|sondern|after|during|in|bei|nach|wegen)\b/u,
    )
    .at(-1)!;
  if (/\bnot only\b/u.test(prefix)) return false;
  return /(?:^|\s)(?:no(?: one|body)?|not|never|without|kein(?:e|en|em|er|es)?|niemand|nicht|ohne)\s+(?:[\p{L}'-]+\s+){0,4}$/u.test(
    prefix,
  );
}

interface Outcome {
  framing: 'positive' | 'recovery';
  index: number;
  end: number;
}

function findOutcomes(text: string): Outcome[] {
  const outcomes: Outcome[] = [];
  for (const [pattern, framing] of [
    [recovery, 'recovery'],
    [improvement, 'positive'],
  ] as const) {
    const bounded = new RegExp(
      `(?<![\\p{L}])(?:${pattern.source})(?![\\p{L}])`,
      'gu',
    );
    for (const match of text.matchAll(bounded)) {
      const prefix = text.slice(Math.max(0, match.index - 65), match.index);
      const hopedFor =
        /(?:hope[sd]? (?:for|of|to)|hoping (?:for|to)|could|might|may|hoff(?:t|en) auf|könnten?|wünsch(?:t|en) sich)\s+(?:[\p{L}]+\s+){0,2}$/u.test(
          prefix,
        );
      if (!isNegated(text, match.index) && !hopedFor)
        outcomes.push({
          framing,
          index: match.index,
          end: match.index + match[0].length,
        });
    }
  }
  return outcomes.sort((a, b) => a.index - b.index);
}

function describesPastContext(text: string) {
  // A transition starts a new event: "rescued from the war zone, later killed"
  // must not inherit the background relation before the comma.
  const tail = text
    .split(/[,.;!?\n]|\b(?:then|later|afterwards|danach|später)\b/u)
    .at(-1)!;
  return pastContext.test(tail);
}

function isLaterHarm(text: string) {
  const followsOutcome =
    !/[.!?\n]/u.test(text) ||
    /\b(?:then|later|afterwards|danach|später)\b/u.test(text);
  return followsOutcome && !describesPastContext(text);
}

function reasonsFor(signals: TopicSignal[]): DetectionReason[] {
  return signals
    .filter(
      (signal, index) =>
        signals.findIndex(
          (other) =>
            other.category === signal.category && other.term === signal.term,
        ) === index,
    )
    .map(({ category, term }) => ({ category, term }));
}

export function assessText(text: string, language = ''): TextAssessment {
  const original = normalize(text);
  let readable = original;
  for (const idiom of idioms)
    readable = readable.replace(idiom, (match) => ' '.repeat(match.length));
  const signals = findTopicSignals(readable, language.toLowerCase());
  const active = signals.filter((signal) => !isNegated(readable, signal.index));
  const reasons = reasonsFor(active);

  function result(framing: Framing, explanation: string): TextAssessment {
    const decision =
      framing === 'negative'
        ? 'flag'
        : framing === 'mixed' || framing === 'uncertain'
          ? 'review'
          : 'leave';
    return {
      framing,
      decision,
      explanation,
      flagged: decision === 'flag',
      reasons,
    };
  }

  if (signals.length && language && !/^(?:en|de)(?:-|$)/iu.test(language)) {
    return result(
      'uncertain',
      'This language is not supported by the English/German context rules.',
    );
  }

  const outcomes = findOutcomes(original);
  const hasTopic = signals.length > 0;
  if (hasTopic && outcomes.length && unresolved.test(original)) {
    return result(
      'mixed',
      'A rescue or improvement is reported alongside unresolved harm.',
    );
  }

  // A benign framing must not hide a separate, explicit harmful development.
  const hasNewHarm =
    (newHarm.test(original) &&
      active.some(
        (signal) => acuteHarm.test(signal.term) || signal.category === 'loss',
      )) ||
    outcomes.some((outcome) =>
      active.some(
        (signal) =>
          signal.index > outcome.end &&
          acuteHarm.test(signal.term) &&
          isLaterHarm(original.slice(outcome.end, signal.index)),
      ),
    );

  const harmfulSentences: {
    text: string;
    signals: TopicSignal[];
    start: number;
  }[] = [];
  for (const match of readable.matchAll(/[^.!?\n;]+/gu)) {
    const sentence = match[0];
    const offset = match.index;
    const local = active.filter(
      (signal) =>
        signal.index >= offset && signal.index < offset + sentence.length,
    );
    // Count the strongest evidence per topic. Repetition, inflections, and
    // overlapping phrases cannot turn an ambiguous topic into a certain one.
    const weights = new Map<string, number>();
    for (const signal of local)
      weights.set(
        signal.category,
        Math.max(weights.get(signal.category) ?? 0, signal.weight),
      );
    if ([...weights.values()].reduce((sum, weight) => sum + weight, 0) >= 3) {
      harmfulSentences.push({ text: sentence, signals: local, start: offset });
    }
  }

  if (hasTopic && uncertain.test(original)) {
    const confirmedHarm = harmfulSentences.some(
      (sentence) =>
        !uncertain.test(sentence.text) &&
        sentence.signals.some((signal) => acuteHarm.test(signal.term)),
    );
    if (!confirmedHarm)
      return result(
        'uncertain',
        'The text explicitly says that the event or its impact is unconfirmed.',
      );
    return result(
      'negative',
      'Serious harm is reported in a separate statement from the uncertain details.',
    );
  }

  const fiction = fictionOrAdvice.test(original);
  if (fiction && !hasNewHarm && !realEvent.test(original)) {
    return result(
      'neutral',
      'The text presents fiction, historical material, or preparation advice.',
    );
  }
  if (
    sports.test(original) &&
    active.length &&
    active.every((signal) => /^(?:attacks?|angriffe?)$/u.test(signal.term))
  ) {
    return result(
      'neutral',
      'The ambiguous attack wording appears in a sporting context.',
    );
  }

  if (hasNewHarm && harmfulSentences.length) {
    return result(
      'negative',
      'A fresh harmful development takes priority over earlier hope or improvement.',
    );
  }

  if (outcomes.length) {
    // Recovery can explain the old harm in its own sentence or in its headline.
    // A separate sentence reporting acute harm remains mixed, not silently safe.
    const unrelatedHarm = harmfulSentences.some((sentence) => {
      const localOutcomes = outcomes.filter(
        (outcome) =>
          outcome.index >= sentence.start &&
          outcome.index < sentence.start + sentence.text.length,
      );
      if (!localOutcomes.length)
        return sentence.signals.some((signal) => acuteHarm.test(signal.term));
      return sentence.signals.some((signal) => {
        if (!acuteHarm.test(signal.term)) return false;
        const firstOutcome = localOutcomes[0]!;
        const relation = original.slice(
          Math.min(firstOutcome.end, signal.index),
          Math.max(firstOutcome.index, signal.index),
        );
        // "Recovery after an accident" and "since her cancer diagnosis" are
        // background. A death next to unrelated positive words is not.
        return !describesPastContext(relation);
      });
    });
    if (unrelatedHarm)
      return result(
        'mixed',
        'Improvement and serious harm appear together without a clear single outcome.',
      );
    const outcome =
      outcomes.find((item) => item.framing === 'recovery') ?? outcomes[0]!;
    return result(
      outcome.framing,
      outcome.framing === 'recovery'
        ? 'The reported outcome is recovery, healing, or rebuilding.'
        : 'The reported outcome is rescue, reunion, prevention, or another improvement.',
    );
  }

  if (
    noHarm.test(original) &&
    !active.some((signal) => acuteHarm.test(signal.term))
  ) {
    // This does not excuse a destructive event such as a bombing.
    if (
      active.every((signal) =>
        ['fire', 'brand', 'injured', 'verletzt'].includes(signal.term),
      ) ||
      (/\b(?:minor|small|klein\p{L}*|leicht\p{L}*)\b/u.test(original) &&
        active.every(
          (signal) => signal.category === 'accident' && signal.weight < 3,
        ))
    ) {
      return result(
        'positive',
        'The text explicitly reports that nobody was hurt.',
      );
    }
  }
  if (harmfulSentences.length)
    return result(
      'negative',
      'The text reports serious harm without a clear recovery or benign context.',
    );
  if (active.length)
    return result(
      'uncertain',
      'There are possible harm signals, but too little context to flag automatically.',
    );
  return result('neutral', 'No supported harmful development was identified.');
}
