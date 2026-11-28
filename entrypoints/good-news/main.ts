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
const topicEl = document.querySelector<HTMLSpanElement>('#story-topic')!;
const readMoreEl =
  document.querySelector<HTMLAnchorElement>('#read-more-link')!;
const nextBtn = document.querySelector<HTMLButtonElement>('#next-btn')!;
const refreshBtn = document.querySelector<HTMLButtonElement>('#refresh-btn')!;

let stories: GoodNewsStory[] = [];
let currentIndex = 0;
let stale = false;

function renderCurrentStory() {
  const story = stories[currentIndex];
  if (!story) return;

  sourceEl.textContent = `${stale ? 'Cached' : 'Homer'} · ${story.source} (${currentIndex + 1}/${stories.length})`;
  linkEl.textContent = story.title;
  linkEl.href = story.url;
  readMoreEl.href = story.url;
  summaryEl.textContent = `“${formatSummarySentences(story.summary, 2, 220)}”`;
  topicEl.textContent = story.matchedTopics[0] ?? 'Good News';
  nextBtn.disabled = stories.length <= 1;
}

function applyPayload(payload: GoodNewsPayload) {
  stories = payload.stories;
  stale = payload.stale === true;
  currentIndex = 0;
  linkEl.removeAttribute('href');
  readMoreEl.hidden = !stories.length;
  if (!stories.length) {
    sourceEl.textContent = 'Homer · Good News';
    linkEl.textContent = 'Fresh stories are unavailable right now.';
    summaryEl.textContent = 'Try refreshing in a moment.';
    topicEl.textContent = 'Good News';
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
