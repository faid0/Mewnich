import { browser, type Browser } from 'wxt/browser';
import { defineContentScript } from 'wxt/utils/define-content-script';
import { isDetectionMessage } from '../utils/detection-messages';
import {
  createPageDetector,
  type DetectionSnapshot,
} from '../utils/page-detector';
import { enabled } from '../utils/settings';
import '../assets/detection.css';

export default defineContentScript({
  matches: ['http://*/*', 'https://*/*'],
  runAt: 'document_idle',

  async main(ctx) {
    const detector = createPageDetector(document);
    let settingsChanged = false;
    let invalidated = false;

    function onMessage(
      message: unknown,
      _sender: Browser.runtime.MessageSender,
      sendResponse: (response: DetectionSnapshot) => void,
    ) {
      if (!isDetectionMessage(message)) return;
      if (message.type === 'mewnich:rescan') detector.rescan();
      if (message.type === 'mewnich:highlight')
        detector.setHighlights(message.enabled);
      sendResponse(detector.getSnapshot());
    }

    browser.runtime.onMessage.addListener(onMessage);
    const unwatch = enabled.watch((value) => {
      settingsChanged = true;
      detector.setEnabled(value);
    });
    ctx.onInvalidated(() => {
      invalidated = true;
      unwatch();
      browser.runtime.onMessage.removeListener(onMessage);
      detector.dispose();
    });

    const initialValue = await enabled.getValue();
    if (!invalidated && !settingsChanged) detector.setEnabled(initialValue);
  },
});
