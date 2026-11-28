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

export interface TopicSignal extends DetectionReason {
  index: number;
  weight: number;
}

interface Rule {
  category: NewsCategory;
  words: string;
  weight: number;
  englishOnly?: boolean;
}

// A topic is evidence to inspect, not a final verdict. Ambiguous terms need
// another signal in the same sentence. Weights are not probabilities.
const rules: Rule[] = [
  {
    category: 'violence',
    weight: 3,
    words:
      'murder(?:ed|s)?|massacre(?:s)?|shootings?|gunfire|airstrikes?|bombings?|terrorist attacks?|armed conflict|civil war|war crimes?|war zone|domestic abuse|sexually assaulted|assaulted|mord(?:e|en|es)?|ermordet|massaker|schießerei(?:en)?|schiesserei(?:en)?|terroranschl(?:ag|äge)|luftangriff(?:e)?|krieg(?:e|sgebiet|s)?|gewalttat(?:en)?|häusliche(?:r|n)? gewalt|vergewaltigung(?:en)?|vergewaltigt|rape(?:d|s)?',
  },
  { category: 'violence', words: 'war', weight: 3, englishOnly: true },
  {
    category: 'violence',
    words:
      'attacks?|assaults?|violence|angriff(?:e)?|gewalt|überfall|überfallen',
    weight: 2,
  },
  {
    category: 'disaster',
    weight: 3,
    words:
      'earthquakes?|tsunamis?|wildfires?|hurricanes?|tornado(?:es|s)?|flooding|floods|landslides?|explosions?|erdbeben|tsunami|waldbr(?:and|ände)|hurrikan|überschwemmung(?:en)?|hochwasser|erdrutsch|großbrand|wohnungsbrand',
  },
  { category: 'disaster', words: 'fire|brand|flood|drought|dürre', weight: 2 },
  {
    category: 'accident',
    weight: 3,
    words:
      '(?:car|bus|train|plane|helicopter) crash(?:es)?|train derailment|verkehrsunfall|flugzeugabsturz|zugunglück|busunfall|schwer(?:er|en|e) unfall',
  },
  {
    category: 'accident',
    words: 'crash(?:es)?|accidents?|collisions?|unfall|unfälle|zusammenstoß',
    weight: 2,
  },
  {
    category: 'loss',
    weight: 3,
    words:
      'killed|killing|kills?|died|dying|dead|deaths?|fatal|deadly|suicides?|seriously injured|bodies|todesopfer|getötet|gestorben|sterben|stirbt|töten|tötet|tote(?:n|r)?|tödlich(?:e|er|en|es)?|schwer verletzt(?:e|en)?|suizid',
  },
  // "die" is also a very common German article.
  { category: 'loss', words: 'dies?', weight: 3, englishOnly: true },
  {
    category: 'loss',
    words:
      'injured|injuries|wounded|trapped|evacuated|casualties|missing|verletzt(?:e|en)?|verwundet(?:e|en)?|eingeklemmt|evakuiert|vermisst',
    weight: 2,
  },
  {
    category: 'health',
    weight: 3,
    words:
      'cancer|epidemics?|pandemics?|(?:disease |new )outbreak|heart attacks?|critically ill|seriously ill|krebs(?:erkrankung|diagnose|therapie|art)?|epidemie|pandemie|krankheitsausbruch|herzinfarkt(?:e)?|lebensgefahr',
  },
  {
    category: 'hardship',
    weight: 3,
    words:
      'layoffs?|bankruptc(?:y|ies)|evictions?|famine|hunger|mass unemployment|(?:lost|lose|loses|losing) (?:their |her |his )?(?:jobs?|homes?)|massenentlassung(?:en)?|stellenabbau|insolvenz(?:en)?|zwangsräumung(?:en)?|hungersnot|verlieren (?:[\\p{L}]+ ){0,3}arbeitsplatz',
  },
];

const compiled = rules.map((rule) => ({
  ...rule,
  pattern: new RegExp(
    `(?<![\\p{L}\\p{N}])(?:${rule.words})(?![\\p{L}\\p{N}])`,
    'gu',
  ),
}));

export function findTopicSignals(
  text: string,
  language: string,
): TopicSignal[] {
  const signals: TopicSignal[] = [];
  for (const rule of compiled) {
    // German "war" means "was". An unknown language never activates this rule.
    if (rule.englishOnly && !language.startsWith('en')) continue;
    for (const match of text.matchAll(rule.pattern)) {
      if (
        signals.some(
          (other) =>
            match.index >= other.index &&
            match.index + match[0].length <= other.index + other.term.length,
        )
      )
        continue;
      signals.push({
        category: rule.category,
        term: match[0],
        weight: rule.weight,
        index: match.index,
      });
    }
  }
  return signals.sort((a, b) => a.index - b.index);
}
