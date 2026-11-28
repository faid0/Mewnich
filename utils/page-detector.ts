import { assessText } from './news-classifier.ts';
import type { TextAssessment, TextInput } from '../shared/classification.ts';
import {
  resultLimit,
  reviewLimit,
  type DetectedPassage,
  type DetectionSnapshot,
} from '../shared/detection-messages.ts';
import { LruCache } from '../shared/lru-cache.ts';
import {
  alwaysExcludedSelector,
  extractPageText,
  type TextUnit,
} from './text-extraction.ts';
import { modelBatchSize, type DetectorMode } from '../shared/model-messages.ts';

const marker = 'data-mewnich-distressing';
const batchSize = 40;
const maxCachedAssessments = 2000;
type Classifier = typeof assessText;
export type BatchClassifier = (
  inputs: TextInput[],
  signal: AbortSignal,
) => Promise<TextAssessment[]>;

interface DetectorOptions {
  mode?: DetectorMode;
  classify?: Classifier;
  classifyBatch?: BatchClassifier;
  // Full DOM results stay in this tab. Popup snippets are deliberately bounded.
  onResults?: (matches: ScanResult['matches']) => void;
}

interface ScanResult {
  scannedPassages: number;
  totalPassages: number;
  limited: boolean;
  matches: { elements: Element[]; passage: DetectedPassage }[];
  reviews: DetectedPassage[];
}

function emptyScan(): ScanResult {
  return {
    scannedPassages: 0,
    totalPassages: 0,
    limited: false,
    matches: [],
    reviews: [],
  };
}

function snippetAnchor(text: string, term?: string): number {
  if (!term) return 0;
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
  const match = new RegExp(
    `(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`,
    'iu',
  ).exec(text);
  if (match) return match.index;
  const fallback = text.toLowerCase().indexOf(term.toLowerCase());
  return fallback >= 0 ? fallback : 0;
}

function addAssessment(
  scan: ScanResult,
  unit: TextUnit,
  assessment: TextAssessment,
) {
  scan.scannedPassages++;
  if (assessment.decision === 'leave') return;
  const index = snippetAnchor(unit.text, assessment.reasons[0]?.term);
  const start = Math.max(0, index - 70);
  const passage: DetectedPassage = {
    text: `${start ? '…' : ''}${unit.text.slice(start, start + 320)}${unit.text.length > start + 320 ? '…' : ''}`,
    reasons: assessment.reasons,
    framing: assessment.framing,
    explanation: assessment.explanation,
  };
  if (assessment.decision === 'flag')
    scan.matches.push({ elements: unit.elements, passage });
  else scan.reviews.push(passage);
}

// Synchronous entrypoint for fixtures and evaluation. The live controller below
// uses the same extraction/classification in small batches between browser tasks.
export function scanPageText(
  document: Document,
  classify: Classifier = assessText,
): ScanResult {
  const extracted = extractPageText(document);
  const scan = {
    ...emptyScan(),
    totalPassages: extracted.units.length,
    limited: extracted.limited,
  };
  for (const unit of extracted.units)
    addAssessment(scan, unit, classify(unit.text, unit.language));
  return scan;
}

export function createPageDetector(
  document: Document,
  options: DetectorOptions = {},
) {
  const classify = options.classify ?? assessText;
  const mode = options.mode ?? 'rules';
  if (mode === 'model' && !options.classifyBatch)
    throw new Error('Model mode needs a batch classifier.');
  const window = document.defaultView!;
  let isEnabled = false;
  let highlights = false;
  let disposed = false;
  let dirty = true;
  let scanning = false;
  let version = 0;
  let mutationTimer: number | undefined;
  let batchTimer: number | undefined;
  let scan = emptyScan();
  let scanError: string | undefined;
  let abortCurrent: AbortController | undefined;
  const marked = new Set<Element>();
  // Only text and language affect classification. This bounded cache is local
  // to the tab, is never persisted, and is cleared when paused or disposed.
  const cache = new LruCache<string, TextAssessment>(maxCachedAssessments);

  function textKey(unit: TextInput) {
    return `${unit.language.toLowerCase()}\0${unit.text}`;
  }

  function scheduleRescan() {
    if (mutationTimer !== undefined) return;
    mutationTimer = window.setTimeout(() => {
      mutationTimer = undefined;
      if (!scanning && dirty) rescan();
    }, 500);
  }

  function clearHighlights() {
    for (const element of marked) element.removeAttribute(marker);
    marked.clear();
    // A site may clone a highlighted element, including our attribute.
    for (const element of document.querySelectorAll(`[${marker}]`))
      element.removeAttribute(marker);
  }

  function applyHighlights() {
    clearHighlights();
    if (!isEnabled || !highlights) return;
    for (const { elements } of scan.matches) {
      for (const element of elements) {
        if (!element.isConnected) continue;
        element.setAttribute(marker, 'true');
        marked.add(element);
      }
    }
  }

  function cancelScan() {
    version++;
    abortCurrent?.abort();
    abortCurrent = undefined;
    window.clearTimeout(batchTimer);
    batchTimer = undefined;
    scanning = false;
  }

  function rescan() {
    window.clearTimeout(mutationTimer);
    mutationTimer = undefined;
    cancelScan();
    if (!isEnabled || disposed) return;
    clearHighlights();
    const extracted = extractPageText(document);
    scan = {
      ...emptyScan(),
      totalPassages: extracted.units.length,
      limited: extracted.limited,
    };
    scanError = undefined;
    dirty = false;
    scanning = true;
    const currentVersion = version;
    const controller = new AbortController();
    abortCurrent = controller;
    let cursor = 0;

    function nextBatch() {
      if (disposed || !isEnabled || currentVersion !== version) return;
      const batch = extracted.units.slice(
        cursor,
        cursor + (mode === 'model' ? modelBatchSize : batchSize),
      );
      const missing = batch.filter((unit) => !cache.has(textKey(unit)));

      function fail(error: unknown) {
        if (disposed || currentVersion !== version) return;
        scanError =
          error instanceof Error
            ? error.message
            : 'Text classification failed.';
        scanning = false;
        abortCurrent = undefined;
        highlights = false;
        clearHighlights();
        options.onResults?.([]);
      }

      function commit(assessments: TextAssessment[]) {
        if (disposed || !isEnabled || currentVersion !== version) return;
        if (assessments.length !== missing.length)
          throw new Error('The classifier returned an incomplete batch.');
        missing.forEach((unit, index) =>
          cache.set(textKey(unit), assessments[index]!),
        );
        for (const unit of batch) {
          addAssessment(scan, unit, cache.get(textKey(unit))!);
        }
        cursor += batch.length;
        if (cursor < extracted.units.length)
          batchTimer = window.setTimeout(nextBatch, 0);
        else {
          batchTimer = undefined;
          scanning = false;
          abortCurrent = undefined;
          applyHighlights();
          options.onResults?.(scan.matches);
          if (dirty) scheduleRescan();
        }
      }

      try {
        if (mode === 'model' && missing.length) {
          void options.classifyBatch!(
            missing.map(({ text, language }) => ({ text, language })),
            controller.signal,
          )
            .then(commit)
            .catch(fail);
        } else
          commit(missing.map((unit) => classify(unit.text, unit.language)));
      } catch (error) {
        fail(error);
      }
    }
    nextBatch();
  }

  function isRelevantMutation(record: MutationRecord): boolean {
    if (
      record.type === 'childList' &&
      [...record.addedNodes, ...record.removedNodes].every(
        (node) =>
          node.nodeType === 1 &&
          (node as Element).matches('[data-mewnich-widget],img,picture,source'),
      )
    )
      return false;
    const element =
      record.target.nodeType === 1
        ? (record.target as Element)
        : record.target.parentElement;
    if (!element) return false;
    return !element.closest(alwaysExcludedSelector);
  }

  const observer = new window.MutationObserver((records) => {
    const relevant = records.filter(isRelevantMutation);
    if (!relevant.length) return;
    dirty = true;
    // Ignore hover/scroll/animation class and style jitter while scanning so
    // busy pages cannot starve model scans or blink highlights on every hover.
    const styleOnly = relevant.every(
      (record) =>
        record.type === 'attributes' &&
        (record.attributeName === 'class' || record.attributeName === 'style'),
    );
    if (!styleOnly) {
      cancelScan();
      clearHighlights();
      options.onResults?.([]);
    }
    // Throttle from the first mutation so busy pages still get regular scans.
    scheduleRescan();
  });

  return {
    get mode(): DetectorMode {
      return mode;
    },
    get highlights(): boolean {
      return highlights;
    },
    setEnabled(value: boolean) {
      if (disposed || isEnabled === value) return;
      isEnabled = value;
      observer.disconnect();
      window.clearTimeout(mutationTimer);
      mutationTimer = undefined;
      cancelScan();
      if (value) {
        rescan();
        if (document.body)
          observer.observe(document.body, {
            subtree: true,
            childList: true,
            characterData: true,
            attributes: true,
            attributeFilter: [
              'class',
              'style',
              'hidden',
              'aria-hidden',
              'lang',
              'contenteditable',
              'inert',
            ],
          });
        // Language can be changed on <html>, outside the body subtree.
        observer.observe(document.documentElement, {
          attributes: true,
          attributeFilter: ['lang', 'class', 'style', 'hidden'],
        });
      } else {
        scan = emptyScan();
        dirty = false;
        scanError = undefined;
        highlights = false;
        clearHighlights();
        cache.clear();
        options.onResults?.([]);
      }
    },
    setHighlights(value: boolean) {
      highlights = value && isEnabled && !disposed && !scanError;
      applyHighlights();
    },
    rescan,
    getSnapshot(): DetectionSnapshot {
      if (dirty && !scanning) rescan();
      return {
        enabled: isEnabled,
        mode,
        error: scanError,
        scanning,
        scannedPassages: scan.scannedPassages,
        totalPassages: scan.totalPassages,
        flaggedPassages: scan.matches.length,
        reviewPassages: scan.reviews.length,
        highlights,
        limited: scan.limited,
        results: scan.matches
          .slice(0, resultLimit)
          .map((match) => match.passage),
        reviews: scan.reviews.slice(0, reviewLimit),
      };
    },
    dispose() {
      disposed = true;
      isEnabled = false;
      observer.disconnect();
      window.clearTimeout(mutationTimer);
      cancelScan();
      clearHighlights();
      cache.clear();
      scan = emptyScan();
      options.onResults?.([]);
    },
  };
}
