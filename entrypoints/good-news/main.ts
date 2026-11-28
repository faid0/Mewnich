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
const character = document.querySelector<HTMLButtonElement>('#character')!;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
let headlineFrame = 0;
let fullHeadline = '';
let widgetVisible = !document.hidden;

function finishHeadline() {
  cancelAnimationFrame(headlineFrame);
  linkEl.textContent = fullHeadline;
  scene.classList.remove('is-talking');
}

function revealHeadline(headline: string) {
  cancelAnimationFrame(headlineFrame);
  fullHeadline = headline;
  linkEl.setAttribute('aria-label', headline);
  if (reducedMotion.matches || document.hidden || !widgetVisible) {
    finishHeadline();
    return;
  }
  const words = headline.match(/\S+\s*/gu) ?? [headline];
  const start = performance.now();
  const delay = Math.min(95, 1600 / words.length);
  scene.classList.add('is-talking');
  function frame(now: number) {
    const count = Math.min(words.length, 1 + Math.floor((now - start) / delay));
    linkEl.textContent = words.slice(0, count).join('');
    if (count === words.length) finishHeadline();
    else headlineFrame = requestAnimationFrame(frame);
  }
  frame(start);
}
character.addEventListener('click', finishHeadline);
reducedMotion.addEventListener('change', finishHeadline);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) finishHeadline();
});
window.addEventListener('message', (event) => {
  if (
    event.source !== window.parent ||
    event.data?.type !== 'mewnich:widget-visibility' ||
    typeof event.data.visible !== 'boolean'
  )
    return;
  widgetVisible = event.data.visible;
  if (!widgetVisible) finishHeadline();
});

let stories: GoodNewsStory[] = [];
let currentIndex = 0;
let stale = false;

function renderCurrentStory() {
  const story = stories[currentIndex];
  if (!story) return;

  sourceEl.textContent = `${stale ? 'Cached · ' : ''}${story.source} · ${currentIndex + 1}/${stories.length}`;
  revealHeadline(story.title);
  linkEl.href = story.url;
  readMoreEl.href = story.url;
  summaryEl.textContent = formatSummarySentences(story.summary, 1, 140);
  nextBtn.disabled = stories.length <= 1;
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
  linkEl.removeAttribute('href');
  readMoreEl.hidden = !stories.length;
  if (!stories.length) {
    sourceEl.textContent = 'Good news with Homer';
    revealHeadline('Fresh stories are unavailable right now.');
    summaryEl.textContent = 'Try refreshing in a moment.';
    nextBtn.disabled = true;
    return;
  }
  renderCurrentStory();
}

async function loadGoodNews(forceRefresh = false) {
  refreshBtn.disabled = true;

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
    refreshBtn.disabled = false;
  }

  applyPayload({
    stories: [],
    fetchedAt: Date.now(),
    filteredOutCount: 0,
  });
}

nextBtn.addEventListener('click', () => {
  if (stories.length <= 1) return;
  currentIndex = (currentIndex + 1) % stories.length;
  renderCurrentStory();
});

refreshBtn.addEventListener('click', () => {
  void loadGoodNews(true);
});

void loadGoodNews(false);
window.parent?.postMessage({ type: 'mewnich-good-news-ready' }, '*');
