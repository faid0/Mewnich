import type { Framing, NewsCategory } from '../../shared/classification';

export type Language = 'en' | 'de';

export function isLanguage(value: unknown): value is Language {
  return value === 'en' || value === 'de';
}

// Without a saved choice, follow the browser's language.
export function defaultLanguage(): Language {
  return navigator.language.toLowerCase().startsWith('de') ? 'de' : 'en';
}

const plural = (count: number, one: string, many: string) =>
  `${count} ${count === 1 ? one : many}`;

const en = {
  // Static text, referenced by data-i18n attributes in index.html.
  enable: 'Enable Mewnich',
  language: 'Language',
  loading: 'Loading settings…',
  onThisPage: 'On this page',
  connecting: 'Connecting…',
  detectionDetails: 'Detection details',
  rescan: 'Rescan',
  flaggedList: 'Flagged passages',
  reviewTitle: 'Mixed or uncertain passages',
  reviewHint: 'These keep their original images.',
  preferences: 'Preferences',
  replaceImages: 'Replace article images',
  replaceImagesHint: 'Cats & Munich scenery',
  goodNews: 'Good news with Homer',
  catRunner: 'Cat Runner',
  widgetsHint: 'Appear while flagged text is on screen.',
  detectionMethod: 'Detection method',
  rules: 'Rules',
  model: 'Small model (experimental)',
  note: 'Private, local detection. It can miss context.',
  // Dynamic text.
  highlight: 'Highlight passages',
  clearHighlights: 'Clear highlights',
  resultLimit: (count: number) => `Showing the first ${count} matches.`,
  reviewLimit: (count: number) =>
    `Showing the first ${count} passages for review.`,
  modeModel: (mb: number) =>
    `~${mb} MB local model. Runs on this device; the first scan loads it.`,
  modeRules: 'English/German word and context patterns.',
  statusOn: 'On · a softer view of the news',
  statusPaused: 'Paused · original images restored',
  checking: 'Checking this page…',
  flagged: (count: number) =>
    plural(count, 'flagged passage', 'flagged passages'),
  scanLimited: ' · scan limited',
  reviewCount: (count: number) =>
    plural(count, 'mixed or uncertain passage', 'mixed or uncertain passages'),
  imagesReplaced: (count: number) =>
    `${plural(count, 'image', 'images')} replaced with a calmer photo`,
  imagesOff: 'Original images · replacement off',
  paused: 'Detection is paused.',
  starting: 'Starting detection…',
  switching: 'Switching detection method…',
  openPage: 'Open or refresh a web page to begin.',
  loadFailed: 'Could not load settings. Try reopening Mewnich.',
  unavailable: 'Page detection is unavailable.',
  saving: 'Saving…',
  saveFailed: 'Could not save. Please try again.',
  modeFailed: 'Could not change detection method. Please try again.',
};

export type Messages = typeof en;
export type StaticKey = {
  [Key in keyof Messages]: Messages[Key] extends string ? Key : never;
}[keyof Messages];

const de: Messages = {
  enable: 'Mewnich aktivieren',
  language: 'Sprache',
  loading: 'Einstellungen werden geladen…',
  onThisPage: 'Auf dieser Seite',
  connecting: 'Verbinden…',
  detectionDetails: 'Erkennungsdetails',
  rescan: 'Erneut prüfen',
  flaggedList: 'Markierte Passagen',
  reviewTitle: 'Gemischte oder unklare Passagen',
  reviewHint: 'Diese behalten ihre Originalbilder.',
  preferences: 'Einstellungen',
  replaceImages: 'Artikelbilder ersetzen',
  replaceImagesHint: 'Katzen & Münchner Aussichten',
  goodNews: 'Gute Nachrichten mit Homer',
  catRunner: 'Cat Runner',
  widgetsHint: 'Erscheinen, solange markierter Text zu sehen ist.',
  detectionMethod: 'Erkennungsmethode',
  rules: 'Regeln',
  model: 'Kleines Modell (experimentell)',
  note: 'Private, lokale Erkennung, kann Kontext missverstehen.',
  highlight: 'Passagen hervorheben',
  clearHighlights: 'Hervorhebung entfernen',
  resultLimit: (count) => `Die ersten ${count} Treffer werden angezeigt.`,
  reviewLimit: (count) =>
    `Die ersten ${count} Passagen zur Prüfung werden angezeigt.`,
  modeModel: (mb) =>
    `~${mb} MB lokales Modell. Läuft auf diesem Gerät; der erste Scan lädt es.`,
  modeRules: 'Englische und deutsche Wort- und Kontextmuster.',
  statusOn: 'An · ein sanfterer Blick auf die Nachrichten',
  statusPaused: 'Pausiert · Originalbilder wiederhergestellt',
  checking: 'Seite wird geprüft…',
  flagged: (count) => plural(count, 'markierte Passage', 'markierte Passagen'),
  scanLimited: ' · Scan begrenzt',
  reviewCount: (count) =>
    plural(
      count,
      'gemischte oder unklare Passage',
      'gemischte oder unklare Passagen',
    ),
  imagesReplaced: (count) =>
    `${plural(count, 'Bild', 'Bilder')} durch ein beruhigendes Foto ersetzt`,
  imagesOff: 'Originalbilder · Ersetzen aus',
  paused: 'Die Erkennung ist pausiert.',
  starting: 'Erkennung wird gestartet…',
  switching: 'Erkennungsmethode wird gewechselt…',
  openPage: 'Öffne oder lade eine Webseite neu, um zu beginnen.',
  loadFailed:
    'Einstellungen konnten nicht geladen werden. Öffne Mewnich bitte erneut.',
  unavailable: 'Die Seitenerkennung ist nicht verfügbar.',
  saving: 'Wird gespeichert…',
  saveFailed: 'Speichern fehlgeschlagen. Bitte versuche es erneut.',
  modeFailed:
    'Die Erkennungsmethode konnte nicht geändert werden. Bitte versuche es erneut.',
};

export const messages: Record<Language, Messages> = { en, de };

export const framingLabelsDe: Record<Framing, string> = {
  negative: 'Schädliche Entwicklung',
  positive: 'Positive Entwicklung',
  recovery: 'Genesung oder Verbesserung',
  neutral: 'Neutraler Kontext',
  mixed: 'Gemischter Kontext',
  uncertain: 'Unklarer Kontext',
};

export const categoryLabelsDe: Record<NewsCategory, string> = {
  violence: 'Gewalt und Konflikt',
  disaster: 'Katastrophen',
  accident: 'Schwere Unfälle',
  health: 'Schwere Krankheit',
  loss: 'Tod und Verletzung',
  hardship: 'Finanzielle Not',
};

// The detector reports in English. Known messages are translated here;
// anything unknown is shown as it arrives.
const detectorTextDe: Record<string, string> = {
  'A fresh harmful development takes priority over earlier hope or improvement.':
    'Eine neue schädliche Entwicklung hat Vorrang vor früherer Hoffnung oder Verbesserung.',
  'A rescue or improvement is reported alongside unresolved harm.':
    'Eine Rettung oder Verbesserung wird zusammen mit ungeklärtem Schaden gemeldet.',
  'Improvement and serious harm appear together without a clear single outcome.':
    'Verbesserung und schwerer Schaden stehen nebeneinander, ohne klares Ergebnis.',
  'No supported harmful development was identified.':
    'Es wurde keine unterstützte schädliche Entwicklung erkannt.',
  'Serious harm is reported in a separate statement from the uncertain details.':
    'Schwerer Schaden wird getrennt von den unklaren Details gemeldet.',
  'The ambiguous attack wording appears in a sporting context.':
    'Das mehrdeutige Wort „Angriff“ steht in einem Sportkontext.',
  'The reported outcome is recovery, healing, or rebuilding.':
    'Das gemeldete Ergebnis ist Genesung, Heilung oder Wiederaufbau.',
  'The reported outcome is rescue, reunion, prevention, or another improvement.':
    'Das gemeldete Ergebnis ist Rettung, Wiedersehen, Verhinderung oder eine andere Verbesserung.',
  'The small model did not choose a clear outcome.':
    'Das kleine Modell hat kein eindeutiges Ergebnis gewählt.',
  'The text explicitly reports that nobody was hurt.':
    'Der Text meldet ausdrücklich, dass niemand verletzt wurde.',
  'The text explicitly says that the event or its impact is unconfirmed.':
    'Der Text sagt ausdrücklich, dass das Ereignis oder seine Folgen unbestätigt sind.',
  'The text presents fiction, historical material, or preparation advice.':
    'Der Text enthält Fiktion, historisches Material oder Vorsorgetipps.',
  'The text reports serious harm without a clear recovery or benign context.':
    'Der Text meldet schweren Schaden ohne klare Genesung oder harmlosen Kontext.',
  'There are possible harm signals, but too little context to flag automatically.':
    'Es gibt mögliche Hinweise auf Schaden, aber zu wenig Kontext für eine automatische Markierung.',
  'This language is not supported by the English/German context rules.':
    'Diese Sprache wird von den englisch-deutschen Kontextregeln nicht unterstützt.',
  'The small model timed out. Try rescanning or use Rules.':
    'Das kleine Modell hat zu lange gebraucht. Prüfe erneut oder nutze Regeln.',
  'The small model returned an invalid response.':
    'Das kleine Modell hat eine ungültige Antwort geliefert.',
  'The small model is busy. Try rescanning in a moment.':
    'Das kleine Modell ist beschäftigt. Prüfe gleich noch einmal.',
  'The model scan was cancelled.': 'Der Modell-Scan wurde abgebrochen.',
  'The WebAssembly inference backend is unavailable.':
    'Das WebAssembly-Backend für das Modell ist nicht verfügbar.',
  'Model assets exceed the 200 MB limit.':
    'Die Modelldateien überschreiten die Grenze von 200 MB.',
  'The model head does not match the pinned encoder.':
    'Der Modellkopf passt nicht zum festgelegten Encoder.',
  'The classifier returned an incomplete batch.':
    'Der Klassifikator hat eine unvollständige Antwort geliefert.',
  'Text classification failed.': 'Die Textklassifizierung ist fehlgeschlagen.',
};

export function translateDetectorText(
  text: string,
  language: Language,
  framing?: Framing,
): string {
  if (language === 'en') return text;
  if (framing && text.startsWith('The small model classified this as '))
    return `Das kleine Modell hat dies als „${framingLabelsDe[framing]}“ eingestuft.`;
  return detectorTextDe[text] ?? text;
}
