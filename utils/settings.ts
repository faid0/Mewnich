import { storage } from 'wxt/utils/storage';

export const enabled = storage.defineItem<boolean>('local:enabled', {
  fallback: true,
});
