import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import {
  enabled,
  detectorMode,
  showGoodNews,
  goodNewsCache,
} from '../utils/settings';
import {
  GOOD_NEWS_FEEDS,
  isGoodNewsPayload,
  parseFeedXml,
  selectGoodNews,
  type GoodNewsPayload,
} from '../utils/good-news';
import { isModelMessage } from '../shared/model-messages';
import {
  classifyWithModel,
  clearModelTextCache,
} from '../model/browser-runtime';

export default defineBackground(() => {
  let newsRequest: Promise<GoodNewsPayload> | undefined;
  let newsAbort: AbortController | undefined;
  let newsGeneration = 0;
  function cancelNews() {
    newsGeneration++;
    newsAbort?.abort();
    newsRequest = undefined;
  }
  showGoodNews.watch((value) => {
    if (!value) cancelNews();
  });

  async function getGoodNews(forceRefresh: boolean): Promise<GoodNewsPayload> {
    const generation = newsGeneration;
    const [active, showNews, saved] = await Promise.all([
      enabled.getValue(),
      showGoodNews.getValue(),
      goodNewsCache.getValue(),
    ]);
    if (!active || !showNews || generation !== newsGeneration)
      throw new Error('Good news is paused.');
    const cached = isGoodNewsPayload(saved) ? saved : undefined;
    const age = cached ? Date.now() - cached.fetchedAt : Infinity;
    if (
      !forceRefresh &&
      cached?.stories.length &&
      age >= 0 &&
      age < 15 * 60_000
    )
      return cached;
    if (newsRequest) return newsRequest;
    const controller = new AbortController();
    newsAbort = controller;
    const request = (async () => {
      const feeds = await Promise.allSettled(
        GOOD_NEWS_FEEDS.map(async (feed) => {
          const response = await fetch(feed.url, {
            signal: AbortSignal.any([
              controller.signal,
              AbortSignal.timeout(4500),
            ]),
            credentials: 'omit',
            referrerPolicy: 'no-referrer',
          });
          if (!response.ok || !response.body)
            throw new Error('Feed unavailable.');
          const reader = response.body.getReader();
          const decoder = new TextDecoder();
          let bytes = 0,
            xml = '';
          try {
            while (true) {
              const { value, done } = await reader.read();
              if (done) break;
              bytes += value.byteLength;
              if (bytes > 1_000_000) throw new Error('Feed too large.');
              xml += decoder.decode(value, { stream: true });
            }
            xml += decoder.decode();
          } finally {
            await reader.cancel();
          }
          return parseFeedXml(xml, feed.name);
        }),
      );
      if (generation !== newsGeneration)
        throw new Error('Good news is paused.');
      const candidates = feeds.flatMap((feed) =>
        feed.status === 'fulfilled' ? feed.value : [],
      );
      const selected = selectGoodNews(candidates);
      if (!selected.stories.length && cached?.stories.length)
        return { ...cached, stale: true };
      const payload = { ...selected, fetchedAt: Date.now() };
      if (payload.stories.length)
        await goodNewsCache
          .setValue(payload)
          .catch((error: unknown) =>
            console.warn('[Mewnich] Could not cache good news.', error),
          );
      return payload;
    })();
    newsRequest = request;
    try {
      return await request;
    } finally {
      if (newsRequest === request) {
        newsRequest = undefined;
        newsAbort = undefined;
      }
    }
  }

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

  enabled.watch((value) => {
    syncBadge(value);
    if (!value) clearModelTextCache();
    if (!value) cancelNews();
  });
  detectorMode.watch((value) => {
    if (value !== 'model') clearModelTextCache();
  });
  browser.runtime.onMessage.addListener(
    (message: unknown, sender, sendResponse) => {
      if (sender.id !== browser.runtime.id) return;
      if (
        message &&
        typeof message === 'object' &&
        'type' in message &&
        message.type === 'mewnich:get-good-news'
      ) {
        if (
          !('forceRefresh' in message) ||
          typeof message.forceRefresh !== 'boolean'
        )
          return;
        void getGoodNews(message.forceRefresh).then(sendResponse, () =>
          sendResponse({
            stories: [],
            fetchedAt: Date.now(),
            filteredOutCount: 0,
          }),
        );
        return true;
      }
      if (!isModelMessage(message)) return;
      const classify = async () => {
        const [isEnabled, mode] = await Promise.all([
          enabled.getValue(),
          detectorMode.getValue(),
        ]);
        if (!isEnabled || mode !== 'model')
          throw new Error('The model scan was cancelled.');
        return classifyWithModel(message.inputs);
      };
      void classify().then(
        (assessments) => sendResponse({ assessments }),
        (error: unknown) =>
          sendResponse({
            error:
              error instanceof Error
                ? error.message
                : 'The small model could not run.',
          }),
      );
      return true;
    },
  );
  void enabled.getValue().then(syncBadge).catch(console.error);
});
