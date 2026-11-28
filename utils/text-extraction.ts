import { maxTextLength } from '../shared/classification.ts';

const blockSelector =
  'p,h1,h2,h3,h4,h5,h6,li,blockquote,figcaption,[role="heading"],[itemprop="headline"],.container__headline-text,div,section,article,main,td,body';
const headingSelector =
  'h1,h2,h3,h4,h5,h6,[role="heading"],[itemprop="headline"],.container__headline-text';
const excludedSelector =
  'script,style,noscript,template,svg,canvas,iframe,textarea,input,select,button,nav,pre,code,[role="navigation"],[hidden],[inert],[aria-hidden="true"],[contenteditable]:not([contenteditable="false"])';
const maxNodes = 20000;
const maxPassages = 1500;
const maxCharacters = maxPassages * maxTextLength;

interface TextBlock {
  element: Element;
  text: string;
  language: string;
  heading: boolean;
}

export interface TextUnit {
  id: string;
  text: string;
  language: string;
  elements: Element[];
  kind: 'story' | 'passage';
}

export interface ExtractedPage {
  units: TextUnit[];
  scannedPassages: number;
  limited: boolean;
}

function* splitText(text: string) {
  for (let start = 0; start < text.length;) {
    let end = Math.min(start + maxTextLength, text.length);
    if (end < text.length) {
      const sentence = text.lastIndexOf('. ', end - 1);
      const space = text.lastIndexOf(' ', end);
      if (sentence > start + maxTextLength / 2) end = sentence + 1;
      else if (space > start + maxTextLength / 2) end = space;
    }
    const chunk = text.slice(start, end).trim();
    if (chunk.length >= 3) yield chunk;
    start = end;
  }
}

export function extractPageText(document: Document): ExtractedPage {
  const page: ExtractedPage = { units: [], scannedPassages: 0, limited: false };
  const window = document.defaultView;
  if (!document.body || !window) return page;

  const partsByElement = new Map<Element, string[]>();
  function readable(element: Element) {
    if (element.matches(excludedSelector)) return false;
    const style = window!.getComputedStyle(element);
    return (
      style.display !== 'none' &&
      style.visibility !== 'hidden' &&
      style.visibility !== 'collapse' &&
      style.opacity !== '0' &&
      style.contentVisibility !== 'hidden'
    );
  }
  if (!readable(document.documentElement)) return page;

  // Explicit traversal also counts rejected nodes toward the work limit.
  let node: Node | null = document.body;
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
      while (node !== document.body && !node.nextSibling)
        node = node.parentNode!;
      node = node === document.body ? null : node.nextSibling;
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
      heading: element.matches(headingSelector),
    });
  }

  const used = new Set<TextBlock>();
  const duplicateUnits = new Map<string, TextUnit>();
  function addUnit(
    text: string,
    selected: TextBlock[],
    kind: TextUnit['kind'],
  ) {
    for (const chunk of splitText(text)) {
      if (page.scannedPassages >= maxPassages) {
        page.limited = true;
        return;
      }
      page.scannedPassages++;
      const language = selected[0]!.language;
      const key = `${language.toLowerCase()}\0${chunk.replace(/\s+/gu, ' ').toLowerCase()}`;
      const elements = selected.map((block) => block.element);
      const duplicate = duplicateUnits.get(key);
      if (duplicate) {
        duplicate.elements.push(...elements);
        continue;
      }
      const unit: TextUnit = {
        id: String(page.units.length),
        text: chunk,
        language,
        elements,
        kind,
      };
      duplicateUnits.set(key, unit);
      page.units.push(unit);
    }
  }

  // Group only within a small container with one heading. Never borrow context
  // from another card or combine an entire main/body into a single verdict.
  for (const heading of blocks.filter((block) => block.heading)) {
    if (used.has(heading)) continue;
    let container = heading.element.parentElement;
    let selected: TextBlock[] = [heading];
    for (
      let depth = 0;
      container && depth < 5;
      depth++, container = container.parentElement
    ) {
      if (container.matches('body,html,main,nav')) break;
      const local = blocks.filter((block) =>
        container!.contains(block.element),
      );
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
    }
    for (const block of selected) used.add(block);
    addUnit(selected.map((block) => block.text).join('\n'), selected, 'story');
    if (page.limited && page.scannedPassages >= maxPassages) break;
  }

  for (const block of blocks) {
    if (!used.has(block)) addUnit(block.text, [block], 'passage');
    if (page.limited && page.scannedPassages >= maxPassages) break;
  }
  return page;
}
