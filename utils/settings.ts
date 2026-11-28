import { storage } from 'wxt/utils/storage';
import type { GoodNewsPayload } from './goodNews';

export const enabled = storage.defineItem<boolean>('local:enabled', {
  fallback: true,
});

export const showGoodNews = storage.defineItem<boolean>('local:showGoodNews', {
  fallback: true,
});

export const showMiniGame = storage.defineItem<boolean>('local:showMiniGame', {
  fallback: true,
});

export const goodNewsCache = storage.defineItem<GoodNewsPayload | null>(
  'local:goodNewsCache',
  {
    fallback: null,
  },
);
