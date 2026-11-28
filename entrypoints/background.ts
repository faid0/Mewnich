import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import {
  CURATED_CANDIDATES,
  GOOD_NEWS_FEEDS,
  parseFeedXml,
  selectGoodNews,
  type CandidateArticle,
  type GoodNewsPayload,
} from '../utils/goodNews';
import { enabled, goodNewsCache } from '../utils/settings';

const CACHE_TTL_MS = 15 * 60 * 1000;
const FEED_TIMEOUT_MS = 4500;

function buildCuratedFallback(): GoodNewsPayload {
  const { stories, filteredOutCount } = selectGoodNews(CURATED_CANDIDATES);
  return {
    stories,
    fetchedAt: Date.now(),
    liveCount: 0,
    filteredOutCount,
    usedLiveFeeds: false,
  };
}

async function fetchFeedCandidates(): Promise<CandidateArticle[]> {
  const results = await Promise.allSettled(
    GOOD_NEWS_FEEDS.map(async (feed) => {
      const response = await fetch(feed.url, {
        signal: AbortSignal.timeout(FEED_TIMEOUT_MS),
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status} from ${feed.name}`);
      }
      const xml = await response.text();
      return parseFeedXml(xml, feed.name);
    }),
  );

  const liveArticles: CandidateArticle[] = [];
  for (const result of results) {
    if (result.status === 'fulfilled') {
      liveArticles.push(...result.value);
    }
  }
  return liveArticles;
}

async function getGoodNews(forceRefresh: boolean): Promise<GoodNewsPayload> {
  if (!forceRefresh) {
    const cached = await goodNewsCache.getValue();
    if (
      cached &&
      cached.stories.length > 0 &&
      Date.now() - cached.fetchedAt < CACHE_TTL_MS
    ) {
      return cached;
    }
  }

  const liveArticles = await fetchFeedCandidates();
  const combined: CandidateArticle[] = [...liveArticles, ...CURATED_CANDIDATES];
  const { stories, filteredOutCount } = selectGoodNews(combined, 6);

  const payload: GoodNewsPayload = {
    stories,
    fetchedAt: Date.now(),
    liveCount: liveArticles.length,
    filteredOutCount,
    usedLiveFeeds: liveArticles.length > 0,
  };

  await goodNewsCache.setValue(payload).catch(() => {});
  return payload;
}

export default defineBackground(() => {
  async function updateBadge(isEnabled: boolean) {
    await Promise.all([
      browser.action.setBadgeText({ text: isEnabled ? 'ON' : 'OFF' }),
      browser.action.setBadgeBackgroundColor({
        color: isEnabled ? '#27665c' : '#6b7280',
      }),
    ]);
  }

  function syncBadge(isEnabled: boolean) {
    void updateBadge(isEnabled).catch((error: unknown) => {
      console.error('[Mewnich] Could not update the toolbar badge.', error);
    });
  }

  browser.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (
      typeof message === 'object' &&
      message !== null &&
      'type' in message &&
      message.type === 'mewnich:get-good-news'
    ) {
      const forceRefresh =
        'forceRefresh' in message && Boolean(message.forceRefresh);
      void getGoodNews(forceRefresh)
        .then(sendResponse)
        .catch((error: unknown) => {
          console.error('[Mewnich] Good-news fetch failed.', error);
          sendResponse(buildCuratedFallback());
        });
      return true;
    }
    return undefined;
  });

  enabled.watch(syncBadge);
  void enabled.getValue().then(syncBadge).catch(console.error);
});
