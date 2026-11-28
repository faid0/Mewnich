import { browser, type PublicPath } from 'wxt/browser';

interface DockConfig {
  hostAttribute: string;
  title: string;
  iframePath: PublicPath;
  readyMessageType: string;
  width: number;
  height: number;
  collapsible?: boolean;
}

function createDockWidget(
  document: Document,
  config: DockConfig,
  onDismiss: () => void,
  onResize: () => void,
) {
  const window = document.defaultView!;
  const host = document.createElement('div');
  host.setAttribute('data-mewnich-widget', 'true');
  host.setAttribute(config.hostAttribute, 'true');
  host.style.cssText =
    'position:fixed;right:16px;bottom:16px;z-index:2147483647;';
  const shadow = host.attachShadow({ mode: 'open' });
  let minimized = config.collapsible === true;
  let visible = true;

  const style = document.createElement('style');
  style.textContent = `
    :host([hidden]) { display: none !important; }
    * { box-sizing: border-box; }
    .panel {
      position: relative;
      width: min(${config.width}px, calc(100vw - 32px));
      overflow: hidden;
      border: 1px solid #dce4db;
      border-radius: 16px;
      background: #fffefb;
      box-shadow: 0 6px 24px #1c38251a;
      color: #263e38;
      font: 12px ui-sans-serif, system-ui, sans-serif;
    }
    .panel.minimized { width: auto; border-radius: 24px; }
    .toolbar { display: flex; align-items: center; gap: 6px; padding: 5px 8px 5px 14px; height: 36px; }
    .title { flex: 1; margin-right: 12px; font-size: 11px; font-weight: 600; }
    button {
      height: 26px; min-width: 26px; padding: 0 7px;
      border: 0; border-radius: 8px; background: transparent;
      color: #52685b; font: inherit; cursor: pointer;
    }
    button:hover { background: #edf2eb; color: #263e38; }
    button:focus-visible { outline: 2px solid #27665c; outline-offset: -2px; }
    .close { font-size: 17px; }
    .floating-close { position: absolute; top: 7px; right: 7px; z-index: 1; }
    iframe { display: block; width: 100%; height: ${config.height}px; border: 0; background: transparent; }
    .fallback { display: none; padding: 16px; line-height: 1.5; color: #52685b; }
    .load-failed iframe, .minimized iframe, .minimized .fallback { display: none; }
    .load-failed:not(.minimized) .fallback { display: block; }
    @media (prefers-reduced-motion: no-preference) {
      .panel { animation: appear 180ms ease-out; }
      @keyframes appear { from { opacity: 0; transform: translateY(5px); } }
    }
  `;
  const panel = document.createElement('section');
  panel.className = `panel${minimized ? ' minimized' : ''}`;
  panel.setAttribute('aria-label', config.title);
  const iframe = document.createElement('iframe');
  iframe.src = browser.runtime.getURL(config.iframePath);
  iframe.title = config.title;
  const toggle = document.createElement('button');

  function syncVisibility() {
    iframe.contentWindow?.postMessage(
      { type: 'mewnich:widget-visibility', visible: visible && !minimized },
      '*',
    );
  }
  function renderToggle() {
    toggle.textContent = minimized ? 'Play' : '−';
    toggle.title = `${minimized ? 'Expand' : 'Minimize'} ${config.title}`;
    toggle.setAttribute('aria-label', toggle.title);
    toggle.setAttribute('aria-expanded', String(!minimized));
  }
  const close = document.createElement('button');
  close.type = 'button';
  close.className = `close${config.collapsible ? '' : ' floating-close'}`;
  close.textContent = '×';
  close.title = `Close ${config.title}`;
  close.setAttribute('aria-label', close.title);
  close.addEventListener('click', onDismiss);

  if (config.collapsible) {
    const toolbar = document.createElement('div');
    toolbar.className = 'toolbar';
    const title = document.createElement('span');
    title.className = 'title';
    title.textContent = 'Cat Runner';
    toggle.type = 'button';
    renderToggle();
    toggle.addEventListener('click', () => {
      minimized = !minimized;
      panel.classList.toggle('minimized', minimized);
      renderToggle();
      syncVisibility();
      onResize();
    });
    toolbar.append(title, toggle, close);
    panel.append(toolbar);
  } else panel.append(close);

  const fallback = document.createElement('div');
  fallback.className = 'fallback';
  fallback.textContent = `${config.title} could not load on this page.`;
  let readyTimer: number | undefined = window.setTimeout(
    () => panel.classList.add('load-failed'),
    4000,
  );
  function handleMessage(event: MessageEvent) {
    if (
      event.source !== iframe.contentWindow ||
      event.data?.type !== config.readyMessageType
    )
      return;
    window.clearTimeout(readyTimer);
    readyTimer = undefined;
    panel.classList.remove('load-failed');
    syncVisibility();
    window.removeEventListener('message', handleMessage);
  }
  window.addEventListener('message', handleMessage);
  panel.append(iframe, fallback);
  shadow.append(style, panel);
  (document.body ?? document.documentElement).append(host);

  return {
    host,
    get height() {
      return config.collapsible
        ? minimized
          ? 38
          : config.height + 38
        : config.height + 2;
    },
    setBottom(bottom: number) {
      const value = `${bottom}px`;
      if (host.style.bottom !== value) host.style.bottom = value;
    },
    setVisible(next: boolean) {
      if (visible === next) return;
      visible = next;
      host.hidden = !visible;
      syncVisibility();
    },
    destroy() {
      window.clearTimeout(readyTimer);
      window.removeEventListener('message', handleMessage);
      host.remove();
    },
  };
}

interface WidgetState {
  enabled: boolean;
  visiblePassages: number;
  showGame: boolean;
  showNews: boolean;
}

export function createPageWidgets(document: Document) {
  let game: ReturnType<typeof createDockWidget> | undefined;
  let news: ReturnType<typeof createDockWidget> | undefined;
  let gameDismissed = false;
  let newsDismissed = false;
  let wasEnabled = false;
  let visible = false;
  function arrange() {
    // Opening the game takes priority when two cards cannot fit vertically.
    const fits =
      !game ||
      game.host.hidden ||
      !news ||
      game.height + news.height + 44 <= document.defaultView!.innerHeight;
    news?.setVisible(visible && fits);
    news?.setBottom(game && !game.host.hidden ? 28 + game.height : 16);
  }
  document.defaultView!.addEventListener('resize', arrange);
  return {
    update({ enabled, visiblePassages, showGame, showNews }: WidgetState) {
      if (enabled !== wasEnabled) {
        gameDismissed = newsDismissed = false;
        wasEnabled = enabled;
      }
      if (!enabled || !showGame) {
        game?.destroy();
        game = undefined;
      }
      if (!enabled || !showNews) {
        news?.destroy();
        news = undefined;
      }
      if (!showGame) gameDismissed = false;
      if (!showNews) newsDismissed = false;
      visible = enabled && visiblePassages > 0;
      if (visible && showGame && !gameDismissed && !game?.host.isConnected) {
        game?.destroy();
        game = createDockWidget(
          document,
          {
            hostAttribute: 'data-mewnich-runner-host',
            title: 'Munich Cat Runner',
            iframePath: '/cat-runner.html',
            readyMessageType: 'mewnich-cat-runner-ready',
            width: 440,
            height: 204,
            collapsible: true,
          },
          () => {
            gameDismissed = true;
            game?.destroy();
            game = undefined;
            arrange();
          },
          arrange,
        );
      }
      if (visible && showNews && !newsDismissed && !news?.host.isConnected) {
        news?.destroy();
        news = createDockWidget(
          document,
          {
            hostAttribute: 'data-mewnich-good-news-host',
            title: 'Homer Good News',
            iframePath: '/good-news.html',
            readyMessageType: 'mewnich-good-news-ready',
            width: 396,
            height: 210,
          },
          () => {
            newsDismissed = true;
            news?.destroy();
            news = undefined;
          },
          arrange,
        );
      }
      game?.setVisible(visible);
      arrange();
    },
    dispose() {
      document.defaultView!.removeEventListener('resize', arrange);
      game?.destroy();
      news?.destroy();
      game = news = undefined;
    },
  };
}
