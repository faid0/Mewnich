import { enabled, showGoodNews, showMiniGame } from '../../utils/settings';
import './style.css';

const enabledToggle = document.querySelector<HTMLInputElement>('#enabled')!;
const goodNewsToggle =
  document.querySelector<HTMLInputElement>('#show-good-news')!;
const miniGameToggle =
  document.querySelector<HTMLInputElement>('#show-mini-game')!;
const featureOptions =
  document.querySelector<HTMLDivElement>('#feature-options')!;
const status = document.querySelector<HTMLParagraphElement>('#status')!;

interface PopupState {
  isEnabled: boolean;
  withGoodNews: boolean;
  withMiniGame: boolean;
}

let savedState: PopupState = {
  isEnabled: true,
  withGoodNews: true,
  withMiniGame: true,
};

function render(state: PopupState) {
  savedState = state;
  enabledToggle.checked = state.isEnabled;
  goodNewsToggle.checked = state.withGoodNews;
  miniGameToggle.checked = state.withMiniGame;
  featureOptions.classList.toggle('paused', !state.isEnabled);

  if (!state.isEnabled) {
    status.textContent = 'Paused. Your preferences are saved.';
    return;
  }

  const extras: string[] = [];
  if (state.withGoodNews) extras.push('Homer Good News');
  if (state.withMiniGame) extras.push('Cat Runner');

  status.textContent =
    extras.length > 0
      ? `Enabled. Showing ${extras.join(' & ')} when bad news is filtered.`
      : 'Enabled. Replacing bad-news thumbnails with cats only.';
}

function setInputsDisabled(disabled: boolean) {
  enabledToggle.disabled = disabled;
  goodNewsToggle.disabled = disabled;
  miniGameToggle.disabled = disabled;
}

async function loadSettings() {
  try {
    const [isEnabled, withGoodNews, withMiniGame] = await Promise.all([
      enabled.getValue(),
      showGoodNews.getValue(),
      showMiniGame.getValue(),
    ]);
    render({ isEnabled, withGoodNews, withMiniGame });
    setInputsDisabled(false);
  } catch (error) {
    status.textContent = 'Could not load settings. Try reopening Mewnich.';
    console.error('[Mewnich] Could not load settings.', error);
  }
}

async function handleSettingChange(
  key: keyof PopupState,
  item: typeof enabled | typeof showGoodNews | typeof showMiniGame,
  nextValue: boolean,
) {
  setInputsDisabled(true);
  status.textContent = 'Saving…';

  try {
    await item.setValue(nextValue);
    render({ ...savedState, [key]: nextValue });
  } catch (error) {
    render(savedState);
    status.textContent = 'Could not save. Please try again.';
    console.error('[Mewnich] Could not save settings.', error);
  } finally {
    setInputsDisabled(false);
  }
}

enabledToggle.addEventListener('change', () => {
  void handleSettingChange('isEnabled', enabled, enabledToggle.checked);
});

goodNewsToggle.addEventListener('change', () => {
  void handleSettingChange(
    'withGoodNews',
    showGoodNews,
    goodNewsToggle.checked,
  );
});

miniGameToggle.addEventListener('change', () => {
  void handleSettingChange(
    'withMiniGame',
    showMiniGame,
    miniGameToggle.checked,
  );
});

void loadSettings();
