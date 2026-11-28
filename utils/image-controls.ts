// Keep controls outside the site's links and layout. Only their position follows
// the image; the page's picture/figure structure stays untouched.
export function createImageControls(
  document: Document,
  actions: {
    isOriginal: (image: HTMLImageElement) => boolean;
    toggle: (image: HTMLImageElement) => void;
  },
) {
  const window = document.defaultView!;
  const controls = new Map<HTMLImageElement, HTMLElement>();
  let scheduled: number | undefined;
  const size = 36;
  const samplePoints = [
    [1, 1],
    [size - 1, 1],
    [1, size - 1],
    [size - 1, size - 1],
    [size / 2, size / 2],
  ] as const;

  function isTransparentFrameLayer(image: HTMLImageElement, element: Element) {
    if (!element.matches('div,span')) return false;
    // News players often place a transparent click target above their picture.
    // Only ignore empty layers inside that image's immediate media container.
    let owner = image.parentElement;
    for (
      let depth = 0;
      owner && depth < 3;
      depth++, owner = owner.parentElement
    ) {
      if (owner.matches('article,li,main,body,html')) break;
      if (!owner.contains(element)) continue;
      const style = window.getComputedStyle(element);
      return (
        style.position !== 'fixed' &&
        style.position !== 'sticky' &&
        ['transparent', 'rgba(0, 0, 0, 0)'].includes(style.backgroundColor) &&
        style.backgroundImage === 'none' &&
        style.boxShadow === 'none' &&
        ![...element.childNodes].some(
          (node) => node.nodeType === 3 && node.textContent?.trim(),
        )
      );
    }
    return false;
  }

  function isExposed(image: HTMLImageElement, left: number, top: number) {
    if (
      left < 0 ||
      top < 0 ||
      left + size > window.innerWidth ||
      top + size > window.innerHeight
    )
      return false;
    if (typeof document.elementsFromPoint !== 'function') return true;
    // Test the whole button, including partially covered corners. Ignore our
    // own floating controls so they cannot hide the page underneath them.
    return samplePoints.every(([x, y]) => {
      for (const hit of document.elementsFromPoint(left + x, top + y)) {
        if (hit.closest('[data-mewnich-image-control]')) continue;
        if (hit === image) return true;
        if (
          hit.contains(image) &&
          window.getComputedStyle(image).pointerEvents === 'none'
        )
          return true;
        if (!isTransparentFrameLayer(image, hit)) return false;
      }
      return false;
    });
  }

  function render() {
    scheduled = undefined;
    for (const [image, host] of controls) {
      const box = image.getBoundingClientRect();
      const left = Math.round(box.left + 6);
      const top = Math.round(box.top + 6);
      const hidden =
        document.hidden ||
        !image.isConnected ||
        box.width < 48 ||
        box.height < 48 ||
        box.bottom <= 0 ||
        box.top >= window.innerHeight ||
        box.right <= 0 ||
        box.left >= window.innerWidth ||
        (typeof image.checkVisibility === 'function' &&
          !image.checkVisibility({
            checkOpacity: true,
            checkVisibilityCSS: true,
          })) ||
        !isExposed(image, left, top);
      if (!hidden) {
        if (host.style.left !== `${left}px`)
          host.style.setProperty('left', `${left}px`, 'important');
        if (host.style.top !== `${top}px`)
          host.style.setProperty('top', `${top}px`, 'important');
      }
      if (host.hidden !== hidden) host.hidden = hidden;
    }
  }

  function schedule() {
    if (!controls.size || scheduled !== undefined) return;
    scheduled = window.requestAnimationFrame
      ? window.requestAnimationFrame(render)
      : window.setTimeout(render, 16);
  }

  const resize = window.ResizeObserver
    ? new window.ResizeObserver(schedule)
    : undefined;
  const intersection = window.IntersectionObserver
    ? new window.IntersectionObserver(schedule)
    : undefined;
  const mutations = new window.MutationObserver((records) => {
    if (
      records.some((record) => {
        const element =
          record.target.nodeType === 1
            ? (record.target as Element)
            : record.target.parentElement;
        return element && !element.closest('[data-mewnich-image-control]');
      })
    )
      schedule();
  });
  mutations.observe(document.documentElement, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['class', 'style', 'hidden', 'open'],
  });
  resize?.observe(document.documentElement);
  document.addEventListener('scroll', schedule, true);
  document.addEventListener('load', schedule, true);
  document.addEventListener('visibilitychange', schedule);
  document.addEventListener('transitionend', schedule, true);
  window.addEventListener('resize', schedule);

  function add(image: HTMLImageElement) {
    const host = document.createElement('div');
    host.setAttribute('data-mewnich-image-control', '');
    host.style.setProperty('all', 'initial', 'important');
    host.hidden = true;
    const shadow = host.attachShadow({ mode: 'open' });
    shadow.innerHTML = `
      <style>
        :host {
          position: fixed !important;
          z-index: 2147483645 !important;
          pointer-events: none !important;
          color-scheme: light;
        }
        :host([hidden]) { display: none !important; }
        button {
          display: grid; place-items: center; width: ${size}px; height: ${size}px;
          padding: 0; border: 1px solid #dce6d9; border-radius: 10px;
          background: #fafcf7; color: #263e38;
          box-shadow: 0 1px 6px #0003;
          font: 25px/1 system-ui, sans-serif;
          cursor: pointer; pointer-events: auto;
        }
        button:hover { background: #e5eee2; }
        button:focus-visible { outline: 2px solid #28704f; outline-offset: 1px; }
      </style>
      <button type="button"><span class="cat" aria-hidden="true"></span></button>`;
    shadow.querySelector('button')!.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      actions.toggle(image);
    });
    controls.set(image, host);
    document.documentElement.append(host);
    resize?.observe(image);
    intersection?.observe(image);
  }

  function setImages(images: ReadonlySet<HTMLImageElement>) {
    for (const [image, host] of controls) {
      if (images.has(image)) continue;
      resize?.unobserve(image);
      intersection?.unobserve(image);
      host.remove();
      controls.delete(image);
    }
    for (const image of images) {
      if (!controls.has(image)) add(image);
      const host = controls.get(image)!;
      const button = host.shadowRoot!.querySelector('button')!;
      const original = actions.isOriginal(image);
      const label = original ? 'Show replacement image' : 'Show original image';
      if (button.getAttribute('aria-label') === label) continue;
      button.setAttribute('aria-label', label);
      button.title = `Mewnich · ${original ? 'Original' : 'Replacement'} image. ${label}.`;
      button.querySelector('.cat')!.textContent = original ? '😿' : '😺';
    }
    schedule();
  }

  return {
    setImages,
    dispose() {
      setImages(new Set());
      resize?.disconnect();
      intersection?.disconnect();
      mutations.disconnect();
      document.removeEventListener('scroll', schedule, true);
      document.removeEventListener('load', schedule, true);
      document.removeEventListener('visibilitychange', schedule);
      document.removeEventListener('transitionend', schedule, true);
      window.removeEventListener('resize', schedule);
      if (scheduled !== undefined) {
        if (window.cancelAnimationFrame) window.cancelAnimationFrame(scheduled);
        else window.clearTimeout(scheduled);
      }
    },
  };
}
