import { storage } from 'wxt/utils/storage';
import type { DetectorMode } from '../shared/model-messages';

export const enabled = storage.defineItem<boolean>('local:enabled', {
  fallback: true,
});

export const detectorMode = storage.defineItem<DetectorMode>(
  'local:detectorMode',
  {
    fallback: 'rules',
  },
);
