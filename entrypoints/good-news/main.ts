import { browser } from 'wxt/browser';
import {
  formatSummarySentences,
  isGoodNewsPayload,
  type GoodNewsPayload,
  type GoodNewsStory,
} from '../../utils/good-news';
import './style.css';

const sourceEl = document.querySelector<HTMLSpanElement>('#story-source')!;
const linkEl = document.querySelector<HTMLAnchorElement>('#story-link')!;
const summaryEl =
  document.querySelector<HTMLParagraphElement>('#story-summary')!;
const readMoreEl =
  document.querySelector<HTMLAnchorElement>('#read-more-link')!;
const nextBtn = document.querySelector<HTMLButtonElement>('#next-btn')!;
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
let stories: GoodNewsStory[] = [];
let currentIndex = 0;
let stale = false;
let loading = false;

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
    advanceOnReturn && widgetVisible && storyWasShown && stories.length > 0;
  if (visible === wasVisible && !advance) return;
  wasVisible = visible;
  if (advance) nextStory();
  else {
    if (visible && stories.length) storyWasShown = true;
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
  const story = stories[currentIndex];
  if (!story) return;

  sourceEl.textContent = `${stale ? 'Cached · ' : ''}${story.source} · ${currentIndex + 1}/${stories.length}`;
  revealStory(story.title, formatSummarySentences(story.summary, 1, 140));
  linkEl.href = story.url;
  readMoreEl.href = story.url;
  storyWasShown = widgetVisible && !document.hidden;
  nextBtn.disabled = false;
}

function applyPayload(payload: GoodNewsPayload) {
  stories = payload.stories;
  stale = payload.stale === true;
  currentIndex =
    typeof payload.startIndex === 'number' &&
    payload.startIndex >= 0 &&
    payload.startIndex < stories.length
      ? payload.startIndex
      : 0;
  storyWasShown = false;
  linkEl.removeAttribute('href');
  readMoreEl.hidden = !stories.length;
  if (!stories.length) {
    sourceEl.textContent = 'Good news with Homer';
    revealStory(
      payload.unavailable
        ? 'Fresh stories are unavailable right now.'
        : 'You’re all caught up.',
      payload.unavailable
        ? 'Check your connection and try refreshing.'
        : 'No new stories right now. Try refreshing later.',
    );
    nextBtn.disabled = true;
    return;
  }
  renderCurrentStory();
}

async function loadGoodNews(forceRefresh = false) {
  if (loading) return;
  loading = true;
  refreshBtn.disabled = true;
  nextBtn.disabled = true;
  scene.setAttribute('aria-busy', 'true');

  try {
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
    nextBtn.disabled = !stories.length;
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
  if (stories.length) void loadGoodNews(false);
}
nextBtn.addEventListener('click', nextStory);

refreshBtn.addEventListener('click', () => {
  void loadGoodNews(true);
});

void loadGoodNews(false);
window.parent?.postMessage({ type: 'mewnich-good-news-ready' }, '*');
