import { maxTextLength, type TextInput } from '../shared/classification.ts';
import {
  headingSelector,
  isReadableElement,
  isStoryHeading,
  pageContentRoot,
} from './page-layout.ts';

const blockSelector =
  'p,h1,h2,h3,h4,h5,h6,li,blockquote,figcaption,th,td,dt,dd,summary,[role="heading"],[itemprop="headline"],div,section,article,main,body';
export const alwaysExcludedSelector =
  'script,style,noscript,template,svg,canvas,iframe,textarea,input,select,button,form,nav,pre,code,[role="navigation"],[role="search"],[data-mewnich-widget],[data-mewnich-image-control]';
const excludedSelector = `${alwaysExcludedSelector},[hidden],[inert],[aria-hidden="true"],[contenteditable]:not([contenteditable="false"])`;
const maxNodes = 20000;
const maxPassages = 1500;
const maxCharacters = maxPassages * maxTextLength;
const segmenters = new Map<string, Intl.Segmenter>();

function sentenceSegmenter(language: string): Intl.Segmenter {
  const locale = language.toLowerCase().startsWith('de') ? 'de' : 'en';
  let segmenter = segmenters.get(locale);
  if (!segmenter) {
    segmenter = new Intl.Segmenter(locale, { granularity: 'sentence' });
    segmenters.set(locale, segmenter);
  }
  return segmenter;
}

interface TextBlock {
  element: Element;
  text: string;
  language: string;
  heading: boolean;
}

export interface TextUnit extends TextInput {
  elements: Element[];
}

export interface ExtractedPage {
  units: TextUnit[];
  limited: boolean;
}

function* splitLongSegment(segment: string) {
  for (let start = 0; start < segment.length;) {
    let end = Math.min(start + maxTextLength, segment.length);
    if (end < segment.length) {
      const space = segment.lastIndexOf(' ', end);
      if (space > start + maxTextLength / 2) end = space;
    }
    const chunk = segment.slice(start, end).trim();
    if (chunk.length >= 3) yield chunk;
    start = end;
  }
}

function* splitText(text: string, language: string) {
  const trimmed = text.trim();
  if (trimmed.length < 3) return;
  if (trimmed.length <= maxTextLength) {
    yield trimmed;
    return;
  }
  const segmenter = sentenceSegmenter(language);
  let current = '';
  for (const line of text.split('\n')) {
    for (const { segment } of segmenter.segment(line)) {
      const piece = segment.trim();
      if (!piece) continue;
      if (piece.length > maxTextLength) {
        if (current.length >= 3) yield current;
        current = '';
        yield* splitLongSegment(piece);
        continue;
      }
      const next = current ? `${current} ${piece}` : piece;
      if (next.length > maxTextLength) {
        if (current.length >= 3) yield current;
        current = piece;
      } else {
        current = next;
      }
    }
  }
  if (current.length >= 3) yield current;
}

export function extractPageText(document: Document): ExtractedPage {
  const page: ExtractedPage = { units: [], limited: false };
  let extractedChunks = 0;
  const window = document.defaultView;
  const root = pageContentRoot(document);
  if (!root || !window) return page;

  const partsByElement = new Map<Element, string[]>();
  function readable(element: Element) {
    return !element.matches(excludedSelector) && isReadableElement(element);
  }
  // A scoped results root must still respect hidden/editable ancestors.
  for (
    let ancestor = root.parentElement;
    ancestor;
    ancestor = ancestor.parentElement
  )
    if (!readable(ancestor)) return page;

  // Explicit traversal also counts rejected nodes toward the work limit.
  let node: Node | null = root;
  let visited = 0;
  let collected = 0;
  while (node) {
    if (++visited > maxNodes) {
      page.limited = true;
      break;
    }
    const accepted = node.nodeType !== 1 || readable(node as Element);
    const lineBreak = node.nodeType === 1 && (node as Element).tagName === 'BR';
    if (accepted && (node.nodeType === 3 || lineBreak)) {
      const parent = node.parentElement!;
      const element = parent.closest(blockSelector) ?? parent;
      const parts = partsByElement.get(element) ?? [];
      const text = lineBreak ? '\n' : (node.nodeValue ?? '');
      parts.push(text.slice(0, maxCharacters - collected));
      partsByElement.set(element, parts);
      collected += text.length;
      if (collected > maxCharacters) {
        page.limited = true;
        break;
      }
    }
    if (accepted && node.firstChild) node = node.firstChild;
    else {
      while (node !== root && !node.nextSibling) node = node.parentNode!;
      node = node === root ? null : node.nextSibling;
    }
  }

  const blocks: TextBlock[] = [];
  for (const [element, parts] of partsByElement) {
    const text = parts.join('').replace(/\s+/gu, ' ').trim();
    if (text.length < 3) continue;
    blocks.push({
      element,
      text,
      language: element.closest('[lang]')?.getAttribute('lang') ?? '',
      heading: element.matches(headingSelector) && isStoryHeading(element),
    });
  }

  const used = new Set<TextBlock>();
  const duplicateUnits = new Map<string, TextUnit>();
  function addUnit(text: string, selected: TextBlock[]) {
    const language = selected[0]!.language;
    for (const chunk of splitText(text, language)) {
      const key = `${language.toLowerCase()}\0${chunk.replace(/\s+/gu, ' ').toLowerCase()}`;
      const elements = selected.map((block) => block.element);
      const duplicate = duplicateUnits.get(key);
      if (duplicate) {
        for (const element of elements) {
          if (!duplicate.elements.includes(element))
            duplicate.elements.push(element);
        }
        continue;
      }
      if (extractedChunks >= maxPassages) {
        page.limited = true;
        return;
      }
      extractedChunks++;
      const unit: TextUnit = {
        text: chunk,
        language,
        elements,
      };
      duplicateUnits.set(key, unit);
      page.units.push(unit);
    }
  }

  const headings = blocks.filter((block) => block.heading);
  const candidateContainers = new Set<Element>();
  for (const heading of headings) {
    let container = heading.element.parentElement;
    for (
      let depth = 0;
      container &&
      container !== root &&
      depth < 8 &&
      !container.matches('body,html,main,nav');
      depth++, container = container.parentElement
    ) {
      candidateContainers.add(container);
      if (container.matches('article,[role="article"],li')) break;
    }
  }
  const blocksByContainer = new Map<Element, TextBlock[]>();
  for (const block of blocks) {
    for (
      let ancestor: Element | null = block.element;
      ancestor && ancestor !== root;
      ancestor = ancestor.parentElement
    ) {
      if (!candidateContainers.has(ancestor)) continue;
      const list = blocksByContainer.get(ancestor);
      if (list) list.push(block);
      else blocksByContainer.set(ancestor, [block]);
    }
  }

  // Group only within a small container with one heading. Never borrow context
  // from another card or combine an entire main/body into a single verdict.
  for (const heading of headings) {
    if (used.has(heading)) continue;
    let container = heading.element.parentElement;
    let selected: TextBlock[] = [heading];
    for (
      let depth = 0;
      container && container !== root && depth < 8;
      depth++, container = container.parentElement
    ) {
      if (container.matches('body,html,main,nav')) break;
      const local = blocksByContainer.get(container) ?? [];
      if (local.filter((block) => block.heading).length > 1) break;
      const summaries = local.filter(
        (block) =>
          !used.has(block) &&
          !block.heading &&
          block.language === heading.language &&
          !block.element.contains(heading.element) &&
          Boolean(heading.element.compareDocumentPosition(block.element) & 4),
      );
      const combined = [heading];
      let combinedLength = heading.text.length;
      for (const summary of summaries.slice(0, 2)) {
        if (combinedLength + 1 + summary.text.length > maxTextLength) break;
        combined.push(summary);
        combinedLength += 1 + summary.text.length;
      }
      if (combined.length > 1) {
        selected = combined;
        break;
      }
      if (container.matches('article,[role="article"],li')) break;
    }
    for (const block of selected) used.add(block);
    addUnit(selected.map((block) => block.text).join('\n'), selected);
    if (page.limited && extractedChunks >= maxPassages) break;
  }

  for (const block of blocks) {
    if (!used.has(block)) addUnit(block.text, [block]);
    if (page.limited && extractedChunks >= maxPassages) break;
  }
  return page;
}
