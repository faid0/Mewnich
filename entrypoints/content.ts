import { browser, type PublicPath } from 'wxt/browser';
import { defineContentScript } from 'wxt/utils/define-content-script';
import {
  BAD_NEWS_FLAG_ATTRIBUTE,
  isBadNewsFlagged,
} from '../utils/badNewsFilter';
import { enabled, showGoodNews, showMiniGame } from '../utils/settings';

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

type DockPosition = 'top-right' | 'bottom-right' | 'bottom-left';

interface DockConfig {
  hostAttribute: string;
  position: DockPosition;
  variant?: 'card' | 'floating';
  title: string;
  iframePath: PublicPath;
  readyMessageType: string;
  widthCss: string;
  iframeHeightPx: number;
  fallbackText: string;
}

interface DockInstance {
  host: HTMLDivElement;
  setBadge: (text: string) => void;
  setPosition: (position: DockPosition) => void;
  destroy: () => void;
}

function applyHostPosition(host: HTMLDivElement, position: DockPosition) {
  host.style.top = '';
  host.style.right = '';
  host.style.bottom = '';
  host.style.left = '';
  if (position === 'top-right') {
    host.style.top = '16px';
    host.style.right = '18px';
  } else if (position === 'bottom-right') {
    host.style.right = '18px';
    host.style.bottom = '18px';
  } else {
    host.style.left = '18px';
    host.style.bottom = '18px';
  }
}

function createDockWidget(
  config: DockConfig,
  onDismiss: () => void,
): DockInstance {
  const host = document.createElement('div');
  host.setAttribute(config.hostAttribute, 'true');
  host.style.position = 'fixed';
  host.style.zIndex = '2147483647';
  applyHostPosition(host, config.position);

  const shadow = host.attachShadow({ mode: 'open' });
  const isFloating = config.variant === 'floating';
  let isMinimized = false;

  const style = document.createElement('style');
  style.textContent = `
    .panel {
      position: relative;
      width: ${config.widthCss};
      ${
        isFloating
          ? 'background: transparent;'
          : `border: 1px solid #c9d2c4;
             border-radius: 16px;
             overflow: hidden;
             background: #faf8f2;
             box-shadow: 0 18px 40px rgba(24, 39, 34, 0.22);`
      }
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
    .floating-close {
      position: absolute;
      top: 0;
      right: 2px;
      z-index: 2;
      width: 22px;
      height: 22px;
      border: 1px solid #c9d2c4;
      border-radius: 99px;
      background: #fffefb;
      color: #263e38;
      font-size: 13px;
      line-height: 1;
      cursor: pointer;
      display: grid;
      place-items: center;
      padding: 0;
      box-shadow: 0 2px 6px rgba(24, 39, 34, 0.14);
    }
    .floating-close:hover {
      border-color: #27665c;
      background: #dfece0;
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
      height: ${config.iframeHeightPx}px;
      border: 0;
      background: ${isFloating ? 'transparent' : '#faf8f2'};
    }
    .fallback {
      display: none;
      padding: 12px 14px;
      font-size: 12px;
      line-height: 1.5;
      color: #52685b;
      background: #faf8f2;
      border: 1px solid #e6ece4;
      border-radius: 12px;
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
  panel.className = 'panel';
  panel.setAttribute('aria-label', config.title);

  const badge = document.createElement('span');
  badge.className = 'count';

  if (isFloating) {
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'floating-close';
    closeBtn.title = `Close ${config.title}`;
    closeBtn.setAttribute('aria-label', closeBtn.title);
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', onDismiss);
    panel.appendChild(closeBtn);
  } else {
    const header = document.createElement('div');
    header.className = 'header';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'title-wrap';

    const mark = document.createElement('span');
    mark.className = 'mark';
    mark.textContent = 'm.';

    const title = document.createElement('span');
    title.className = 'title';
    title.textContent = config.title;

    titleWrap.append(mark, title, badge);

    const actions = document.createElement('div');
    actions.className = 'actions';

    const toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.className = 'icon-btn';
    toggleBtn.title = `Minimize ${config.title}`;
    toggleBtn.setAttribute('aria-label', toggleBtn.title);
    toggleBtn.textContent = '−';
    toggleBtn.addEventListener('click', () => {
      isMinimized = !isMinimized;
      panel.classList.toggle('minimized', isMinimized);
      toggleBtn.textContent = isMinimized ? '+' : '−';
      toggleBtn.title = isMinimized
        ? `Expand ${config.title}`
        : `Minimize ${config.title}`;
      toggleBtn.setAttribute('aria-label', toggleBtn.title);
    });

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'icon-btn';
    closeBtn.title = `Close ${config.title}`;
    closeBtn.setAttribute('aria-label', closeBtn.title);
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', onDismiss);

    actions.append(toggleBtn, closeBtn);
    header.append(titleWrap, actions);
    panel.appendChild(header);
  }

  const iframe = document.createElement('iframe');
  iframe.src = browser.runtime.getURL(config.iframePath);
  iframe.title = config.title;

  const fallback = document.createElement('div');
  fallback.className = 'fallback';
  fallback.textContent = config.fallbackText;

  let readyTimer: number | null = window.setTimeout(() => {
    panel.classList.add('load-failed');
  }, 2500);

  function handleMessage(event: MessageEvent) {
    if (
      event.source === iframe.contentWindow &&
      typeof event.data === 'object' &&
      event.data !== null &&
      event.data.type === config.readyMessageType
    ) {
      if (readyTimer !== null) {
        window.clearTimeout(readyTimer);
        readyTimer = null;
      }
      panel.classList.remove('load-failed');
      window.removeEventListener('message', handleMessage);
    }
  }
  window.addEventListener('message', handleMessage);

  panel.append(iframe, fallback);
  shadow.append(style, panel);
  (document.body ?? document.documentElement).appendChild(host);

  return {
    host,
    setBadge(text: string) {
      badge.textContent = text;
    },
    setPosition(position: DockPosition) {
      applyHostPosition(host, position);
    },
    destroy() {
      if (readyTimer !== null) {
        window.clearTimeout(readyTimer);
        readyTimer = null;
      }
      window.removeEventListener('message', handleMessage);
      host.remove();
    },
  };
}

export default defineContentScript({
  matches: ['http://*/*', 'https://*/*'],
  runAt: 'document_idle',

  async main(ctx) {
    const originalAttributes = new Map<
      HTMLImageElement,
      { src: string | null; srcset: string | null }
    >();
    let isEnabled = false;
    let isGoodNewsEnabled = true;
    let isMiniGameEnabled = true;
    let runnerDock: DockInstance | null = null;
    let goodNewsDock: DockInstance | null = null;
    let runnerDismissed = false;
    let goodNewsDismissed = false;

    function removeRunnerDock() {
      runnerDock?.destroy();
      runnerDock = null;
    }

    function removeGoodNewsDock() {
      goodNewsDock?.destroy();
      goodNewsDock = null;
    }

    function syncDocks() {
      const flaggedCount = originalAttributes.size;
      if (!isEnabled || flaggedCount === 0) {
        runnerDismissed = false;
        goodNewsDismissed = false;
        removeRunnerDock();
        removeGoodNewsDock();
        return;
      }

      const countLabel =
        flaggedCount === 1
          ? '1 bad news filtered'
          : `${flaggedCount} bad news filtered`;

      if (!isMiniGameEnabled) {
        runnerDismissed = false;
        removeRunnerDock();
      } else if (!runnerDismissed) {
        if (!runnerDock || !runnerDock.host.isConnected) {
          runnerDock?.destroy();
          runnerDock = createDockWidget(
            {
              hostAttribute: 'data-mewnich-runner-host',
              position: 'bottom-right',
              variant: 'card',
              title: 'Munich Cat Runner',
              iframePath: '/cat-runner.html',
              readyMessageType: 'mewnich-cat-runner-ready',
              widthCss: 'min(460px, calc(100vw - 24px))',
              iframeHeightPx: 204,
              fallbackText:
                'Could not display the Cat Runner iframe on this page (it may be blocked by the site CSP, or the extension needs a reload / active dev server).',
            },
            () => {
              runnerDismissed = true;
              removeRunnerDock();
            },
          );
        }
        runnerDock.setBadge(countLabel);
      }

      if (!isGoodNewsEnabled) {
        goodNewsDismissed = false;
        removeGoodNewsDock();
      } else if (!goodNewsDismissed) {
        const goodNewsPosition: DockPosition = isMiniGameEnabled
          ? 'top-right'
          : 'bottom-right';
        if (!goodNewsDock || !goodNewsDock.host.isConnected) {
          goodNewsDock?.destroy();
          goodNewsDock = createDockWidget(
            {
              hostAttribute: 'data-mewnich-good-news-host',
              position: goodNewsPosition,
              variant: 'floating',
              title: 'Homer Good News',
              iframePath: '/good-news.html',
              readyMessageType: 'mewnich-good-news-ready',
              widthCss: 'min(400px, calc(100vw - 24px))',
              iframeHeightPx: 184,
              fallbackText:
                'Could not display the Good News iframe on this page (it may be blocked by the site CSP, or the extension needs a reload / active dev server).',
            },
            () => {
              goodNewsDismissed = true;
              removeGoodNewsDock();
            },
          );
        }
        goodNewsDock.setPosition(goodNewsPosition);
        goodNewsDock.setBadge('Uplifting');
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

    function isOwnDockHost(node: Node): boolean {
      return node === runnerDock?.host || node === goodNewsDock?.host;
    }

    function processNode(node: Node) {
      if (isOwnDockHost(node)) return;
      if (node instanceof HTMLImageElement) {
        updateImage(node);
      } else if (node instanceof Element) {
        node.querySelectorAll('img').forEach(updateImage);
      }
    }

    function cleanupRemovedNode(node: Node) {
      if (isOwnDockHost(node)) return;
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
      syncDocks();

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
      syncDocks();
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
    ctx.onInvalidated(
      showGoodNews.watch((next) => {
        isGoodNewsEnabled = next;
        syncDocks();
      }),
    );
    ctx.onInvalidated(
      showMiniGame.watch((next) => {
        isMiniGameEnabled = next;
        syncDocks();
      }),
    );

    const [initialEnabled, initialGoodNews, initialMiniGame] =
      await Promise.all([
        enabled.getValue(),
        showGoodNews.getValue(),
        showMiniGame.getValue(),
      ]);
    isGoodNewsEnabled = initialGoodNews;
    isMiniGameEnabled = initialMiniGame;
    setEnabledState(initialEnabled);
  },
});
