import type { ReplacementImage } from './replacement-images.ts';
import { createImageControls } from './image-controls.ts';
import {
  headingSelector,
  isStoryHeading,
  pageContentRoot,
} from './page-layout.ts';

const excluded =
  'nav,header,footer,[role="navigation"],[data-mewnich-widget],[data-mewnich-image-control]';

function storyImages(elements: readonly Element[]): HTMLImageElement[] {
  const images = new Set<HTMLImageElement>();
  for (const element of elements) {
    const root = pageContentRoot(element.ownerDocument);
    if (!root?.contains(element)) continue;
    if (!element.isConnected || element.closest(excluded)) continue;
    let container: Element | null = element;
    for (
      let depth = 0;
      container && container !== root && depth < 9;
      depth++, container = container.parentElement
    ) {
      if (container.matches('body,html,main,nav')) break;
      // Never expand across multiple news cards or an entire page section.
      if (
        Array.from(container.querySelectorAll(headingSelector)).filter(
          isStoryHeading,
        ).length > 1
      )
        break;
      const local = Array.from(
        container.querySelectorAll<HTMLImageElement>('img'),
      );
      if (local.length > 4) break;
      const eligible = local.filter((image) => {
        const width = Number(image.getAttribute('width'));
        const height = Number(image.getAttribute('height'));
        const box = image.getBoundingClientRect();
        return (
          !image.closest(excluded) &&
          !(width > 0 && height > 0 && width <= 48 && height <= 48) &&
          !(
            box.width > 0 &&
            box.height > 0 &&
            box.width <= 48 &&
            box.height <= 48
          )
        );
      });
      if (eligible.length) {
        for (const image of eligible) images.add(image);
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

  function fitOriginalBox(image: HTMLImageElement, photo: ReplacementImage) {
    if (layouts.has(image)) return;
    const box = image.getBoundingClientRect();
    const absolute = window.getComputedStyle(image).position === 'absolute';
    let frame: DOMRect | undefined;
    for (
      let owner = image.parentElement, depth = 0;
      owner && depth < 3;
      owner = owner.parentElement, depth++
    ) {
      const style = window.getComputedStyle(owner);
      const bounds = owner.getBoundingClientRect();
      // An absolutely positioned image does not set its parent's height.
      // The site can reserve that height with aspect-ratio OR padding (as on
      // Tagesschau), even before a lazy image has an intrinsic size.
      const reserved =
        /\d/u.test(style.aspectRatio) ||
        (absolute &&
          /^(relative|absolute|fixed|sticky)$/u.test(style.position));
      if (reserved && bounds.width > 0 && bounds.height > 0) {
        frame = bounds;
        break;
      }
      if (owner.matches('article,li,main,body')) break;
    }
    const width =
      (frame?.width ?? box.width) || image.width || image.naturalWidth;
    const height =
      (frame?.height ?? box.height) || image.height || image.naturalHeight;
    if (!width || !height) return;
    // Unloaded images can briefly be just an alt-text line. Do not preserve
    // that placeholder as the photograph's aspect ratio.
    if (
      !frame &&
      height <= 48 &&
      width > 96 &&
      !image.naturalWidth &&
      !(image.hasAttribute('width') && image.hasAttribute('height'))
    )
      return;
    const original = image.getAttribute('style');
    const values: Record<string, string> = {
      'aspect-ratio': `${width} / ${height}`,
      'object-fit': 'cover',
      'object-position': photo.objectPosition ?? '50% 50%',
      ...(frame && absolute ? { width: '100%', height: '100%' } : {}),
    };
    const properties = Object.keys(values).map((name) => ({
      name,
      value: image.style.getPropertyValue(name),
      priority: image.style.getPropertyPriority(name),
    }));
    for (const [name, value] of Object.entries(values))
      image.style.setProperty(name, value, 'important');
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
  const restoring = new Map<HTMLImageElement, () => void>();
  let matches: readonly (readonly Element[])[] = [];
  let count = 0;
  let disposed = false;
  const originals = new WeakSet<HTMLImageElement>();
  const controls = createImageControls(document, {
    isOriginal: (image) => originals.has(image),
    toggle(image) {
      if (originals.has(image)) originals.delete(image);
      else originals.add(image);
      sync();
    },
  });

  function write(element: Element, name: string, value: string | null) {
    if (element.getAttribute(name) === value) return;
    if (value === null) element.removeAttribute(name);
    else element.setAttribute(name, value);
  }

  function cancelRestoration(image: HTMLImageElement) {
    restoring.get(image)?.();
    restoring.delete(image);
  }

  function restoreLayoutAfterLoad(image: HTMLImageElement) {
    if (!layouts.has(image)) return;
    if (!image.isConnected || !image.getClientRects().length) {
      restoreLayout(image);
      return;
    }
    // Browsers can keep painting the replacement while the original loads,
    // even when currentSrc and naturalWidth have already become empty/zero.
    // Keep its fitted box until the original is ready to take over.
    const finish = () => {
      if (restoring.get(image) !== cancel || !image.complete) return;
      if (image.currentSrc === choices.get(image)?.src) return;
      cancelRestoration(image);
      restoreLayout(image);
    };
    const cancel = () => {
      image.removeEventListener('load', finish);
      image.removeEventListener('error', finish);
    };
    cancelRestoration(image);
    restoring.set(image, cancel);
    image.addEventListener('load', finish);
    image.addEventListener('error', finish);
    // Let src/srcset and all <picture> sources settle before checking the
    // cached-image and empty-source cases, which may not emit another load.
    window.queueMicrotask(finish);
  }

  function restore(element: Element) {
    const state = managed.get(element)!;
    for (const [name, value] of Object.entries(state.original)) {
      // Preserve a site update that has not yet been processed by our observer.
      if (element.getAttribute(name) === state.applied[name])
        write(element, name, value);
    }
    managed.delete(element);
    if (element.tagName === 'IMG')
      restoreLayoutAfterLoad(element as HTMLImageElement);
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
    for (const image of restoring.keys()) {
      if (image.isConnected) continue;
      cancelRestoration(image);
      restoreLayout(image);
    }
    const candidates = new Set(matches.flatMap(storyImages));
    const images = new Set(
      [...candidates].filter((image) => !originals.has(image)),
    );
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
        cancelRestoration(element as HTMLImageElement);
        const image = chooseImage(element);
        fitOriginalBox(element as HTMLImageElement, image);
        replace(element, { src: image.src, srcset: null, alt: image.alt });
      } else replace(element, { srcset: null });
    }
    count = images.size;
    controls.setImages(candidates);
  }

  const observer = new window.MutationObserver(() => {
    if (matches.length || managed.size || restoring.size) sync();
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
      controls.dispose();
      for (const element of managed.keys()) restore(element);
      for (const image of restoring.keys()) {
        cancelRestoration(image);
        restoreLayout(image);
      }
      matches = [];
      count = 0;
      disposed = true;
    },
  };
}
