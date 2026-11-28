import { assessText, type TextAssessment } from './news-classifier.ts';
import type { DetectionReason } from './topic-rules.ts';
import type { Framing } from '../shared/classification.ts';
import { extractPageText, type TextUnit } from './text-extraction.ts';

const marker = 'data-mewnich-distressing';
const batchSize = 40;
const maxCachedAssessments = 2000;
type Classifier = typeof assessText;

export interface DetectedPassage {
  text: string;
  reasons: DetectionReason[];
  framing: Framing;
  explanation: string;
}

export interface DetectionSnapshot {
  enabled: boolean;
  scanning: boolean;
  scannedPassages: number;
  totalPassages: number;
  flaggedPassages: number;
  reviewPassages: number;
  highlights: boolean;
  limited: boolean;
  results: DetectedPassage[];
  reviews: DetectedPassage[];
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

function addAssessment(
  scan: ScanResult,
  unit: TextUnit,
  assessment: TextAssessment,
) {
  scan.scannedPassages++;
  if (assessment.decision === 'leave') return;
  const index = unit.text
    .toLowerCase()
    .indexOf(assessment.reasons[0]?.term ?? '');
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
  classify: Classifier = assessText,
) {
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
  const marked = new Set<Element>();
  // Only text and language affect classification. This bounded cache is local
  // to the tab, is never persisted, and is cleared when paused or disposed.
  const cache = new Map<string, TextAssessment>();

  function cachedAssessment(unit: TextUnit) {
    const key = `${unit.language.toLowerCase()}\0${unit.text}`;
    let assessment = cache.get(key);
    if (assessment) cache.delete(key);
    else assessment = classify(unit.text, unit.language);
    cache.set(key, assessment);
    if (cache.size > maxCachedAssessments)
      cache.delete(cache.keys().next().value!);
    return assessment;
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
    dirty = false;
    scanning = true;
    const currentVersion = version;
    let cursor = 0;

    function nextBatch() {
      if (disposed || !isEnabled || currentVersion !== version) return;
      const end = Math.min(cursor + batchSize, extracted.units.length);
      while (cursor < end) {
        const unit = extracted.units[cursor++]!;
        addAssessment(scan, unit, cachedAssessment(unit));
      }
      if (cursor < extracted.units.length)
        batchTimer = window.setTimeout(nextBatch, 0);
      else {
        batchTimer = undefined;
        scanning = false;
        applyHighlights();
      }
    }
    nextBatch();
  }

  const observer = new window.MutationObserver(() => {
    dirty = true;
    cancelScan();
    clearHighlights();
    // Throttle from the first mutation so busy pages still get regular scans.
    if (mutationTimer === undefined)
      mutationTimer = window.setTimeout(rescan, 500);
  });

  return {
    setEnabled(value: boolean) {
      if (disposed) return;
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
        highlights = false;
        clearHighlights();
        cache.clear();
      }
    },
    setHighlights(value: boolean) {
      highlights = value && isEnabled && !disposed;
      applyHighlights();
    },
    rescan,
    getSnapshot(): DetectionSnapshot {
      if (dirty) rescan();
      return {
        enabled: isEnabled,
        scanning,
        scannedPassages: scan.scannedPassages,
        totalPassages: scan.totalPassages,
        flaggedPassages: scan.matches.length,
        reviewPassages: scan.reviews.length,
        highlights,
        limited: scan.limited,
        results: scan.matches.slice(0, 20).map((match) => match.passage),
        reviews: scan.reviews.slice(0, 10),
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
    },
  };
}
