import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import { enabled, detectorMode } from '../utils/settings';
import { isModelMessage } from '../shared/model-messages';
import {
  classifyWithModel,
  clearModelTextCache,
} from '../model/browser-runtime';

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

  enabled.watch((value) => {
    syncBadge(value);
    if (!value) clearModelTextCache();
  });
  detectorMode.watch((value) => {
    if (value !== 'model') clearModelTextCache();
  });
  browser.runtime.onMessage.addListener(
    (message: unknown, sender, sendResponse) => {
      if (sender.id !== browser.runtime.id || !isModelMessage(message)) return;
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
