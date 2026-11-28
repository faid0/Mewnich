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
import {
  enabled,
  detectorMode,
  showGoodNews,
  showMiniGame,
  replaceImages,
} from '../utils/settings';
import { createImageReplacement } from '../utils/image-replacement';
import { createPageWidgets } from '../utils/page-widgets';
import { createVisiblePassages } from '../utils/visible-passages';
import { replacementImages } from '../utils/replacement-images';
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
    let currentEnabled: boolean | undefined;
    let currentMode: DetectorMode | undefined;
    let withNews: boolean | undefined;
    let withGame: boolean | undefined;
    let withImages: boolean | undefined;
    let matchedElements: Element[][] = [];
    let visiblePassages = 0;
    let invalidated = false;
    const widgets = createPageWidgets(document);
    function syncWidgets() {
      widgets.update({
        enabled: currentEnabled === true,
        visiblePassages,
        showGame: withGame === true,
        showNews: withNews === true,
      });
    }
    const images = createImageReplacement(
      document,
      replacementImages.map((image) => ({
        src: browser.runtime.getURL(image.path),
        alt: image.alt,
        objectPosition: image.objectPosition,
      })),
    );
    const visibility = createVisiblePassages(document, (count) => {
      visiblePassages = count;
      syncWidgets();
    });
    function syncImages() {
      images.setMatches(currentEnabled && withImages ? matchedElements : []);
    }
    function onResults(matches: { elements: Element[] }[]) {
      const elements = matches.map((match) => match.elements);
      matchedElements = elements;
      syncImages();
      visibility.setMatches(elements);
    }
    let detector = createPageDetector(document, { onResults });

    const modelBatch: BatchClassifier = async (inputs, signal) => {
      if (signal.aborted)
        throw new DOMException('Scan cancelled', 'AbortError');
      const combined = AbortSignal.any([signal, AbortSignal.timeout(60_000)]);
      let onAbort: () => void = () => {};
      const interrupted = new Promise<never>((_resolve, reject) => {
        onAbort = () =>
          reject(
            signal.aborted
              ? new DOMException('Scan cancelled', 'AbortError')
              : new Error(
                  'The small model timed out. Try rescanning or use Rules.',
                ),
          );
        combined.addEventListener('abort', onAbort, { once: true });
      });
      const request = browser.runtime.sendMessage({
        type: 'mewnich:model-classify',
        inputs,
      });
      // Prevent unhandled rejections if abort/timeout settles the race first.
      request.catch(() => undefined);
      try {
        const reply: unknown = await Promise.race([request, interrupted]);
        if (!isModelReply(reply, inputs.length))
          throw new Error('The small model returned an invalid response.');
        if ('error' in reply) throw new Error(reply.error);
        return reply.assessments;
      } finally {
        combined.removeEventListener('abort', onAbort);
      }
    };

    function applySettings() {
      if (
        invalidated ||
        currentEnabled === undefined ||
        currentMode === undefined ||
        withNews === undefined ||
        withGame === undefined ||
        withImages === undefined
      )
        return;
      if (detector.mode !== currentMode) {
        const highlights = detector.highlights;
        detector.dispose();
        detector = createPageDetector(document, {
          mode: currentMode,
          classifyBatch: modelBatch,
          onResults,
        });
        detector.setEnabled(currentEnabled);
        detector.setHighlights(highlights);
      } else detector.setEnabled(currentEnabled);
      syncImages();
      syncWidgets();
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
      sendResponse({ ...detector.getSnapshot(), replacedImages: images.count });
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
    const unwatchNews = showGoodNews.watch((value) => {
      withNews = value;
      applySettings();
    });
    const unwatchGame = showMiniGame.watch((value) => {
      withGame = value;
      applySettings();
    });
    const unwatchImages = replaceImages.watch((value) => {
      withImages = value;
      applySettings();
    });
    ctx.onInvalidated(() => {
      invalidated = true;
      unwatch();
      unwatchMode();
      unwatchNews();
      unwatchGame();
      unwatchImages();
      browser.runtime.onMessage.removeListener(onMessage);
      detector.dispose();
      images.dispose();
      visibility.dispose();
      widgets.dispose();
    });

    const [initialValue, initialMode, initialNews, initialGame, initialImages] =
      await Promise.all([
        enabled.getValue(),
        detectorMode.getValue(),
        showGoodNews.getValue(),
        showMiniGame.getValue(),
        replaceImages.getValue(),
      ]);
    currentEnabled ??= initialValue;
    currentMode ??= isDetectorMode(initialMode) ? initialMode : 'rules';
    withNews ??= initialNews;
    withGame ??= initialGame;
    withImages ??= initialImages;
    applySettings();
  },
});
