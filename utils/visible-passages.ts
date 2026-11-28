// Observe confirmed text anchors, independently of optional highlighting.
export function createVisiblePassages(
  document: Document,
  onChange: (count: number) => void,
) {
  const window = document.defaultView!;
  let groups: readonly (readonly Element[])[] = [];
  let tracked = new Set<Element>();
  const visible = new Set<Element>();
  let count = 0;

  function publish() {
    const next = document.hidden
      ? 0
      : groups.filter((group) => group.some((element) => visible.has(element)))
          .length;
    if (count !== next) {
      count = next;
      onChange(count);
    }
  }

  const observer = new window.IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!tracked.has(entry.target)) continue;
        if (entry.isIntersecting && entry.intersectionRatio >= 0.1)
          visible.add(entry.target);
        else visible.delete(entry.target);
      }
      publish();
    },
    { rootMargin: '-24px 0px -24px 0px', threshold: [0, 0.1] },
  );

  document.addEventListener('visibilitychange', publish);
  return {
    setMatches(matches: readonly (readonly Element[])[]) {
      groups = matches;
      const next = new Set(
        matches.flat().filter((element) => element.isConnected),
      );
      for (const element of tracked) {
        if (next.has(element)) continue;
        observer.unobserve(element);
        visible.delete(element);
      }
      const previous = tracked;
      tracked = next;
      for (const element of tracked)
        if (!previous.has(element)) observer.observe(element);
      publish();
    },
    dispose() {
      observer.disconnect();
      document.removeEventListener('visibilitychange', publish);
      tracked.clear();
      visible.clear();
      groups = [];
      publish();
    },
  };
}
