import { browser } from 'wxt/browser';
import {
  resultLimit as maxResults,
  reviewLimit as maxReviews,
  type DetectionMessage,
  type DetectionSnapshot,
  type DetectedPassage,
} from '../../shared/detection-messages';
import { categoryLabels, framingLabels } from '../../shared/classification';
import {
  enabled,
  detectorMode,
  showGoodNews,
  showMiniGame,
  replaceImages,
} from '../../utils/settings';
import { isDetectorMode, type DetectorMode } from '../../shared/model-messages';
import encoder from '../../model/encoder.json';
import './style.css';

const toggle = document.querySelector<HTMLInputElement>('#enabled')!;
const status = document.querySelector<HTMLParagraphElement>('#status')!;
const summary =
  document.querySelector<HTMLParagraphElement>('#detection-summary')!;
const results = document.querySelector<HTMLOListElement>('#results')!;
const resultLimit =
  document.querySelector<HTMLParagraphElement>('#result-limit')!;
const rescanButton = document.querySelector<HTMLButtonElement>('#rescan')!;
const highlightButton =
  document.querySelector<HTMLButtonElement>('#highlight')!;
const reviewSection =
  document.querySelector<HTMLDetailsElement>('#review-section')!;
const reviewSummary = document.querySelector<HTMLElement>('#review-summary')!;
const reviews = document.querySelector<HTMLOListElement>('#reviews')!;
const reviewLimit =
  document.querySelector<HTMLParagraphElement>('#review-limit')!;
const modeSelect = document.querySelector<HTMLSelectElement>('#detector-mode')!;
const modeDescription =
  document.querySelector<HTMLParagraphElement>('#mode-description')!;
const newsToggle = document.querySelector<HTMLInputElement>('#show-good-news')!;
const gameToggle = document.querySelector<HTMLInputElement>('#show-mini-game')!;
const imagesToggle =
  document.querySelector<HTMLInputElement>('#replace-images')!;
const imageSummary =
  document.querySelector<HTMLParagraphElement>('#image-summary')!;

let savedValue = true;
let snapshot: DetectionSnapshot | undefined;
let requestVersion = 0;
let lastResults = '';
let savedMode: DetectorMode = 'rules';
resultLimit.textContent = `Showing the first ${maxResults} matches.`;
reviewLimit.textContent = `Showing the first ${maxReviews} passages for review.`;

const encoderSizeMb = Math.round(
  encoder.files.reduce((sum, file) => sum + file.bytes, 0) / 1_000_000,
);

function setText(element: HTMLElement, text: string) {
  if (element.textContent !== text) element.textContent = text;
}

function renderMode(mode: DetectorMode) {
  savedMode = mode;
  modeSelect.value = mode;
  modeDescription.textContent =
    mode === 'model'
      ? `~${encoderSizeMb} MB local model. Runs on this device; the first scan loads it.`
      : 'English/German word and context patterns.';
}

function render(isEnabled: boolean) {
  savedValue = isEnabled;
  toggle.checked = isEnabled;
  setText(
    status,
    isEnabled
      ? 'On · a softer view of the news'
      : 'Paused · original images restored',
  );
}

function clearResults(message: string) {
  imageSummary.hidden = true;
  setText(summary, message);
  summary.classList.remove('error');
  results.replaceChildren();
  results.hidden = true;
  resultLimit.hidden = true;
  reviewSection.hidden = true;
  reviews.replaceChildren();
  lastResults = '';
  rescanButton.disabled = true;
  highlightButton.disabled = true;
  highlightButton.setAttribute('aria-pressed', 'false');
  highlightButton.textContent = 'Highlight passages';
}

function detectionSummary(value: DetectionSnapshot): string {
  if (value.error) return value.error;
  if (value.scanning) return 'Checking this page…';
  const count = value.flaggedPassages;
  return `${count} flagged passage${count === 1 ? '' : 's'}${value.limited ? ' · scan limited' : ''}`;
}

function renderPassages(list: HTMLOListElement, passages: DetectedPassage[]) {
  list.replaceChildren(
    ...passages.map((passage) => {
      const item = document.createElement('li');
      const text = document.createElement('p');
      text.textContent = passage.text;
      const context = document.createElement('small');
      context.textContent = `${framingLabels[passage.framing]}: ${passage.explanation}`;
      item.append(text, context);
      if (passage.reasons.length) {
        const topics = document.createElement('small');
        topics.className = 'topics';
        topics.textContent = passage.reasons
          .map((match) => `${categoryLabels[match.category]}: “${match.term}”`)
          .join(' · ');
        item.append(topics);
      }
      return item;
    }),
  );
}

function renderDetection(value: DetectionSnapshot) {
  snapshot = value;
  if (!savedValue) {
    clearResults('Detection is paused.');
    return;
  }
  if (!value.enabled) {
    clearResults('Starting detection…');
    return;
  }
  if (value.mode !== savedMode) {
    clearResults('Switching detection method…');
    return;
  }

  setText(summary, detectionSummary(value));
  imageSummary.hidden = false;
  const images = value.replacedImages ?? 0;
  setText(
    imageSummary,
    imagesToggle.checked
      ? `${images} image${images === 1 ? '' : 's'} replaced with a calmer photo`
      : 'Original images · replacement off',
  );
  summary.classList.toggle('error', Boolean(value.error));
  rescanButton.disabled = value.scanning;
  highlightButton.disabled =
    Boolean(value.error) || (value.flaggedPassages === 0 && !value.highlights);
  highlightButton.setAttribute('aria-pressed', String(value.highlights));
  highlightButton.textContent = value.highlights
    ? 'Clear highlights'
    : 'Highlight passages';
  results.hidden = value.results.length === 0;
  resultLimit.hidden = value.flaggedPassages <= value.results.length;
  reviewSection.hidden = value.reviewPassages === 0;
  reviewSummary.textContent = `${value.reviewPassages} mixed or uncertain passage${value.reviewPassages === 1 ? '' : 's'}`;
  reviewLimit.hidden = value.reviewPassages <= value.reviews.length;

  const serialized = JSON.stringify([value.results, value.reviews]);
  if (serialized === lastResults) return;
  lastResults = serialized;
  renderPassages(results, value.results);
  renderPassages(reviews, value.reviews);
}

async function requestDetection(
  message: DetectionMessage = { type: 'mewnich:get-detection' },
) {
  const version = ++requestVersion;
  if (!savedValue) {
    clearResults('Detection is paused.');
    return;
  }
  try {
    const [tab] = await browser.tabs.query({
      active: true,
      currentWindow: true,
    });
    if (tab?.id === undefined) throw new Error('No active tab.');
    const response: DetectionSnapshot | undefined =
      await browser.tabs.sendMessage(tab.id, message, { frameId: 0 });
    if (!response || typeof response.scannedPassages !== 'number') {
      throw new Error('No detector response.');
    }
    if (version === requestVersion) renderDetection(response);
  } catch {
    if (version === requestVersion) {
      snapshot = undefined;
      clearResults('Open or refresh a web page to begin.');
    }
  }
}

async function loadSettings() {
  try {
    const [isEnabled, mode, news, game, images] = await Promise.all([
      enabled.getValue(),
      detectorMode.getValue(),
      showGoodNews.getValue(),
      showMiniGame.getValue(),
      replaceImages.getValue(),
    ]);
    render(isEnabled);
    renderMode(isDetectorMode(mode) ? mode : 'rules');
    toggle.disabled = false;
    modeSelect.disabled = false;
    newsToggle.checked = news;
    gameToggle.checked = game;
    imagesToggle.checked = images;
    newsToggle.disabled = gameToggle.disabled = imagesToggle.disabled = false;
    await requestDetection();
  } catch (error) {
    status.textContent = 'Could not load settings. Try reopening Mewnich.';
    clearResults('Page detection is unavailable.');
    console.error('[Mewnich] Could not load settings.', error);
  }
}

toggle.addEventListener('change', async () => {
  const nextValue = toggle.checked;
  toggle.disabled = true;
  status.textContent = 'Saving…';

  try {
    await enabled.setValue(nextValue);
    render(nextValue);
    await requestDetection();
  } catch (error) {
    toggle.checked = savedValue;
    status.textContent = 'Could not save. Please try again.';
    console.error('[Mewnich] Could not save settings.', error);
  } finally {
    toggle.disabled = false;
  }
});

modeSelect.addEventListener('change', async () => {
  const nextMode = modeSelect.value;
  if (!isDetectorMode(nextMode)) return;
  modeSelect.disabled = true;
  clearResults('Switching detection method…');
  try {
    await detectorMode.setValue(nextMode);
    renderMode(nextMode);
    await requestDetection();
  } catch {
    modeSelect.value = savedMode;
    summary.textContent =
      'Could not change detection method. Please try again.';
  } finally {
    modeSelect.disabled = false;
  }
});

rescanButton.addEventListener('click', () => {
  rescanButton.disabled = true;
  void requestDetection({ type: 'mewnich:rescan' });
});

highlightButton.addEventListener('click', () => {
  highlightButton.disabled = true;
  void requestDetection({
    type: 'mewnich:highlight',
    enabled: !snapshot?.highlights,
  });
});

for (const [input, setting] of [
  [newsToggle, showGoodNews],
  [gameToggle, showMiniGame],
  [imagesToggle, replaceImages],
] as const) {
  input.addEventListener('change', async () => {
    const previous = !input.checked;
    input.disabled = true;
    try {
      await setting.setValue(input.checked);
      await requestDetection();
    } catch {
      input.checked = previous;
      setText(status, 'Could not save. Please try again.');
    } finally {
      input.disabled = false;
    }
  });
}

window.setInterval(() => {
  if (!toggle.disabled && !modeSelect.disabled && savedValue)
    void requestDetection();
}, 1500);

void loadSettings();
