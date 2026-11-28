import { browser } from 'wxt/browser';
import { defineContentScript } from 'wxt/utils/define-content-script';
import {
  BAD_NEWS_FLAG_ATTRIBUTE,
  isBadNewsFlagged,
} from '../utils/badNewsFilter';
import { enabled } from '../utils/settings';

const catImage = `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(`
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 400">
    <rect width="640" height="400" fill="#dfece0"/>
    <path d="M176 178 165 82l91 55m127 0 91-55-11 96" fill="#e9a978" stroke="#754f42" stroke-linejoin="round" stroke-width="14"/>
    <path d="M168 205c0-83 68-140 152-140s152 57 152 140v24c0 84-68 139-152 139s-152-55-152-139z" fill="#f3c79d" stroke="#754f42" stroke-width="14"/>
    <path d="M240 218h4m152 0h4" stroke="#453c38" stroke-linecap="round" stroke-width="18"/>
    <path d="m306 253 14 12 14-12" fill="#d88778" stroke="#754f42" stroke-linejoin="round" stroke-width="8"/>
    <path d="M320 265c-8 22-27 26-44 15m44-15c8 22 27 26 44 15" fill="none" stroke="#754f42" stroke-linecap="round" stroke-width="7"/>
    <path d="m285 253-87-13m87 29-88 16m243-45-85 13m85 32-87-16" stroke="#754f42" stroke-linecap="round" stroke-width="6"/>
  </svg>
`)}`;

export default defineContentScript({
  matches: ['http://*/*', 'https://*/*'],
  runAt: 'document_idle',

  async main(ctx) {
    const originalAttributes = new Map<
      HTMLImageElement,
      { src: string | null; srcset: string | null }
    >();
    let isEnabled = false;
    let runnerHost: HTMLDivElement | null = null;
    let runnerCountBadge: HTMLSpanElement | null = null;
    let runnerReadyTimer: number | null = null;
    let runnerCleanup: (() => void) | null = null;
    let isMinimized = false;
    let dismissedByUser = false;

    function removeRunnerFrame() {
      if (runnerReadyTimer !== null) {
        window.clearTimeout(runnerReadyTimer);
        runnerReadyTimer = null;
      }
      if (runnerCleanup) {
        runnerCleanup();
        runnerCleanup = null;
      }
      if (runnerHost) {
        runnerHost.remove();
        runnerHost = null;
        runnerCountBadge = null;
      }
    }

    function createRunnerFrame() {
      const host = document.createElement('div');
      host.setAttribute('data-mewnich-runner-host', 'true');
      host.style.position = 'fixed';
      host.style.right = '18px';
      host.style.bottom = '18px';
      host.style.zIndex = '2147483647';

      const shadow = host.attachShadow({ mode: 'open' });

      const style = document.createElement('style');
      style.textContent = `
        .panel {
          width: min(460px, calc(100vw - 24px));
          border: 1px solid #c9d2c4;
          border-radius: 16px;
          overflow: hidden;
          background: #faf8f2;
          box-shadow: 0 18px 40px rgba(24, 39, 34, 0.22);
          font-family: ui-sans-serif, system-ui, sans-serif;
          color: #263e38;
        }
        .panel.minimized {
          width: auto;
        }
        .header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          padding: 8px 12px;
          background: #dfece0;
          border-bottom: 1px solid #c9d2c4;
        }
        .panel.minimized .header {
          border-bottom: none;
        }
        .title-wrap {
          display: flex;
          align-items: center;
          gap: 8px;
          min-width: 0;
        }
        .mark {
          display: grid;
          place-items: center;
          width: 24px;
          height: 24px;
          border-radius: 8px;
          background: #27665c;
          color: #fff;
          font-family: Georgia, serif;
          font-size: 14px;
          font-weight: 700;
          flex-shrink: 0;
        }
        .title {
          font-size: 12px;
          font-weight: 700;
          white-space: nowrap;
        }
        .count {
          padding: 2px 7px;
          border-radius: 99px;
          background: #fffefb;
          color: #27665c;
          font-size: 10px;
          font-weight: 700;
          white-space: nowrap;
        }
        .actions {
          display: flex;
          align-items: center;
          gap: 4px;
          flex-shrink: 0;
        }
        .icon-btn {
          width: 24px;
          height: 24px;
          border: 1px solid #b8c6b7;
          border-radius: 7px;
          background: #fffefb;
          color: #263e38;
          font-size: 14px;
          line-height: 1;
          cursor: pointer;
          display: grid;
          place-items: center;
          padding: 0;
        }
        .icon-btn:hover {
          border-color: #27665c;
          background: #f1f6f0;
        }
        iframe {
          display: block;
          width: 100%;
          height: 204px;
          border: 0;
          background: #faf8f2;
        }
        .fallback {
          display: none;
          padding: 12px 14px;
          font-size: 12px;
          line-height: 1.5;
          color: #52685b;
          background: #faf8f2;
          border-top: 1px solid #e6ece4;
        }
        .panel.load-failed iframe {
          display: none;
        }
        .panel.load-failed .fallback {
          display: block;
        }
        .panel.minimized iframe,
        .panel.minimized .fallback {
          display: none;
        }
      `;

      const panel = document.createElement('section');
      panel.className = isMinimized ? 'panel minimized' : 'panel';
      panel.setAttribute('aria-label', 'Mewnich Cat Runner');

      const header = document.createElement('div');
      header.className = 'header';

      const titleWrap = document.createElement('div');
      titleWrap.className = 'title-wrap';

      const mark = document.createElement('span');
      mark.className = 'mark';
      mark.textContent = 'm.';

      const title = document.createElement('span');
      title.className = 'title';
      title.textContent = 'Munich Cat Runner';

      const count = document.createElement('span');
      count.className = 'count';
      runnerCountBadge = count;

      titleWrap.append(mark, title, count);

      const actions = document.createElement('div');
      actions.className = 'actions';

      const toggleBtn = document.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.className = 'icon-btn';
      toggleBtn.title = isMinimized ? 'Expand game' : 'Minimize game';
      toggleBtn.setAttribute('aria-label', toggleBtn.title);
      toggleBtn.textContent = isMinimized ? '+' : '−';
      toggleBtn.addEventListener('click', () => {
        isMinimized = !isMinimized;
        panel.classList.toggle('minimized', isMinimized);
        toggleBtn.textContent = isMinimized ? '+' : '−';
        toggleBtn.title = isMinimized ? 'Expand game' : 'Minimize game';
        toggleBtn.setAttribute('aria-label', toggleBtn.title);
      });

      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'icon-btn';
      closeBtn.title = 'Close game';
      closeBtn.setAttribute('aria-label', 'Close game');
      closeBtn.textContent = '×';
      closeBtn.addEventListener('click', () => {
        dismissedByUser = true;
        removeRunnerFrame();
      });

      actions.append(toggleBtn, closeBtn);
      header.append(titleWrap, actions);

      const iframe = document.createElement('iframe');
      iframe.src = browser.runtime.getURL('/cat-runner.html');
      iframe.title = 'Mewnich Cat Runner Game';

      const fallback = document.createElement('div');
      fallback.className = 'fallback';
      fallback.textContent =
        'Could not display the Cat Runner iframe on this page (it may be blocked by the site CSP, or the extension needs a reload / active dev server).';

      runnerReadyTimer = window.setTimeout(() => {
        panel.classList.add('load-failed');
      }, 2000);

      function handleRunnerMessage(event: MessageEvent) {
        if (
          event.source === iframe.contentWindow &&
          event.data?.type === 'mewnich-cat-runner-ready'
        ) {
          if (runnerReadyTimer !== null) {
            window.clearTimeout(runnerReadyTimer);
            runnerReadyTimer = null;
          }
          panel.classList.remove('load-failed');
          window.removeEventListener('message', handleRunnerMessage);
          runnerCleanup = null;
        }
      }
      window.addEventListener('message', handleRunnerMessage);
      runnerCleanup = () => {
        window.removeEventListener('message', handleRunnerMessage);
      };

      panel.append(header, iframe, fallback);
      shadow.append(style, panel);

      (document.body ?? document.documentElement).appendChild(host);
      runnerHost = host;
    }

    function syncRunnerFrame() {
      const flaggedCount = originalAttributes.size;
      if (!isEnabled || flaggedCount === 0) {
        dismissedByUser = false;
        removeRunnerFrame();
        return;
      }

      if (dismissedByUser) return;

      if (!runnerHost || !runnerHost.isConnected) {
        createRunnerFrame();
      }

      if (runnerCountBadge) {
        runnerCountBadge.textContent =
          flaggedCount === 1
            ? '1 bad news filtered'
            : `${flaggedCount} bad news filtered`;
      }
    }

    function restoreImage(image: HTMLImageElement) {
      const original = originalAttributes.get(image);
      if (!original) return;

      if (original.src === null) image.removeAttribute('src');
      else image.setAttribute('src', original.src);

      if (original.srcset === null) image.removeAttribute('srcset');
      else image.setAttribute('srcset', original.srcset);

      originalAttributes.delete(image);
    }

    function updateImage(image: HTMLImageElement) {
      if (!isEnabled || !isBadNewsFlagged(image)) {
        restoreImage(image);
        return;
      }

      if (!originalAttributes.has(image)) {
        originalAttributes.set(image, {
          src: image.getAttribute('src'),
          srcset: image.getAttribute('srcset'),
        });
      }

      image.setAttribute('src', catImage);
      image.removeAttribute('srcset');
    }

    function processNode(node: Node) {
      if (node === runnerHost) return;
      if (node instanceof HTMLImageElement) {
        updateImage(node);
      } else if (node instanceof Element) {
        node.querySelectorAll('img').forEach(updateImage);
      }
    }

    function cleanupRemovedNode(node: Node) {
      if (node === runnerHost) return;
      if (node instanceof HTMLImageElement) {
        originalAttributes.delete(node);
      } else if (node instanceof Element) {
        node.querySelectorAll('img').forEach((img) => {
          originalAttributes.delete(img);
        });
      }
    }

    function setEnabledState(nextEnabled: boolean) {
      isEnabled = nextEnabled;
      if (isEnabled) {
        document.querySelectorAll('img').forEach(updateImage);
      } else {
        for (const image of originalAttributes.keys()) {
          restoreImage(image);
        }
      }
      syncRunnerFrame();

      if (import.meta.env.DEV) {
        console.debug(`[Mewnich] ${isEnabled ? 'Enabled' : 'Paused'}.`);
      }
    }

    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        if (mutation.type === 'attributes') {
          if (mutation.target instanceof HTMLImageElement) {
            updateImage(mutation.target);
          }
          continue;
        }

        mutation.removedNodes.forEach(cleanupRemovedNode);
        mutation.addedNodes.forEach(processNode);
      }
      syncRunnerFrame();
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: [BAD_NEWS_FLAG_ATTRIBUTE],
      childList: true,
      subtree: true,
    });

    ctx.onInvalidated(() => {
      observer.disconnect();
      setEnabledState(false);
    });
    ctx.onInvalidated(enabled.watch(setEnabledState));
    setEnabledState(await enabled.getValue());
  },
});
