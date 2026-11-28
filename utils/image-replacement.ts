// Replacement is driven by confirmed detector results, never by optional
// highlighting or flags supplied by the website.
export const catImage = `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 400">
<rect width="640" height="400" fill="#dfece0"/>
<path d="M176 178 165 82l91 55m127 0 91-55-11 96" fill="#e9a978" stroke="#754f42" stroke-linejoin="round" stroke-width="14"/>
<path d="M168 205c0-83 68-140 152-140s152 57 152 140v24c0 84-68 139-152 139s-152-55-152-139z" fill="#f3c79d" stroke="#754f42" stroke-width="14"/>
<path d="M240 218h4m152 0h4" stroke="#453c38" stroke-linecap="round" stroke-width="18"/>
<path d="m306 253 14 12 14-12" fill="#d88778" stroke="#754f42" stroke-linejoin="round" stroke-width="8"/>
<path d="M320 265c-8 22-27 26-44 15m44-15c8 22 27 26 44 15" fill="none" stroke="#754f42" stroke-linecap="round" stroke-width="7"/>
<path d="m285 253-87-13m87 29-88 16m243-45-85 13m85 32-87-16" stroke="#754f42" stroke-linecap="round" stroke-width="6"/>
</svg>`)}`;

const headings = 'h1,h2,h3,h4,h5,h6,[role="heading"],[itemprop="headline"]';
const excluded = 'nav,header,footer,[role="navigation"],[data-mewnich-widget]';

function storyImages(elements: readonly Element[]): HTMLImageElement[] {
  const images = new Set<HTMLImageElement>();
  for (const element of elements) {
    if (!element.isConnected || element.closest(excluded)) continue;
    let container: Element | null = element;
    for (
      let depth = 0;
      container && depth < 6;
      depth++, container = container.parentElement
    ) {
      if (container.matches('body,html,main,nav')) break;
      // Never expand across multiple news cards or an entire page section.
      if (container.querySelectorAll(headings).length > 1) break;
      const local = Array.from(
        container.querySelectorAll<HTMLImageElement>('img'),
      );
      if (local.length > 4) break;
      if (local.length) {
        for (const image of local) {
          const width = Number(image.getAttribute('width'));
          const height = Number(image.getAttribute('height'));
          if (
            image.closest(excluded) ||
            (width > 0 && height > 0 && width <= 48 && height <= 48)
          )
            continue;
          images.add(image);
        }
        break;
      }
      if (container.matches('article,[role="article"],li,figure')) break;
    }
  }
  return [...images];
}

type Attributes = Record<string, string | null>;

export function createImageReplacement(
  document: Document,
  onCount: (count: number) => void = () => {},
) {
  const window = document.defaultView!;
  const managed = new Map<
    Element,
    { original: Attributes; applied: Attributes }
  >();
  let matches: readonly (readonly Element[])[] = [];
  let count = 0;
  let disposed = false;

  function write(element: Element, name: string, value: string | null) {
    if (element.getAttribute(name) === value) return;
    if (value === null) element.removeAttribute(name);
    else element.setAttribute(name, value);
  }

  function restore(element: Element) {
    const state = managed.get(element)!;
    for (const [name, value] of Object.entries(state.original)) {
      // Preserve a site update that has not yet been processed by our observer.
      if (element.getAttribute(name) === state.applied[name])
        write(element, name, value);
    }
    managed.delete(element);
  }

  function replace(element: Element, attributes: Attributes) {
    let state = managed.get(element);
    if (!state) {
      state = { original: {}, applied: attributes };
      for (const name of Object.keys(attributes))
        state.original[name] = element.getAttribute(name);
      managed.set(element, state);
    } else {
      for (const name of Object.keys(attributes)) {
        const actual = element.getAttribute(name);
        if (actual !== state.applied[name]) state.original[name] = actual;
      }
    }
    for (const [name, value] of Object.entries(attributes))
      write(element, name, value);
  }

  function sync() {
    if (disposed) return;
    const images = new Set(matches.flatMap(storyImages));
    const wanted = new Set<Element>(images);
    for (const image of images) {
      if (image.parentElement?.tagName === 'PICTURE')
        for (const source of image.parentElement.querySelectorAll('source'))
          wanted.add(source);
    }
    for (const element of managed.keys())
      if (!wanted.has(element)) restore(element);
    for (const element of wanted)
      replace(
        element,
        element.tagName === 'IMG'
          ? { src: catImage, srcset: null, alt: 'A cheerful cat illustration' }
          : { srcset: null },
      );
    if (count !== images.size) {
      count = images.size;
      onCount(count);
    }
  }

  const observer = new window.MutationObserver(() => {
    if (matches.length || managed.size) sync();
  });
  observer.observe(document.documentElement, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['src', 'srcset', 'alt'],
  });
  return {
    get count() {
      return count;
    },
    setMatches(value: readonly (readonly Element[])[]) {
      matches = value;
      sync();
    },
    dispose() {
      observer.disconnect();
      for (const element of managed.keys()) restore(element);
      matches = [];
      count = 0;
      disposed = true;
    },
  };
}
