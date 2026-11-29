import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import {
  enabled,
  detectorMode,
  showGoodNews,
  goodNewsCache,
  goodNewsCursor,
  goodNewsHistory,
} from '../utils/settings';
import {
  BAYERN_FEEDS,
  GOOD_NEWS_BATCH_SIZE,
  GOOD_NEWS_SELECTION_VERSION,
  MUNICH_FEEDS,
  getLocalDayKey,
  isDailyCacheFresh,
  isGoodNewsPayload,
  parseFeedXml,
  selectGoodNews,
  goodNewsArticleKeys,
  rememberGoodNews,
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
  // Serialize readers so two tabs cannot claim the same cached story or fetch
  // competing replacement batches. A rejected request must not block the next.
  let newsQueue: Promise<unknown> = Promise.resolve();
  let newsAbort: AbortController | undefined;
  let newsGeneration = 0;
  function cancelNews() {
    newsGeneration++;
    newsAbort?.abort();
  }
  showGoodNews.watch((value) => {
    if (!value) cancelNews();
  });

  function getGoodNews(forceRefresh: boolean): Promise<GoodNewsPayload> {
    const generation = newsGeneration;
    const request = newsQueue.then(() =>
      readGoodNews(forceRefresh, generation),
    );
    newsQueue = request.catch(() => undefined);
    return request;
  }

  async function readGoodNews(
    forceRefresh: boolean,
    generation: number,
  ): Promise<GoodNewsPayload> {
    const [active, showNews, saved, savedCursor, savedHistory] =
      await Promise.all([
        enabled.getValue(),
        showGoodNews.getValue(),
        goodNewsCache.getValue(),
        goodNewsCursor.getValue(),
        goodNewsHistory.getValue(),
      ]);
    if (!active || !showNews || generation !== newsGeneration)
      throw new Error('Good news is paused.');
    const cached = isGoodNewsPayload(saved) ? saved : undefined;
    const storedHistory = Array.isArray(savedHistory)
      ? savedHistory.filter((key) => typeof key === 'string').slice(-2000)
      : [];
    const cursor =
      Number.isInteger(savedCursor) && savedCursor >= 0 ? savedCursor : 0;
    // Migrate only the portion known to have been consumed. Retiring an
    // entire old batch would silently mark its unread stories as read.
    let history =
      !storedHistory.length && cached
        ? rememberGoodNews([], cached.stories.slice(0, cursor))
        : storedHistory;
    const seen = new Set(history);
    const nextCached =
      cached?.stories.findIndex(
        (story, index) =>
          index >= cursor &&
          !goodNewsArticleKeys(story).some((key) => seen.has(key)) &&
          selectGoodNews([story], 1).stories.length > 0,
      ) ?? -1;
    async function serve(payload: GoodNewsPayload, index: number) {
      if (generation !== newsGeneration)
        throw new Error('Good news is paused.');
      await goodNewsHistory.setValue(
        rememberGoodNews(history, [payload.stories[index]!]),
      );
      await goodNewsCursor.setValue(index + 1);
      if (generation !== newsGeneration)
        throw new Error('Good news is paused.');
      return { ...payload, startIndex: index };
    }
    if (!forceRefresh && isDailyCacheFresh(cached) && nextCached >= 0)
      return serve(cached, nextCached);
    const controller = new AbortController();
    newsAbort = controller;
    let feedAvailable = false;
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
            cache: 'no-store',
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
      feedAvailable ||= feeds.some((feed) => feed.status === 'fulfilled');
      return feeds.flatMap((feed) =>
        feed.status === 'fulfilled' ? feed.value : [],
      );
    }

    try {
      // Only consumed stories are excluded. A refresh must keep unread cached
      // articles eligible instead of silently discarding the rest of the batch.
      const excluded = new Set(seen);
      // Look for good news within Munich first; only expand to Bayern if needed.
      const munichCandidates = await fetchFeedsGroup(MUNICH_FEEDS);
      const candidates = [...munichCandidates];
      if (generation !== newsGeneration)
        throw new Error('Good news is paused.');
      let selected = selectGoodNews(
        munichCandidates,
        GOOD_NEWS_BATCH_SIZE,
        excluded,
      );
      if (selected.stories.length < GOOD_NEWS_BATCH_SIZE) {
        const bayernCandidates = await fetchFeedsGroup(BAYERN_FEEDS);
        candidates.push(...bayernCandidates);
        if (generation !== newsGeneration)
          throw new Error('Good news is paused.');
        selected = selectGoodNews(candidates, GOOD_NEWS_BATCH_SIZE, excluded);
      }
      if (!selected.stories.length && cached && nextCached >= 0)
        return serve({ ...cached, stale: true }, nextCached);
      // An explicit refresh can start a new reading round once the current
      // supply is exhausted. Ordinary navigation still never repeats stories.
      let replayingCache = false;
      if (forceRefresh && !selected.stories.length) {
        selected = selectGoodNews(candidates, GOOD_NEWS_BATCH_SIZE);
        if (!selected.stories.length && cached) {
          selected = selectGoodNews(cached.stories, GOOD_NEWS_BATCH_SIZE);
          replayingCache = selected.stories.length > 0;
        }
        if (selected.stories.length) history = [];
      }
      const payload: GoodNewsPayload = {
        ...selected,
        fetchedAt: Date.now(),
        dayKey: getLocalDayKey(),
        selectionVersion: GOOD_NEWS_SELECTION_VERSION,
        ...(replayingCache ? { stale: true } : {}),
        ...(!feedAvailable && !selected.stories.length
          ? { unavailable: true }
          : {}),
      };
      if (payload.stories.length) {
        await goodNewsCursor.setValue(0);
        await goodNewsCache.setValue(payload);
        return serve(payload, 0);
      }
      // Keep an offline cache available, but never replay its consumed stories.
      return payload;
    } finally {
      if (newsAbort === controller) newsAbort = undefined;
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
            unavailable: true,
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
