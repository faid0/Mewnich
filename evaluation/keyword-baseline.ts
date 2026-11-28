// Previous keyword detector, retained only for the evaluation comparison.
export const categoryLabels = {
  violence: 'Violence and conflict',
  disaster: 'Disasters',
  accident: 'Serious accidents',
  health: 'Serious illness',
  loss: 'Death and injury',
  hardship: 'Financial hardship',
} as const;

export type NewsCategory = keyof typeof categoryLabels;

export interface DetectionReason {
  category: NewsCategory;
  term: string;
}

export interface TextAssessment {
  flagged: boolean;
  reasons: DetectionReason[];
}

interface Rule {
  category: NewsCategory;
  words: string;
  weight: number;
  englishOnly?: boolean;
}

// Strong signals can flag a passage on their own. Ambiguous words require
// another signal in the same sentence. These weights are not probabilities.
const rules: Rule[] = [
  {
    category: 'violence',
    words:
      'murder(?:ed|s)?|massacre(?:s)?|shootings?|gunfire|airstrikes?|bombings?|terrorist attacks?|armed conflict|civil war|war crimes?|war zone|mord(?:e|en)?|ermordet|massaker|schießerei(?:en)?|schiesserei(?:en)?|terroranschlag|terroranschläge|luftangriff(?:e)?|krieg(?:e|sgebiet)?|gewalttat(?:en)?|vergewaltigung(?:en)?|rape(?:d|s)?',
    weight: 3,
  },
  { category: 'violence', words: 'war', weight: 3, englishOnly: true },
  {
    category: 'violence',
    words: 'attacks?|assaults?|violence|angriff(?:e)?|gewalt|überfall',
    weight: 2,
  },
  {
    category: 'disaster',
    words:
      'earthquakes?|tsunamis?|wildfires?|hurricanes?|tornado(?:es|s)?|flooding|floods|landslides?|erdbeben|tsunami|waldbr(?:and|ände)|hurrikan|überschwemmung(?:en)?|hochwasser|erdrutsch|großbrand|wohnungsbrand',
    weight: 3,
  },
  { category: 'disaster', words: 'fire|brand|flood', weight: 2 },
  {
    category: 'accident',
    words:
      '(?:car|bus|train|plane|helicopter) crash(?:es)?|train derailment|verkehrsunfall|flugzeugabsturz|zugunglück|busunfall|schwer(?:er|en|e) unfall',
    weight: 3,
  },
  {
    category: 'accident',
    words: 'crash(?:es)?|accidents?|collisions?|unfall|unfälle|zusammenstoß',
    weight: 2,
  },
  {
    category: 'loss',
    words:
      'killed|died|dead|deaths?|fatal|deadly|suicides?|seriously injured|todesopfer|getötet|gestorben|tote(?:n|r)?|tödlich(?:e|er|en|es)?|schwer verletzt(?:e|en)?|suizid',
    weight: 3,
  },
  {
    category: 'loss',
    words:
      'injured|wounded|trapped|evacuated|casualties|verletzt(?:e|en)?|verwundet(?:e|en)?|eingeklemmt|evakuiert',
    weight: 2,
  },
  {
    category: 'health',
    words:
      'cancer|epidemics?|pandemics?|disease outbreak|heart attacks?|krebs|epidemie|pandemie|krankheitsausbruch|herzinfarkt',
    weight: 3,
  },
  {
    category: 'hardship',
    words:
      'layoffs?|bankruptc(?:y|ies)|evictions?|famine|mass unemployment|massenentlassung(?:en)?|stellenabbau|insolvenz(?:en)?|zwangsräumung(?:en)?|hungersnot',
    weight: 3,
  },
];

const compiledRules = rules.map((rule) => ({
  ...rule,
  pattern: new RegExp(
    `(?<![\\p{L}\\p{N}])(?:${rule.words})(?![\\p{L}\\p{N}])`,
    'gu',
  ),
}));

const idioms = [
  /\bcrash course\b/gu,
  /\bshooting stars?\b/gu,
  /\bmurder mystery\b/gu,
  /\bdead (?:heat|simple|centre|center)\b/gu,
  /\bto die for\b/gu,
  /\bkilled it\b/gu,
];

const recovery =
  /breakthrough|successful treatment|new (?:\w+ ){0,2}treatment|cancer survival|durchbruch|erfolgreiche behandlung|neue (?:\p{L}+ ){0,2}therapie|krebs geheilt/u;
const harm =
  /killed|died|dead|fatal|victims?|gestorben|getötet|todesopfer|tödlich|schwer verletzt/u;

export function assessBaseline(text: string, language = ''): TextAssessment {
  let normalized = text.normalize('NFKC').toLowerCase();
  for (const idiom of idioms) normalized = normalized.replace(idiom, ' ');

  const reasons: DetectionReason[] = [];
  // Keep unrelated sentences from accumulating weak signals together.
  for (const sentence of normalized.split(/[.!?\n]+/u)) {
    let score = 0;
    const sentenceReasons: DetectionReason[] = [];

    for (const rule of compiledRules) {
      // "war" is also the German word for "was".
      if (rule.englishOnly && !language.toLowerCase().startsWith('en'))
        continue;
      if (
        rule.category === 'health' &&
        recovery.test(sentence) &&
        !harm.test(sentence)
      ) {
        continue;
      }

      for (const match of sentence.matchAll(rule.pattern)) {
        const prefix = sentence.slice(
          Math.max(0, match.index - 60),
          match.index,
        );
        if (
          /(?:^|\s)(?:no|not|without|kein(?:e|en|em|er|es)?|nicht|ohne)\s+(?:[\p{L}-]+\s+){0,3}$/u.test(
            prefix,
          )
        ) {
          continue;
        }

        // A phrase may overlap a more specific rule (e.g. "car crash" / "crash").
        if (sentenceReasons.some((reason) => reason.term.includes(match[0])))
          break;
        sentenceReasons.push({ category: rule.category, term: match[0] });
        score += rule.weight;
        break;
      }
    }

    if (score >= 3) reasons.push(...sentenceReasons);
  }

  return {
    flagged: reasons.length > 0,
    reasons: reasons.filter(
      (reason, index) =>
        reasons.findIndex(
          (other) =>
            other.category === reason.category && other.term === reason.term,
        ) === index,
    ),
  };
}
