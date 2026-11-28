import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import {
  enabled,
  detectorMode,
  showGoodNews,
  goodNewsCache,
  goodNewsCursor,
} from '../utils/settings';
import {
  BAYERN_FEEDS,
  DAILY_GOOD_NEWS_LIMIT,
  MUNICH_FEEDS,
  getLocalDayKey,
  isDailyCacheFresh,
  isGoodNewsPayload,
  parseFeedXml,
  selectGoodNews,
  type CandidateArticle,
  type FeedSource,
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

  async function pickDailyArticle(
    payload: GoodNewsPayload,
    resetCursor: boolean,
  ): Promise<GoodNewsPayload> {
    if (!payload.stories.length) return payload;
    const rawCursor = resetCursor ? 0 : await goodNewsCursor.getValue();
    const index =
      Number.isInteger(rawCursor) && rawCursor >= 0
        ? rawCursor % payload.stories.length
        : 0;
    const nextCursor = (index + 1) % payload.stories.length;
    await goodNewsCursor
      .setValue(nextCursor)
      .catch((error: unknown) =>
        console.warn('[Mewnich] Could not save good-news cursor.', error),
      );
    return { ...payload, startIndex: index };
  }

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
    if (!forceRefresh && isDailyCacheFresh(cached))
      return pickDailyArticle(cached, false);
    if (newsRequest) return newsRequest;
    const controller = new AbortController();
    newsAbort = controller;
    async function fetchFeedsGroup(
      feedsGroup: readonly FeedSource[],
    ): Promise<CandidateArticle[]> {
      const feeds = await Promise.allSettled(
        feedsGroup.map(async (feed) => {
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
          return parseFeedXml(xml, feed.name, {
            region: feed.region,
            language: feed.language,
            requireRegionalMention: feed.requireRegionalMention,
          });
        }),
      );
      return feeds.flatMap((feed) =>
        feed.status === 'fulfilled' ? feed.value : [],
      );
    }

    const request = (async () => {
      // Look for good news within Munich first; only expand to Bayern if needed.
      const munichCandidates = await fetchFeedsGroup(MUNICH_FEEDS);
      if (generation !== newsGeneration)
        throw new Error('Good news is paused.');
      let selected = selectGoodNews(munichCandidates, DAILY_GOOD_NEWS_LIMIT);
      if (selected.stories.length < DAILY_GOOD_NEWS_LIMIT) {
        const bayernCandidates = await fetchFeedsGroup(BAYERN_FEEDS);
        if (generation !== newsGeneration)
          throw new Error('Good news is paused.');
        selected = selectGoodNews(
          [...munichCandidates, ...bayernCandidates],
          DAILY_GOOD_NEWS_LIMIT,
        );
      }
      if (!selected.stories.length && cached?.stories.length)
        return pickDailyArticle({ ...cached, stale: true }, false);
      const payload: GoodNewsPayload = {
        ...selected,
        fetchedAt: Date.now(),
        dayKey: getLocalDayKey(),
      };
      if (payload.stories.length)
        await goodNewsCache
          .setValue(payload)
          .catch((error: unknown) =>
            console.warn('[Mewnich] Could not cache good news.', error),
          );
      return pickDailyArticle(payload, true);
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
