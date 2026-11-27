import { defineContentScript } from 'wxt/utils/define-content-script';
import { enabled } from '../utils/settings';

export default defineContentScript({
  matches: ['http://*/*', 'https://*/*'],
  runAt: 'document_idle',

  async main(ctx) {
    function applyEnabledState(isEnabled: boolean) {
      // Image replacement will start/stop here in the next stage.
      if (import.meta.env.DEV) {
        console.debug(`[Mewnich] ${isEnabled ? 'Enabled' : 'Paused'}.`);
      }
    }

    ctx.onInvalidated(enabled.watch(applyEnabledState));
    applyEnabledState(await enabled.getValue());
  },
});
