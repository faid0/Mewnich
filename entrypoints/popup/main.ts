import { browser } from 'wxt/browser';
import type { DetectionMessage } from '../../utils/detection-messages';
import { categoryLabels } from '../../utils/topic-rules';
import { framingLabels } from '../../shared/classification';
import type {
  DetectionSnapshot,
  DetectedPassage,
} from '../../utils/page-detector';
import { enabled } from '../../utils/settings';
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

let savedValue = true;
let snapshot: DetectionSnapshot | undefined;
let requestVersion = 0;
let lastResults = '';

function render(isEnabled: boolean) {
  savedValue = isEnabled;
  toggle.checked = isEnabled;
  status.textContent = isEnabled
    ? 'Enabled. Checking readable text on this page.'
    : 'Paused. Your preference is saved.';
}

function clearResults(message: string) {
  summary.textContent = message;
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

  summary.textContent = value.scanning
    ? `Checking ${value.scannedPassages} of ${value.totalPassages} passages… ${value.flaggedPassages} potentially distressing so far.`
    : `${value.flaggedPassages} potentially distressing passage${value.flaggedPassages === 1 ? '' : 's'} in ${value.scannedPassages} checked.${value.limited ? ' Scan limit reached.' : ''}`;
  rescanButton.disabled = value.scanning;
  highlightButton.disabled = value.flaggedPassages === 0 && !value.highlights;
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
  function renderPassages(list: HTMLOListElement, passages: DetectedPassage[]) {
    list.replaceChildren(
      ...passages.map((passage) => {
        const item = document.createElement('li');
        const text = document.createElement('p');
        text.textContent = passage.text;
        const context = document.createElement('small');
        context.textContent = `${framingLabels[passage.framing]}: ${passage.explanation}`;
        const topics = document.createElement('small');
        topics.className = 'topics';
        topics.textContent = passage.reasons
          .map((match) => `${categoryLabels[match.category]}: “${match.term}”`)
          .join(' · ');
        item.append(text, context, topics);
        return item;
      }),
    );
  }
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
      clearResults(
        'Open a web page and refresh it. If asked, allow Mewnich access to this site.',
      );
    }
  }
}

async function loadSettings() {
  try {
    render(await enabled.getValue());
    toggle.disabled = false;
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

const poll = window.setInterval(() => {
  if (!toggle.disabled && savedValue) void requestDetection();
}, 1500);
window.addEventListener('unload', () => window.clearInterval(poll));

void loadSettings();
