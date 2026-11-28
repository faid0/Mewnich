import { browser } from 'wxt/browser';
import {
  CURATED_CANDIDATES,
  formatSummarySentences,
  selectGoodNews,
  type GoodNewsPayload,
  type GoodNewsStory,
} from '../../utils/goodNews';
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

function renderCurrentStory() {
  const story = stories[currentIndex];
  if (!story) return;

  sourceEl.textContent = `Homer · ${story.source} (${currentIndex + 1}/${stories.length})`;
  linkEl.textContent = story.title;
  linkEl.href = story.url;
  readMoreEl.href = story.url;
  summaryEl.textContent = `“${formatSummarySentences(story.summary, 2, 220)}”`;
  topicEl.textContent = story.matchedTopics[0] ?? 'Good News';
  nextBtn.disabled = stories.length <= 1;
}

function applyPayload(payload: GoodNewsPayload) {
  if (payload.stories.length === 0) return;
  stories = payload.stories;
  currentIndex = 0;
  renderCurrentStory();
}

async function loadGoodNews(forceRefresh = false) {
  refreshBtn.disabled = true;

  try {
    const response = (await browser.runtime.sendMessage({
      type: 'mewnich:get-good-news',
      forceRefresh,
    })) as GoodNewsPayload | undefined;

    if (
      response &&
      Array.isArray(response.stories) &&
      response.stories.length > 0
    ) {
      applyPayload(response);
      return;
    }
  } catch (error) {
    console.warn('[Mewnich] Falling back to local curated good news.', error);
  } finally {
    refreshBtn.disabled = false;
  }

  const fallback = selectGoodNews(CURATED_CANDIDATES);
  applyPayload({
    stories: fallback.stories,
    fetchedAt: Date.now(),
    liveCount: 0,
    filteredOutCount: fallback.filteredOutCount,
    usedLiveFeeds: false,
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
