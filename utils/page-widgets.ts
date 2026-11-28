import { browser, type PublicPath } from 'wxt/browser';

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
  document: Document,
  config: DockConfig,
  onDismiss: () => void,
): DockInstance {
  const window = document.defaultView!;
  const host = document.createElement('div');
  host.setAttribute('data-mewnich-widget', 'true');
  host.setAttribute(config.hostAttribute, 'true');
  host.style.position = 'fixed';
  host.style.zIndex = '2147483647';
  applyHostPosition(host, config.position);

  const shadow = host.attachShadow({ mode: 'open' });
  const isFloating = config.variant === 'floating';
  let isMinimized = false;
  let position = config.position;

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
      iframe.contentWindow?.postMessage(
        { type: 'mewnich:widget-visibility', visible: !isMinimized },
        '*',
      );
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
      if (isMinimized)
        iframe.contentWindow?.postMessage(
          { type: 'mewnich:widget-visibility', visible: false },
          '*',
        );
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
      if (badge.textContent !== text) badge.textContent = text;
    },
    setPosition(nextPosition: DockPosition) {
      if (position !== nextPosition) {
        position = nextPosition;
        applyHostPosition(host, position);
      }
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

export function createPageWidgets(document: Document) {
  let game: DockInstance | undefined;
  let news: DockInstance | undefined;
  let gameDismissed = false;
  let newsDismissed = false;
  let lastEnabled = false;
  return {
    update(
      enabled: boolean,
      flags: number,
      images: number,
      showGame: boolean,
      showNews: boolean,
    ) {
      if (enabled !== lastEnabled) {
        gameDismissed = newsDismissed = false;
        lastEnabled = enabled;
      }
      const active = enabled && flags > 0;
      if (!active || !showGame) {
        game?.destroy();
        game = undefined;
      }
      if (!active || !showNews) {
        news?.destroy();
        news = undefined;
      }
      if (!showGame) gameDismissed = false;
      if (!showNews) newsDismissed = false;
      if (active && showGame && !gameDismissed && !game?.host.isConnected) {
        game?.destroy();
        game = createDockWidget(
          document,
          {
            hostAttribute: 'data-mewnich-runner-host',
            position: 'bottom-right',
            title: 'Munich Cat Runner',
            iframePath: '/cat-runner.html',
            readyMessageType: 'mewnich-cat-runner-ready',
            widthCss: 'min(460px, calc(100vw - 24px))',
            iframeHeightPx: 204,
            fallbackText: 'The game could not load on this page.',
          },
          () => {
            gameDismissed = true;
            game?.destroy();
            game = undefined;
          },
        );
      }
      if (active && showNews && !newsDismissed && !news?.host.isConnected) {
        news?.destroy();
        news = createDockWidget(
          document,
          {
            hostAttribute: 'data-mewnich-good-news-host',
            position: 'top-right',
            variant: 'floating',
            title: 'Homer Good News',
            iframePath: '/good-news.html',
            readyMessageType: 'mewnich-good-news-ready',
            widthCss: 'min(400px, calc(100vw - 24px))',
            iframeHeightPx: 184,
            fallbackText: 'Good news could not load on this page.',
          },
          () => {
            newsDismissed = true;
            news?.destroy();
            news = undefined;
          },
        );
      }
      game?.setBadge(`${flags} flagged · ${images} images replaced`);
      news?.setPosition(
        showGame && !gameDismissed ? 'top-right' : 'bottom-right',
      );
    },
    dispose() {
      game?.destroy();
      news?.destroy();
      game = news = undefined;
    },
  };
}
