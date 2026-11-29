import { storage } from 'wxt/utils/storage';
import type { DetectorMode } from '../shared/model-messages';
import type { GoodNewsPayload } from './good-news';

export const enabled = storage.defineItem<boolean>('local:enabled', {
  fallback: true,
});

export const replaceImages = storage.defineItem<boolean>(
  'local:replaceImages',
  {
    fallback: false,
  },
);

export const detectorMode = storage.defineItem<DetectorMode>(
  'local:detectorMode',
  {
    fallback: 'rules',
  },
);

// Popup language. Null means "follow the browser language".
export const popupLanguage = storage.defineItem<'en' | 'de' | null>(
  'local:popupLanguage',
  { fallback: null },
);

export const showGoodNews = storage.defineItem<boolean>('local:showGoodNews', {
  fallback: true,
});
export const showMiniGame = storage.defineItem<boolean>('local:showMiniGame', {
  fallback: true,
});
export const goodNewsCache = storage.defineItem<GoodNewsPayload | null>(
  'local:goodNewsCache',
  { fallback: null },
);
export const goodNewsCursor = storage.defineItem<number>(
  'local:goodNewsCursor',
  { fallback: 0 },
);
export const goodNewsHistory = storage.defineItem<string[]>(
  'local:goodNewsHistory',
  { fallback: [] },
);
