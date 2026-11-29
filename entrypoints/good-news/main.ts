import { browser } from 'wxt/browser';
import {
  formatSummarySentences,
  goodNewsArticleKeys,
  isDailyCacheFresh,
  isGoodNewsPayload,
  selectGoodNews,
  type GoodNewsPayload,
  type GoodNewsStory,
} from '../../utils/good-news';
import {
  goodNewsCache,
  goodNewsCursor,
  goodNewsHistory,
} from '../../utils/settings';
import './style.css';

const sourceEl = document.querySelector<HTMLSpanElement>('#story-source')!;
const linkEl = document.querySelector<HTMLAnchorElement>('#story-link')!;
const summaryEl =
  document.querySelector<HTMLParagraphElement>('#story-summary')!;
const readMoreEl =
  document.querySelector<HTMLAnchorElement>('#read-more-link')!;
const nextBtn = document.querySelector<HTMLButtonElement>('#next-btn')!;
const previousBtn = document.querySelector<HTMLButtonElement>('#previous-btn')!;
const refreshBtn = document.querySelector<HTMLButtonElement>('#refresh-btn')!;
const scene = document.querySelector<HTMLElement>('.scene')!;
const copy = document.querySelector<HTMLElement>('.copy')!;
const character = document.querySelector<HTMLButtonElement>('#character')!;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
let revealTimer: number | undefined;
let words: HTMLSpanElement[] = [];
let nextWord = 0;
let headlineWordCount = 0;
let revealing = false;
let widgetVisible = window.parent === window;
let wasVisible = widgetVisible && !document.hidden;
let storyWasShown = false;
const visits: { story: GoodNewsStory; stale: boolean }[] = [];
let visitIndex = -1;
let emptyState: GoodNewsPayload | undefined;
let loading = false;
let historyRestored = false;

function syncNavigation() {
  previousBtn.disabled =
    loading || (emptyState ? !visits.length : visitIndex <= 0);
  nextBtn.disabled = loading || (!emptyState && visitIndex < 0);
  const nextLabel = emptyState
    ? emptyState.unavailable
      ? 'Try again ↻'
      : 'Start again ↻'
    : 'Next →';
  nextBtn.textContent = nextLabel;
  nextBtn.title = nextLabel;
  nextBtn.setAttribute('aria-label', nextLabel);
}

async function restoreReadingTrail() {
  if (historyRestored) return;
  historyRestored = true;
  const [cached, cursor, history] = await Promise.all([
    goodNewsCache.getValue(),
    goodNewsCursor.getValue(),
    goodNewsHistory.getValue(),
  ]);
  if (!isGoodNewsPayload(cached)) return;
  const seen = new Set(Array.isArray(history) ? history : []);
  const eligible = new Set(
    selectGoodNews(cached.stories).stories.map((story) => story.url),
  );
  for (const [index, story] of cached.stories.entries()) {
    const wasRead = seen.size
      ? goodNewsArticleKeys(story).some((key) => seen.has(key))
      : index < cursor;
    if (wasRead && eligible.has(story.url))
      visits.push({ story, stale: !isDailyCacheFresh(cached) });
  }
  visitIndex = visits.length - 1;
}

function finishStory() {
  window.clearTimeout(revealTimer);
  revealing = false;
  for (const word of words) word.classList.add('is-visible');
  scene.classList.remove('is-talking');
}

function revealNextWord() {
  window.clearTimeout(revealTimer);
  if (!revealing || document.hidden || !widgetVisible) {
    scene.classList.remove('is-talking');
    return;
  }
  scene.classList.add('is-talking');
  const word = words[nextWord++];
  if (!word) {
    finishStory();
    return;
  }
  word.classList.add('is-visible');
  const pace = Math.max(55, Math.min(115, 2600 / words.length));
  const pause = /[.!?][”"')]*$/u.test(word.textContent ?? '')
    ? 240
    : /[,;:][”"')]*$/u.test(word.textContent ?? '')
      ? 120
      : 0;
  const betweenParagraphs = nextWord === headlineWordCount ? 220 : 0;
  revealTimer = window.setTimeout(
    revealNextWord,
    pace + Math.max(pause, betweenParagraphs),
  );
}

function setWords(element: HTMLElement, text: string) {
  const spans = (text.match(/\S+/gu) ?? []).map((text) => {
    const word = document.createElement('span');
    word.className = 'story-word';
    word.textContent = text;
    return word;
  });
  element.replaceChildren(
    ...spans.flatMap((word, i) => (i ? [' ', word] : [word])),
  );
  return spans;
}

function revealStory(headline: string, summary: string) {
  window.clearTimeout(revealTimer);
  linkEl.setAttribute('aria-label', headline);
  // Reserve both paragraphs' space so lines never jump while revealing.
  const headlineWords = setWords(linkEl, headline);
  headlineWordCount = headlineWords.length;
  words = [...headlineWords, ...setWords(summaryEl, summary)];
  copy.scrollTop = 0;
  nextWord = 0;
  revealing = true;
  if (reducedMotion.matches) finishStory();
  else revealNextWord();
}
character.addEventListener('click', finishStory);
reducedMotion.addEventListener('change', () => {
  if (reducedMotion.matches) finishStory();
});

function syncVisibility(advanceOnReturn = false) {
  const visible = widgetVisible && !document.hidden;
  const advance =
    advanceOnReturn &&
    visible &&
    storyWasShown &&
    !emptyState &&
    visitIndex >= 0;
  if (visible === wasVisible && !advance) return;
  wasVisible = visible;
  if (visible && visitIndex < 0 && !emptyState) void loadGoodNews(false);
  else if (advance) nextStory();
  else {
    if (visible && !emptyState && visitIndex >= 0) storyWasShown = true;
    revealNextWord();
  }
}
// Embedded cards follow the parent's transitions. The document event only
// pauses/resumes them, so one tab return cannot select two different stories.
document.addEventListener('visibilitychange', () => {
  syncVisibility(window.parent === window && !document.hidden);
});
window.addEventListener('message', (event) => {
  if (
    event.source !== window.parent ||
    event.data?.type !== 'mewnich:widget-visibility' ||
    typeof event.data.visible !== 'boolean' ||
    widgetVisible === event.data.visible
  )
    return;
  widgetVisible = event.data.visible;
  syncVisibility(widgetVisible);
});

function renderCurrentStory() {
  const visit = visits[visitIndex];
  if (!visit) return;
  const { story, stale } = visit;
  emptyState = undefined;
  copy.lang = story.language ?? '';

  sourceEl.textContent = `${stale ? 'Cached · ' : ''}${story.source}`;
  revealStory(story.title, formatSummarySentences(story.summary, 1, 140));
  linkEl.href = story.url;
  readMoreEl.href = story.url;
  readMoreEl.hidden = false;
  storyWasShown = widgetVisible && !document.hidden;
  syncNavigation();
}

function applyPayload(payload: GoodNewsPayload) {
  const story = payload.stories[payload.startIndex ?? 0];
  storyWasShown = false;
  if (!story) {
    emptyState = payload;
    linkEl.removeAttribute('href');
    readMoreEl.removeAttribute('href');
    readMoreEl.hidden = true;
    sourceEl.textContent = 'Good news with Homer';
    revealStory(
      payload.unavailable
        ? 'Fresh stories are unavailable right now.'
        : 'No more suitable stories right now.',
      payload.unavailable
        ? 'Check your connection and try refreshing.'
        : 'Use Previous to revisit stories, or Start again for a new reading round.',
    );
    syncNavigation();
    return;
  }
  // Keep a small local navigation trail across batches. Going back or forward
  // in this trail neither consumes another story nor requests the feeds.
  visits.splice(visitIndex + 1);
  visits.push({ story, stale: payload.stale === true });
  if (visits.length > 100) visits.shift();
  visitIndex = visits.length - 1;
  renderCurrentStory();
}

async function loadGoodNews(forceRefresh = false) {
  if (loading) return;
  loading = true;
  refreshBtn.disabled = true;
  syncNavigation();
  scene.setAttribute('aria-busy', 'true');

  try {
    await restoreReadingTrail();
    const response: unknown = await browser.runtime.sendMessage({
      type: 'mewnich:get-good-news',
      forceRefresh,
    });

    if (isGoodNewsPayload(response)) {
      applyPayload(response);
      return;
    }
  } catch (error) {
    console.warn('[Mewnich] Good news is unavailable.', error);
  } finally {
    loading = false;
    refreshBtn.disabled = false;
    syncNavigation();
    scene.removeAttribute('aria-busy');
  }

  applyPayload({
    stories: [],
    fetchedAt: Date.now(),
    filteredOutCount: 0,
    unavailable: true,
  });
}

function nextStory() {
  if (loading) return;
  if (emptyState) {
    void loadGoodNews(true);
    return;
  }
  if (visitIndex < 0) return;
  if (visitIndex + 1 < visits.length) {
    visitIndex++;
    renderCurrentStory();
  } else void loadGoodNews(false);
}
nextBtn.addEventListener('click', nextStory);
previousBtn.addEventListener('click', () => {
  if (loading || !visits.length) return;
  if (emptyState) visitIndex = visits.length - 1;
  else if (visitIndex > 0) visitIndex--;
  else return;
  renderCurrentStory();
});

refreshBtn.addEventListener('click', () => {
  void loadGoodNews(true);
});

// Embedded cards wait for the parent to confirm they are actually visible.
// Loading hidden/background cards must not consume the shared story history.
if (wasVisible) void loadGoodNews(false);
window.parent?.postMessage({ type: 'mewnich-good-news-ready' }, '*');
