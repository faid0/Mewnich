import { browser, type Browser } from 'wxt/browser';
import { defineContentScript } from 'wxt/utils/define-content-script';
import {
  isDetectionMessage,
  type DetectionSnapshot,
} from '../shared/detection-messages';
import {
  createPageDetector,
  type BatchClassifier,
} from '../utils/page-detector';
import { enabled, detectorMode } from '../utils/settings';
import {
  isDetectorMode,
  isModelReply,
  type DetectorMode,
} from '../shared/model-messages';
import '../assets/detection.css';

export default defineContentScript({
  matches: ['http://*/*', 'https://*/*'],
  runAt: 'document_idle',

  async main(ctx) {
    let detector = createPageDetector(document);
    let currentEnabled: boolean | undefined;
    let currentMode: DetectorMode | undefined;
    let invalidated = false;

    const modelBatch: BatchClassifier = async (inputs, signal) => {
      if (signal.aborted)
        throw new DOMException('Scan cancelled', 'AbortError');
      let timer: number | undefined;
      let abort: () => void = () => {};
      const interrupted = new Promise<never>((_resolve, reject) => {
        abort = () => reject(new DOMException('Scan cancelled', 'AbortError'));
        signal.addEventListener('abort', abort, { once: true });
        timer = window.setTimeout(
          () =>
            reject(
              new Error(
                'The small model timed out. Try rescanning or use Rules.',
              ),
            ),
          60000,
        );
      });
      try {
        const reply: unknown = await Promise.race([
          browser.runtime.sendMessage({
            type: 'mewnich:model-classify',
            inputs,
          }),
          interrupted,
        ]);
        if (!isModelReply(reply, inputs.length))
          throw new Error('The small model returned an invalid response.');
        if ('error' in reply) throw new Error(reply.error);
        return reply.assessments;
      } finally {
        window.clearTimeout(timer);
        signal.removeEventListener('abort', abort);
      }
    };

    function applySettings() {
      if (
        invalidated ||
        currentEnabled === undefined ||
        currentMode === undefined
      )
        return;
      if (detector.getSnapshot().mode !== currentMode) {
        const highlights = detector.getSnapshot().highlights;
        detector.dispose();
        detector = createPageDetector(document, {
          mode: currentMode,
          classifyBatch: modelBatch,
        });
        detector.setEnabled(currentEnabled);
        detector.setHighlights(highlights);
      } else detector.setEnabled(currentEnabled);
    }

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
      currentEnabled = value;
      applySettings();
    });
    const unwatchMode = detectorMode.watch((value) => {
      currentMode = isDetectorMode(value) ? value : 'rules';
      applySettings();
    });
    ctx.onInvalidated(() => {
      invalidated = true;
      unwatch();
      unwatchMode();
      browser.runtime.onMessage.removeListener(onMessage);
      detector.dispose();
    });

    const [initialValue, initialMode] = await Promise.all([
      enabled.getValue(),
      detectorMode.getValue(),
    ]);
    currentEnabled ??= initialValue;
    currentMode ??= isDetectorMode(initialMode) ? initialMode : 'rules';
    applySettings();
  },
});
