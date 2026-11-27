import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import { enabled } from '../utils/settings';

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

  enabled.watch(syncBadge);
  void enabled.getValue().then(syncBadge).catch(console.error);
});
