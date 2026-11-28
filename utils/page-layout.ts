export const headingSelector =
  'h1,h2,h3,h4,h5,h6,[role="heading"],[itemprop="headline"]';

export function isReadableElement(element: Element): boolean {
  const window = element.ownerDocument.defaultView!;
  if (typeof element.checkVisibility === 'function') {
    if (
      element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
    )
      return true;
    // A display:contents wrapper has no box, but its children can be visible.
    if (window.getComputedStyle(element).display !== 'contents') return false;
  }
  const style = window.getComputedStyle(element);
  return (
    style.display !== 'none' &&
    style.visibility !== 'hidden' &&
    style.visibility !== 'collapse' &&
    style.opacity !== '0' &&
    style.contentVisibility !== 'hidden'
  );
}

export function isStoryHeading(element: Element): boolean {
  return (
    Boolean(element.textContent?.trim()) &&
    !element.matches('.slug,.slug-tag,.kicker,.eyebrow') &&
    !element.closest(
      'audio,video,.player,.video-js,[data-player],[role="menu"],[role="toolbar"],[role="dialog"],[hidden],[inert],[aria-hidden="true"]',
    ) &&
    isReadableElement(element)
  );
}

export function pageContentRoot(document: Document): Element | null {
  const { hostname, pathname } = new URL(document.URL);
  const google =
    /^(?:(?:www|consent|sorry)\.)?google\.(?:com|[a-z]{2,3}|co\.[a-z]{2}|com\.[a-z]{2})$/iu.test(
      hostname,
    );
  if (!google) return document.body;
  // Ignore the search box, suggestions, consent, and challenge pages. In
  // particular, a query echoed on /sorry must never be classified as news.
  return pathname === '/search' ? document.querySelector('#search,#rso') : null;
}
