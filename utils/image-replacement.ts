import type { ReplacementImage } from './replacement-images.ts';

const headings = 'h1,h2,h3,h4,h5,h6,[role="heading"],[itemprop="headline"]';
const excluded = 'nav,header,footer,[role="navigation"],[data-mewnich-widget]';
const playerControls =
  'audio,video,.player,.video-js,[data-player],[role="menu"],[role="toolbar"],[role="dialog"]';

function isStoryHeading(heading: Element): boolean {
  // Media players add titles and settings menus inside otherwise single-story
  // cards. These are controls, rather than neighbouring article headlines.
  if (
    !heading.textContent?.trim() ||
    heading.closest(`${playerControls},[hidden],[inert],[aria-hidden="true"]`)
  )
    return false;
  if (typeof heading.checkVisibility === 'function')
    return heading.checkVisibility({
      checkOpacity: true,
      checkVisibilityCSS: true,
    });
  return true;
}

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
      if (
        Array.from(container.querySelectorAll(headings)).filter(isStoryHeading)
          .length > 1
      )
        break;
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
  replacements: readonly ReplacementImage[],
) {
  if (!replacements.length) throw new Error('Replacement photos are missing.');
  const window = document.defaultView!;
  const layouts = new Map<
    HTMLElement,
    {
      original: string | null;
      applied: string;
      properties: {
        name: string;
        value: string;
        priority: string;
        appliedValue: string;
        appliedPriority: string;
      }[];
    }
  >();

  function fitOriginalBox(image: HTMLImageElement) {
    if (layouts.has(image)) return;
    const box = image.getBoundingClientRect();
    const frame = image.closest('picture')?.getBoundingClientRect();
    const width =
      box.width || frame?.width || image.width || image.naturalWidth;
    const height =
      box.height || frame?.height || image.height || image.naturalHeight;
    if (!width || !height) return;
    const original = image.getAttribute('style');
    const properties = ['aspect-ratio', 'object-fit'].map((name) => ({
      name,
      value: image.style.getPropertyValue(name),
      priority: image.style.getPropertyPriority(name),
    }));
    const ratio = `${width} / ${height}`;
    image.style.setProperty('aspect-ratio', ratio, 'important');
    image.style.setProperty('object-fit', 'cover', 'important');
    layouts.set(image, {
      original,
      applied: image.getAttribute('style')!,
      properties: properties.map((property) => ({
        ...property,
        appliedValue: image.style.getPropertyValue(property.name),
        appliedPriority: image.style.getPropertyPriority(property.name),
      })),
    });
  }

  function restoreLayout(element: Element) {
    const image = element as HTMLImageElement;
    const layout = layouts.get(image);
    if (!layout) return;
    if (image.getAttribute('style') === layout.applied)
      write(image, 'style', layout.original);
    else {
      // Keep later site styles and restore only properties we still own.
      for (const property of layout.properties) {
        if (
          image.style.getPropertyValue(property.name) !==
            property.appliedValue ||
          image.style.getPropertyPriority(property.name) !==
            property.appliedPriority
        )
          continue;
        if (property.value)
          image.style.setProperty(
            property.name,
            property.value,
            property.priority,
          );
        else image.style.removeProperty(property.name);
      }
    }
    layouts.delete(image);
  }
  const choices = new WeakMap<Element, ReplacementImage>();
  let remaining: ReplacementImage[] = [];
  let lastChoice: ReplacementImage | undefined;

  function chooseImage(element: Element): ReplacementImage {
    const existing = choices.get(element);
    if (existing) return existing;
    if (!remaining.length) {
      remaining = [...replacements];
      for (let index = remaining.length - 1; index > 0; index--) {
        const swap = Math.floor(Math.random() * (index + 1));
        [remaining[index], remaining[swap]] = [
          remaining[swap]!,
          remaining[index]!,
        ];
      }
      // Avoid repeating the last image when starting the next shuffled round.
      const last = remaining.length - 1;
      if (last > 0 && remaining[last] === lastChoice)
        [remaining[0], remaining[last]] = [remaining[last]!, remaining[0]!];
    }
    const choice = remaining.pop()!;
    choices.set(element, choice);
    lastChoice = choice;
    return choice;
  }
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
    restoreLayout(element);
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
    for (const element of wanted) {
      if (element.tagName === 'IMG') {
        // The replacement's intrinsic size must not resize a site's news card.
        fitOriginalBox(element as HTMLImageElement);
        const image = chooseImage(element);
        replace(element, { src: image.src, srcset: null, alt: image.alt });
      } else replace(element, { srcset: null });
    }
    count = images.size;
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
