import { enabled } from '../../utils/settings';
import './style.css';

const toggle = document.querySelector<HTMLInputElement>('#enabled')!;
const status = document.querySelector<HTMLParagraphElement>('#status')!;

let savedValue = true;

function render(isEnabled: boolean) {
  savedValue = isEnabled;
  toggle.checked = isEnabled;
  status.textContent = isEnabled
    ? 'Enabled. Mock-flagged thumbnails are shown as cats.'
    : 'Paused. Your preference is saved.';
}

async function loadSettings() {
  try {
    render(await enabled.getValue());
    toggle.disabled = false;
  } catch (error) {
    status.textContent = 'Could not load settings. Try reopening Mewnich.';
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
  } catch (error) {
    toggle.checked = savedValue;
    status.textContent = 'Could not save. Please try again.';
    console.error('[Mewnich] Could not save settings.', error);
  } finally {
    toggle.disabled = false;
  }
});

void loadSettings();
