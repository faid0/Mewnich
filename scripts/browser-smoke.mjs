import assert from 'node:assert/strict';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { createDemoServer } from './serve-demo.mjs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const root = fileURLToPath(new URL('../', import.meta.url));
const server = createDemoServer();
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const searchFixtureUrl =
  'https://www.google.com/search?q=mewnich-layout-fixture&hl=de';
const profile = await mkdtemp(join(tmpdir(), 'mewnich-browser-test-'));
const extension = resolve(root, '.output/chrome-mv3');
let context;

try {
  context = await chromium.launchPersistentContext(profile, {
    executablePath: process.env.CHROMIUM_PATH || chromium.executablePath(),
    headless: true,
    args: [
      `--disable-extensions-except=${extension}`,
      `--load-extension=${extension}`,
    ],
  });
  const errors = [];
  const externalRequests = [];
  context.on('request', (request) => {
    if (
      /^https?:/u.test(request.url()) &&
      !request.url().startsWith(`${origin}/`) &&
      request.url() !== searchFixtureUrl
    )
      externalRequests.push(request.url());
  });
  const worker =
    context.serviceWorkers()[0] ??
    (await context.waitForEvent('serviceworker'));
  const extensionId = new URL(worker.url()).host;
  // Feed requests stay entirely inside this test. Model asset fetches still
  // use the real extension origin and the real bundled WASM runtime.
  await worker.evaluate(() => {
    const originalFetch = globalThis.fetch;
    globalThis.__mewnichFeedRequests = [];
    globalThis.__mewnichFeedsOffline = false;
    globalThis.__mewnichDailyPool = false;
    globalThis.__mewnichExtraStories = 0;
    globalThis.__mewnichSmallRegionalPool = false;
    const munichFeeds = new Set([
      'https://rss.sueddeutsche.de/rss/Muenchen',
      'https://www.abendzeitung-muenchen.de/storage/rss/rss/muenchen-news-abendzeitung.xml',
      'https://www.tz.de/muenchen/rssfeed.rdf',
      'https://www.merkur.de/lokales/muenchen/rssfeed.rdf',
      ...Array.from(
        { length: 5 },
        (_, page) =>
          `https://ru.muenchen.de/suche?types%5B0%5D=3&format=rss&offset=${page * 20}`,
      ),
    ]);
    const bayernFeeds = new Set([
      'https://www.merkur.de/bayern/rssfeed.rdf',
      'https://www.tz.de/bayern/rssfeed.rdf',
      'https://feeds.br24.de/rss/nachrichten',
    ]);
    globalThis.fetch = async (input, options) => {
      const url =
        typeof input === 'string'
          ? input
          : input instanceof URL
            ? input.href
            : input.url;
      if (munichFeeds.has(url) || bayernFeeds.has(url)) {
        globalThis.__mewnichFeedRequests.push({
          url,
          credentials: options?.credentials,
          referrerPolicy: options?.referrerPolicy,
          body: options?.body,
        });
        if (globalThis.__mewnichFeedsOffline)
          throw new Error('Test feed offline');
        if (globalThis.__mewnichSmallRegionalPool) {
          const items = munichFeeds.has(url)
            ? '<item><title>Ein neuer Gemeinschaftsgarten in München eröffnet</title><link>https://www.abendzeitung-muenchen.de/test-regional-only/</link><description>Ehrenamtliche pflanzen Blumen für die Nachbarschaft.</description></item>'
            : '<item><title>Neuer Naturpark in Bayern eröffnet</title><link>https://www.merkur.de/test-bayern-only/</link><description>Familien freuen sich über neue Wege.</description></item>';
          return new Response(
            `<rss><channel>${items}
            <item><title>Neuer Solarpark in Kopenhagen eröffnet</title><link>https://www.merkur.de/test-copenhagen/</link></item>
            <item><title>Neuer Gemeinschaftsgarten in Berlin eröffnet</title><link>https://www.merkur.de/test-berlin/</link></item>
          </channel></rss>`,
            {
              headers: { 'Content-Type': 'application/rss+xml' },
            },
          );
        }
        if (globalThis.__mewnichDailyPool) {
          const munich = munichFeeds.has(url);
          const items = Array.from(
            { length: munich ? 6 + globalThis.__mewnichExtraStories : 24 },
            (_, index) => {
              const place = munich ? 'München' : 'Bayern';
              const slug = `${munich ? 'munich' : 'bayern'}-${index}`;
              return `<item><title>Neuer Naturpark in ${place} eröffnet: ${index}</title><link>https://www.merkur.de/${slug}</link><description>Familien feiern gemeinsam mit dem Ehrenamt.</description></item>`;
            },
          ).join('');
          return new Response(`<rss><channel>${items}</channel></rss>`, {
            headers: { 'Content-Type': 'application/rss+xml' },
          });
        }
        const sourceIndex = [...munichFeeds].indexOf(url);
        const pairs = Array.from({ length: 12 }, (_, index) => {
          const suffix = `${sourceIndex}-${index}`;
          return `<item><title>Gemeinschaftsgarten eröffnet: Ehrenamtliche pflanzen Blumen ${suffix}</title><link>https://www.abendzeitung-muenchen.de/garden-${suffix}/</link><description>Ehrenamtliche feiern ihren neuen Garten in der Nachbarschaft in München.</description></item>
          <item><title>Solarpark eröffnet: Saubere Energie versorgt Familien und bringt eine bessere Zukunft für das Dorf ${suffix}</title><link>https://www.abendzeitung-muenchen.de/solar-${suffix}/</link><description>Familien feiern gemeinsam das neue Energieprojekt in München.</description></item>`;
        }).join('');
        const rss = munichFeeds.has(url)
          ? `<rss><channel><item><title>Großeinsatz in München: Drogen, Prostitution und Potenzhonig</title><link>https://www.abendzeitung-muenchen.de/test-police/</link><description>Polizei und Zoll kontrollieren Läden im Bahnhofsviertel.</description></item>${pairs}<item><title>Schwerer Unfall in München</title><link>https://www.abendzeitung-muenchen.de/test-harm/</link><description>Drei Menschen verletzt.</description></item></channel></rss>`
          : '<rss><channel></channel></rss>';
        return new Response(rss, {
          headers: { 'Content-Type': 'application/rss+xml' },
        });
      }
      return originalFetch(input, options);
    };
  });
  const page = await context.newPage();
  page.on('pageerror', (error) => errors.push(error.message));
  const waitForNewStory = (frame, previousUrl) =>
    frame.locator('#story-link').evaluate(async (link, previousUrl) => {
      const deadline = performance.now() + 10_000;
      while (performance.now() < deadline) {
        if (
          link.hasAttribute('href') &&
          link.getAttribute('href') !== previousUrl &&
          !document.querySelector('.scene').hasAttribute('aria-busy')
        )
          return;
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      throw new Error('No new story rendered.');
    }, previousUrl);
  const advanceStory = async (frame) => {
    const previous = await frame.locator('#story-link').getAttribute('href');
    await frame.locator('#next-btn').click();
    await waitForNewStory(frame, previous);
  };
  await page.goto(origin);

  const getSnapshot = () =>
    worker.evaluate(async () => {
      const [tab] = await chrome.tabs.query({
        active: true,
        currentWindow: true,
      });
      return chrome.tabs.sendMessage(tab.id, { type: 'mewnich:get-detection' });
    });
  await assert.doesNotReject(async () => {
    for (let attempt = 0; attempt < 50; attempt++) {
      try {
        const snapshot = await getSnapshot();
        if (snapshot.enabled && snapshot.scannedPassages && !snapshot.scanning)
          return;
      } catch {}
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error('The extension did not finish scanning the fixture.');
  });
  const initial = await getSnapshot();
  assert.equal(initial.flaggedPassages, 3);
  assert.equal(initial.reviewPassages, 2);
  assert.equal(await page.locator('img').count(), 0);
  await page.locator('[data-mewnich-runner-host]').waitFor();
  await page
    .frameLocator('[data-mewnich-good-news-host] iframe')
    .locator('#story-link[href]')
    .waitFor();
  assert.equal((await getSnapshot()).replacedImages, 0);
  assert.equal(await page.locator('[data-mewnich-widget]').count(), 2);

  const popup = await context.newPage();
  await popup.setViewportSize({ width: 360, height: 600 });
  popup.on('pageerror', (error) => errors.push(error.message));
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  // Popup controls query the active web tab. evaluate() clicks preserve it.
  await page.bringToFront();
  const expectCount = (count) =>
    popup.waitForFunction(
      (expected) =>
        document
          .querySelector('#detection-summary')
          .textContent.startsWith(`${expected} flagged passage`),
      count,
    );
  await expectCount(3);
  assert.equal(await popup.locator('#preferences').getAttribute('open'), null);
  assert.equal(
    await popup.locator('#findings-section').getAttribute('open'),
    null,
  );
  assert.ok(
    await popup.locator('body').evaluate((body) => body.scrollHeight < 500),
  );
  assert.equal(await popup.locator('#replace-images').isChecked(), false);
  assert.equal(await popup.locator('#replace-images').isVisible(), false);
  assert.equal(
    await popup
      .locator('#replace-images')
      .evaluate((input) => input.closest('details').id),
    'preferences',
  );
  assert.equal(await popup.locator('#results li').count(), 3);
  assert.equal(await popup.locator('#reviews li').count(), 2);
  assert.equal(await popup.locator('#result-limit').isVisible(), false);
  await popup.evaluate(() => {
    document.querySelector('#findings-section').open = true;
    document.querySelector('#review-section').open = true;
  });
  assert.match(await popup.locator('#reviews').innerText(), /Mixed context/u);
  assert.match(
    await popup.locator('#reviews').innerText(),
    /Uncertain context/u,
  );

  await popup.evaluate(() => document.querySelector('#highlight').click());
  await page.waitForFunction(
    () => document.querySelectorAll('[data-mewnich-distressing]').length === 6,
  );
  assert.equal(
    await page
      .locator('[data-mewnich-distressing]')
      .first()
      .evaluate((element) => getComputedStyle(element).outlineStyle),
    'solid',
  );
  // Sites can clone a marked element. Its benign replacement must not inherit a highlight.
  await page.evaluate(() => {
    const clone = document.querySelectorAll('article')[1].cloneNode(true);
    clone.id = 'cloned-story';
    clone.querySelector('h2').textContent = 'A new community garden opens';
    document.body.append(clone);
  });
  await page.waitForFunction(
    () => !document.querySelector('#cloned-story [data-mewnich-distressing]'),
  );
  assert.equal((await getSnapshot()).flaggedPassages, 3);

  await page.locator('#add-story').click();
  await page.waitForFunction(
    () => document.querySelectorAll('[data-mewnich-distressing]').length === 7,
  );
  await expectCount(4);

  await popup.evaluate(() => document.querySelector('#enabled').click());
  await page.waitForFunction(
    () => document.querySelectorAll('[data-mewnich-distressing]').length === 0,
  );
  await popup.waitForFunction(
    () =>
      document.querySelector('#detection-summary').textContent ===
      'Detection is paused.',
  );
  assert.equal((await getSnapshot()).scannedPassages, 0);

  await popup.evaluate(() => document.querySelector('#enabled').click());
  await expectCount(4);
  assert.equal(await page.locator('[data-mewnich-distressing]').count(), 0);
  await popup.evaluate(() => document.querySelector('#highlight').click());
  await page.waitForFunction(
    () => document.querySelectorAll('[data-mewnich-distressing]').length === 7,
  );
  await page.locator('#live p').evaluate((element) => element.remove());
  await page.waitForFunction(
    () => document.querySelectorAll('[data-mewnich-distressing]').length === 6,
  );
  await expectCount(3);
  await popup.evaluate(() => document.querySelector('#rescan').click());
  await expectCount(3);

  // This wording has no matching distress keyword in the rules. The learned
  // classifier must still flag it, including in German.
  await page.evaluate(() => {
    const paragraph = document.createElement('p');
    paragraph.id = 'semantic-case';
    paragraph.lang = 'de';
    paragraph.textContent =
      'Ein Reisebus stürzte von einer Brücke; niemand hat überlebt.';
    document.body.append(paragraph);
  });
  const chooseMode = (mode) =>
    popup.evaluate((value) => {
      const select = document.querySelector('#detector-mode');
      select.value = value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    }, mode);
  async function waitForMode(mode) {
    for (let attempt = 0; attempt < 150; attempt++) {
      const snapshot = await getSnapshot();
      if (snapshot.mode === mode && snapshot.error)
        throw new Error(snapshot.error);
      if (
        snapshot.mode === mode &&
        snapshot.enabled &&
        !snapshot.scanning &&
        snapshot.scannedPassages > 0
      )
        return snapshot;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error(`The ${mode} scan did not finish.`);
  }
  const modelStart = performance.now();
  await chooseMode('model');
  const modelSnapshot = await waitForMode('model');
  await page.waitForFunction(() =>
    document
      .querySelector('#semantic-case')
      .hasAttribute('data-mewnich-distressing'),
  );
  assert.ok(
    modelSnapshot.results.some((passage) => passage.text.includes('Reisebus')),
  );
  console.log(
    `Model page scan: ${(performance.now() - modelStart).toFixed(0)} ms; ${modelSnapshot.flaggedPassages} flags, ${modelSnapshot.reviewPassages} reviews.`,
  );

  const modelReport = JSON.parse(
    await readFile(
      new URL('../evaluation/model-report.json', import.meta.url),
      'utf8',
    ),
  );
  const cnn = modelReport.results.filter((row) => row.id.startsWith('cnn-'));
  const reply = await popup.evaluate(
    (inputs) =>
      chrome.runtime.sendMessage({ type: 'mewnich:model-classify', inputs }),
    cnn.map(({ text, language }) => ({ text, language })),
  );
  assert.deepEqual(
    reply.assessments.map((assessment) => assessment.decision),
    cnn.map((row) => row.model.decision),
  );

  await popup.evaluate(() => document.querySelector('#enabled').click());
  await page.waitForFunction(
    () => document.querySelectorAll('[data-mewnich-distressing]').length === 0,
  );
  await popup.waitForFunction(
    () =>
      document.querySelector('#detection-summary').textContent ===
      'Detection is paused.',
  );
  await popup.evaluate(() => document.querySelector('#enabled').click());
  await waitForMode('model');
  await popup.waitForFunction(
    () => document.querySelector('#highlight').disabled === false,
  );
  await popup.evaluate(() => document.querySelector('#highlight').click());
  await page.waitForFunction(() =>
    document
      .querySelector('#semantic-case')
      .hasAttribute('data-mewnich-distressing'),
  );

  await chooseMode('rules');
  await waitForMode('rules');
  await expectCount(3);
  assert.equal(
    await page.locator('#semantic-case[data-mewnich-distressing]').count(),
    0,
  );

  // The image fixture uses real classifier decisions, including a responsive
  // picture, recovery, German harm, and an unconfirmed report.
  await page.goto(`${origin}/images`);
  await page.bringToFront();
  await waitForMode('rules');
  assert.equal((await getSnapshot()).flaggedPassages, 2);
  assert.equal((await getSnapshot()).replacedImages, 0);
  assert.equal(
    await page.locator('#negative img').getAttribute('src'),
    '/photo.svg?original',
  );
  await popup.evaluate(() => {
    document.querySelector('#preferences').open = true;
  });
  assert.equal(await popup.locator('#replace-images').isVisible(), true);
  await popup.evaluate(() => document.querySelector('#replace-images').click());
  await page.waitForFunction(() =>
    document
      .querySelector('#negative img')
      .getAttribute('src')
      .includes('/replacements/'),
  );
  await page.waitForFunction(() => {
    const image = document.querySelector('#negative img');
    return image.complete && image.naturalWidth > 0;
  });
  await expectCount(2);
  assert.equal((await getSnapshot()).replacedImages, 2);
  assert.equal(
    await page.locator('#negative source').getAttribute('srcset'),
    null,
  );
  assert.equal(
    await page.locator('#recovery img').getAttribute('src'),
    '/photo.svg?recovery',
  );
  assert.equal(
    await page.locator('#uncertain img').getAttribute('src'),
    '/photo.svg?uncertain',
  );
  assert.equal((await getSnapshot()).highlights, false);
  const selectedPhoto = await page.locator('#negative img').getAttribute('src');
  // News sites hydrate audio/video players after the first scan. Their own
  // headings and hidden menus must not make an article lose its replacement.
  await page.evaluate(() => {
    const player = document.createElement('div');
    player.className = 'player';
    player.hidden = true;
    player.innerHTML =
      '<div role="heading">Audio preview</div><h3>Playback settings</h3>';
    document.querySelector('#negative').append(player);
  });
  await page.waitForFunction(() =>
    document
      .querySelector('#negative img')
      .getAttribute('src')
      .includes('/replacements/'),
  );
  assert.equal(
    await page.locator('#negative img').getAttribute('src'),
    selectedPhoto,
  );
  assert.notEqual(
    selectedPhoto,
    await page.locator('#german img').getAttribute('src'),
  );
  await popup.evaluate(() => document.querySelector('#rescan').click());
  await expectCount(2);
  assert.equal(
    await page.locator('#negative img').getAttribute('src'),
    selectedPhoto,
  );

  await page.evaluate(() => {
    document
      .querySelector('#negative img')
      .setAttribute('src', '/photo.svg?lazy');
    document
      .querySelector('#negative source')
      .setAttribute('srcset', '/photo.svg?lazy-responsive');
  });
  await page.waitForFunction(() =>
    document
      .querySelector('#negative img')
      .getAttribute('src')
      .includes('/replacements/'),
  );
  await popup.evaluate(() => document.querySelector('#enabled').click());
  await page.waitForFunction(
    () =>
      document.querySelector('#negative img').getAttribute('src') ===
      '/photo.svg?lazy',
  );
  assert.equal(
    await page.locator('#negative source').getAttribute('srcset'),
    '/photo.svg?lazy-responsive',
  );
  assert.equal(await page.locator('[data-mewnich-widget]').count(), 0);
  const feedCount = await worker.evaluate(
    () => globalThis.__mewnichFeedRequests.length,
  );
  const paused = await popup.evaluate(() =>
    chrome.runtime.sendMessage({
      type: 'mewnich:get-good-news',
      forceRefresh: true,
    }),
  );
  assert.equal(paused.stories.length, 0);
  assert.equal(
    await worker.evaluate(() => globalThis.__mewnichFeedRequests.length),
    feedCount,
  );

  await popup.evaluate(() => document.querySelector('#enabled').click());
  await expectCount(2);
  await page.locator('[data-mewnich-runner-host]').waitFor();
  const gameHost = page.locator('[data-mewnich-runner-host]');
  assert.equal(await gameHost.locator('iframe').isVisible(), false);
  await gameHost
    .getByRole('button', { name: 'Expand Munich Cat Runner' })
    .click();
  assert.equal(
    await page
      .frameLocator('[data-mewnich-runner-host] iframe')
      .locator('#sound-toggle')
      .getAttribute('aria-pressed'),
    'false',
  );
  await gameHost
    .getByRole('button', { name: 'Minimize Munich Cat Runner' })
    .click();
  assert.equal(await gameHost.locator('iframe').isVisible(), false);
  await gameHost
    .getByRole('button', { name: 'Expand Munich Cat Runner' })
    .click();
  assert.equal(await gameHost.locator('iframe').isVisible(), true);
  const gameFrame = page.frameLocator('[data-mewnich-runner-host] iframe');
  await gameFrame.locator('#runner-canvas').evaluate((canvas) => {
    const context = canvas.getContext('2d');
    const original = context.fillText;
    context.fillText = function (text, x, y, ...rest) {
      if (y > 140 && x > 100 && x < 350)
        globalThis.__labelSize =
          (Number.parseFloat(this.font.match(/[\d.]+px/u)?.[0]) *
            canvas.clientWidth) /
          440;
      return original.call(this, text, x, y, ...rest);
    };
  });
  await gameFrame.locator('#runner-canvas').dispatchEvent('pointerdown');
  await gameFrame.locator('body').evaluate(
    () =>
      new Promise((resolve, reject) => {
        const timer = setInterval(() => {
          if (!globalThis.__labelSize) return;
          clearInterval(timer);
          clearTimeout(timeout);
          resolve();
        }, 50);
        const timeout = setTimeout(() => {
          clearInterval(timer);
          reject(new Error('No obstacle label drawn.'));
        }, 5000);
      }),
  );
  assert.ok(
    await gameFrame
      .locator('body')
      .evaluate(() => globalThis.__labelSize >= 10.9),
  );
  if (process.env.PAGE_SCREENSHOT_PATH)
    await page.screenshot({ path: process.env.PAGE_SCREENSHOT_PATH });
  await page
    .frameLocator('[data-mewnich-runner-host] iframe')
    .locator('body')
    .evaluate(() => {
      globalThis.__mewnichSession = 'preserved';
    });

  // Reproduce sites that update hover classes, pointer styles, and decorations.
  // These must not hide widgets, finish Homer's text, or rewrite highlights/images.
  await page.locator('#negative h2').scrollIntoViewIfNeeded();
  await popup.evaluate(() => document.querySelector('#highlight').click());
  await page.waitForFunction(() =>
    document.querySelector('#negative h2[data-mewnich-distressing]'),
  );
  for (const host of ['runner', 'good-news'])
    await page
      .frameLocator(`[data-mewnich-${host}-host] iframe`)
      .locator('body')
      .evaluate(() => {
        globalThis.__hiddenByHover = false;
        addEventListener('message', (event) => {
          if (
            event.data?.type === 'mewnich:widget-visibility' &&
            !event.data.visible
          )
            globalThis.__hiddenByHover = true;
        });
      });
  await page.evaluate(() => {
    globalThis.__hoverMoves = 0;
    globalThis.__hoverRewrites = 0;
    const observer = new MutationObserver((records) => {
      globalThis.__hoverRewrites += records.length;
    });
    observer.observe(document.querySelector('#negative'), {
      subtree: true,
      attributes: true,
      attributeFilter: ['data-mewnich-distressing', 'src'],
    });
    const article = document.querySelector('#negative');
    const decoration = document.createElement('span');
    const hover = () => {
      article.classList.toggle('hovered');
      article.style.setProperty('--pointer-x', ++globalThis.__hoverMoves);
      if (decoration.isConnected) decoration.remove();
      else article.append(decoration);
    };
    article.addEventListener('pointermove', hover);
    globalThis.__cleanupHover = () => {
      article.removeEventListener('pointermove', hover);
      observer.disconnect();
      decoration.remove();
    };
  });
  const headlineBox = await page.locator('#negative h2').boundingBox();
  for (let step = 0; step < 4; step++) {
    await page.mouse.move(headlineBox.x + 10 + step * 20, headlineBox.y + 10);
    await getSnapshot();
  }
  await new Promise((resolve) => setTimeout(resolve, 650));
  assert.ok(await page.evaluate(() => globalThis.__hoverMoves >= 4));
  assert.equal(await page.evaluate(() => globalThis.__hoverRewrites), 0);
  for (const host of ['runner', 'good-news'])
    assert.equal(
      await page
        .frameLocator(`[data-mewnich-${host}-host] iframe`)
        .locator('body')
        .evaluate(() => globalThis.__hiddenByHover),
      false,
    );
  await page.evaluate(() => globalThis.__cleanupHover());
  await popup.evaluate(() => document.querySelector('#highlight').click());

  // Image replacement is independent of detection and the existing widget frames.
  await popup.evaluate(() => document.querySelector('#replace-images').click());
  await page.waitForFunction(
    () =>
      document.querySelector('#negative img').getAttribute('src') ===
      '/photo.svg?lazy',
  );
  assert.equal((await getSnapshot()).flaggedPassages, 2);
  assert.equal((await getSnapshot()).replacedImages, 0);
  assert.equal(
    await gameFrame.locator('body').evaluate(() => globalThis.__mewnichSession),
    'preserved',
  );
  await popup.reload();
  await page.bringToFront();
  await expectCount(2);
  assert.equal(await popup.locator('#replace-images').isChecked(), false);
  await popup.evaluate(() => document.querySelector('#replace-images').click());
  await page.waitForFunction(() =>
    document
      .querySelector('#negative img')
      .getAttribute('src')
      .includes('/replacements/'),
  );
  assert.equal(
    await page.locator('#negative img').getAttribute('src'),
    selectedPhoto,
  );
  await page.evaluate(() =>
    document.querySelector('#calm').scrollIntoView({ block: 'start' }),
  );
  await page.waitForFunction(() =>
    [...document.querySelectorAll('[data-mewnich-widget]')].every(
      (host) => host.hidden,
    ),
  );
  assert.equal((await getSnapshot()).flaggedPassages, 2);
  assert.equal((await getSnapshot()).replacedImages, 2);
  await page.evaluate(() =>
    document.querySelector('#negative h2').scrollIntoView({ block: 'center' }),
  );
  await gameHost.waitFor();
  assert.equal(
    await page
      .frameLocator('[data-mewnich-runner-host] iframe')
      .locator('body')
      .evaluate(() => globalThis.__mewnichSession),
    'preserved',
  );
  assert.equal(await gameHost.locator('iframe').isVisible(), true);
  assert.equal(
    await page.locator('#negative img').getAttribute('src'),
    selectedPhoto,
  );
  await page.setViewportSize({ width: 390, height: 480 });
  await page.evaluate(() =>
    document.querySelector('#negative h2').scrollIntoView({ block: 'center' }),
  );
  await gameHost.waitFor();
  await page
    .locator('[data-mewnich-good-news-host]')
    .waitFor({ state: 'hidden' });
  assert.equal(await gameHost.locator('iframe').isVisible(), true);
  assert.ok((await gameHost.boundingBox()).width <= 358);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.locator('[data-mewnich-good-news-host]').waitFor();
  await popup.evaluate(() => document.querySelector('#show-mini-game').click());
  await page.waitForFunction(
    () => !document.querySelector('[data-mewnich-runner-host]'),
  );
  const newsFrame = page.frameLocator('[data-mewnich-good-news-host] iframe');
  await newsFrame.locator('.homer-avatar').evaluate((image) => image.decode());
  // Use a long headline to check wrapping while both paragraphs animate.
  for (let attempt = 0; attempt < 20; attempt++) {
    await advanceStory(newsFrame);
    if (
      (await newsFrame.locator('#story-link').textContent()).startsWith(
        'Solarpark',
      )
    )
      break;
  }
  const animated = await newsFrame.locator('#story-link').evaluate((link) => {
    return {
      title: link.textContent,
      url: link.getAttribute('href'),
      accessibleTitle: link.getAttribute('aria-label'),
      visibleWords: link.querySelectorAll('.is-visible').length,
      headlineWords: link.querySelectorAll('.story-word').length,
      summaryWords: document.querySelectorAll('#story-summary .story-word')
        .length,
      visibleSummaryWords: document.querySelectorAll(
        '#story-summary .is-visible',
      ).length,
      totalWords: document.querySelectorAll('.story-word').length,
      height: link.getBoundingClientRect().height,
      talking: document
        .querySelector('.scene')
        .classList.contains('is-talking'),
    };
  });
  assert.equal(animated.talking, true);
  assert.equal(animated.title, animated.accessibleTitle);
  assert.ok(
    animated.visibleWords > 0 && animated.visibleWords < animated.totalWords,
  );
  assert.equal(animated.visibleSummaryWords, 0);
  await newsFrame
    .locator('#story-summary .story-word.is-visible')
    .first()
    .waitFor();
  const revealingSummary = await newsFrame
    .locator('#story-summary')
    .evaluate((summary) => ({
      visible: summary.querySelectorAll('.is-visible').length,
      headline: document.querySelectorAll('#story-link .is-visible').length,
      talking: document
        .querySelector('.scene')
        .classList.contains('is-talking'),
    }));
  assert.ok(
    revealingSummary.visible > 0 &&
      revealingSummary.visible < animated.summaryWords,
  );
  assert.equal(revealingSummary.headline, animated.headlineWords);
  assert.equal(revealingSummary.talking, true);
  await newsFrame.locator('.scene:not(.is-talking)').waitFor();
  assert.equal(
    await newsFrame
      .locator('#story-link')
      .evaluate((link) => link.getBoundingClientRect().height),
    animated.height,
  );
  const feedCountBeforeReturning = await worker.evaluate(
    () => globalThis.__mewnichFeedRequests.length,
  );
  await page.evaluate(() => document.querySelector('#calm').scrollIntoView());
  await page
    .locator('[data-mewnich-good-news-host]')
    .waitFor({ state: 'hidden' });
  await page.evaluate(() =>
    document.querySelector('#negative h2').scrollIntoView({ block: 'center' }),
  );
  await page.locator('[data-mewnich-good-news-host]').waitFor();
  await waitForNewStory(newsFrame, animated.url);
  const returned = await newsFrame.locator('#story-link').evaluate((link) => ({
    title: link.textContent,
    url: link.getAttribute('href'),
    visible: document.querySelectorAll('.story-word.is-visible').length,
    total: document.querySelectorAll('.story-word').length,
    talking: document.querySelector('.scene').classList.contains('is-talking'),
  }));
  assert.notEqual(returned.title, animated.title);
  assert.equal(returned.talking, true);
  assert.ok(returned.visible > 0 && returned.visible < returned.total);
  // A repeated "visible" message must not select yet another story or restart it.
  await page.evaluate(() => {
    const frame = document
      .querySelector('[data-mewnich-good-news-host]')
      .shadowRoot.querySelector('iframe');
    frame.contentWindow.postMessage(
      { type: 'mewnich:widget-visibility', visible: true },
      '*',
    );
    frame.contentWindow.postMessage(
      { type: 'mewnich:widget-visibility', visible: true },
      '*',
    );
  });
  assert.equal(
    await newsFrame.locator('#story-link').textContent(),
    returned.title,
  );
  assert.ok(
    (await newsFrame.locator('.story-word.is-visible').count()) >=
      returned.visible,
  );
  // Returning during an unfinished reveal also switches stories and starts again.
  await page.evaluate(() => document.querySelector('#calm').scrollIntoView());
  await page
    .locator('[data-mewnich-good-news-host]')
    .waitFor({ state: 'hidden' });
  await page.evaluate(() =>
    document.querySelector('#negative h2').scrollIntoView({ block: 'center' }),
  );
  await page.locator('[data-mewnich-good-news-host]').waitFor();
  await waitForNewStory(newsFrame, returned.url);
  const resumedTitle = await newsFrame.locator('#story-link').textContent();
  const resumedWords = await newsFrame.locator('.story-word').count();
  const resumedHeight = await newsFrame
    .locator('#story-link')
    .evaluate((link) => link.getBoundingClientRect().height);
  assert.notEqual(resumedTitle, animated.title);
  assert.ok(
    (await newsFrame.locator('.story-word.is-visible').count()) < resumedWords,
  );
  assert.ok(
    (await worker.evaluate(() => globalThis.__mewnichFeedRequests.length)) >=
      feedCountBeforeReturning,
  );
  await newsFrame.locator('#character').click();
  assert.equal(
    await newsFrame.locator('#story-link').textContent(),
    resumedTitle,
  );
  assert.equal(
    await newsFrame.locator('.story-word.is-visible').count(),
    resumedWords,
  );
  assert.equal(
    await newsFrame
      .locator('#story-link')
      .evaluate((link) => link.getBoundingClientRect().height),
    resumedHeight,
  );
  assert.ok(
    await newsFrame
      .locator('#story-summary')
      .evaluate(
        (element) =>
          Number.parseFloat(getComputedStyle(element).fontSize) >= 14,
      ),
  );
  await page.setViewportSize({ width: 320, height: 640 });
  await page.locator('[data-mewnich-good-news-host]').waitFor();
  const narrowCopy = await newsFrame.locator('.copy').evaluate((copy) => {
    const title = document.querySelector('#story-link');
    return {
      height: copy.clientHeight,
      overflowsHorizontally: copy.scrollWidth > copy.clientWidth + 1,
      titleSize: Number.parseFloat(getComputedStyle(title).fontSize),
      startsInside:
        title.getBoundingClientRect().top >=
        copy.getBoundingClientRect().top - 1,
    };
  });
  assert.ok(narrowCopy.height > 0 && narrowCopy.startsInside);
  assert.equal(narrowCopy.overflowsHorizontally, false);
  assert.ok(narrowCopy.titleSize >= 17);
  assert.ok(
    await newsFrame.locator('footer').evaluate((footer) => {
      const bounds = footer.getBoundingClientRect();
      const controls = [...footer.querySelectorAll('button,a')].map((control) =>
        control.getBoundingClientRect(),
      );
      return (
        controls.every(
          (rect) =>
            rect.left >= bounds.left &&
            rect.right <= bounds.right + 1 &&
            rect.top >= bounds.top &&
            rect.bottom <= bounds.bottom + 1,
        ) &&
        controls.every((a, index) =>
          controls
            .slice(index + 1)
            .every(
              (b) =>
                a.right <= b.left ||
                b.right <= a.left ||
                a.bottom <= b.top ||
                b.bottom <= a.top,
            ),
        )
      );
    }),
  );
  assert.ok(
    await newsFrame.locator('#read-more-link').evaluate((link) => {
      const rect = link.getBoundingClientRect();
      const footer = document.querySelector('footer').getBoundingClientRect();
      return rect.top >= footer.top && rect.bottom <= footer.bottom + 1;
    }),
  );
  if (process.env.NARROW_SCREENSHOT_PATH)
    await page
      .locator('[data-mewnich-good-news-host]')
      .screenshot({ path: process.env.NARROW_SCREENSHOT_PATH });
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await advanceStory(newsFrame);
  assert.equal(
    await newsFrame
      .locator('.scene')
      .evaluate((scene) => scene.classList.contains('is-talking')),
    false,
  );
  const beforeDocumentReturn = await newsFrame
    .locator('#story-link')
    .getAttribute('href');
  // Headless Chrome keeps background tabs visible. Simulate document events
  // arriving before the parent's messages: together they must advance once.
  await newsFrame.locator('body').evaluate(() => {
    Object.defineProperty(document, 'hidden', {
      configurable: true,
      value: true,
    });
    document.dispatchEvent(new Event('visibilitychange'));
    Object.defineProperty(document, 'hidden', {
      configurable: true,
      value: false,
    });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  assert.equal(
    await newsFrame.locator('#story-link').getAttribute('href'),
    beforeDocumentReturn,
  );
  await page.evaluate(() => {
    const frame = document
      .querySelector('[data-mewnich-good-news-host]')
      .shadowRoot.querySelector('iframe');
    frame.contentWindow.postMessage(
      { type: 'mewnich:widget-visibility', visible: false },
      '*',
    );
    frame.contentWindow.postMessage(
      { type: 'mewnich:widget-visibility', visible: true },
      '*',
    );
  });
  await waitForNewStory(newsFrame, beforeDocumentReturn);
  assert.equal(
    await newsFrame.locator('.story-word.is-visible').count(),
    await newsFrame.locator('.story-word').count(),
  );
  await newsFrame.locator('body').evaluate(() => {
    delete document.hidden;
  });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await worker.evaluate(() => {
    globalThis.__mewnichFeedsOffline = true;
  });
  await newsFrame.locator('#refresh-btn').click();
  await newsFrame
    .locator('#story-source')
    .filter({ hasText: 'Cached' })
    .waitFor();
  await worker.evaluate(() => chrome.storage.local.remove('goodNewsCache'));
  await newsFrame.locator('#refresh-btn').click();
  await newsFrame
    .locator('#story-link')
    .filter({ hasText: 'unavailable' })
    .waitFor();
  assert.equal(
    await newsFrame.locator('#story-link').getAttribute('href'),
    null,
  );
  await popup.evaluate(() => document.querySelector('#show-good-news').click());
  await page.waitForFunction(
    () => !document.querySelector('[data-mewnich-good-news-host]'),
  );
  assert.equal((await getSnapshot()).replacedImages, 2);

  // A fresh positive decision restores its image while another bad article
  // stays replaced. Image replacement does not depend on highlight controls.
  await page.evaluate(() => {
    document.querySelector('#negative h2').textContent =
      'Volunteers open a community garden';
  });
  await page.waitForFunction(
    () =>
      document.querySelector('#negative img').getAttribute('src') ===
      '/photo.svg?lazy',
  );
  await expectCount(1);
  assert.equal((await getSnapshot()).replacedImages, 1);
  const requests = await worker.evaluate(
    () => globalThis.__mewnichFeedRequests,
  );
  assert.ok(requests.length >= 4);
  assert.ok(
    requests.every(
      (request) =>
        request.credentials === 'omit' &&
        request.referrerPolicy === 'no-referrer' &&
        request.body === undefined,
    ),
  );
  console.log(
    'Image/widget checks passed: bundled photos, stable random choices, responsive restoration, viewport visibility, game preservation, Homer animation, reduced motion, toggles, cached/offline feeds, and paused requests.',
  );

  if (process.env.SCREENSHOT_PATH) {
    await popup.evaluate(() => {
      document.querySelector('#findings-section').open = false;
      document.querySelector('#preferences').open = false;
    });
    await popup.locator('body').screenshot({
      path: process.env.SCREENSHOT_PATH,
    });
  }

  // Google can challenge automated live browsers. Exercise its URL-specific
  // handling with authored result markup and no request to Google's servers.
  const searchHtml = (
    await readFile(
      new URL('../tests/fixtures/search.html', import.meta.url),
      'utf8',
    )
  ).replaceAll('src="/photo.svg', `src="${origin}/photo.svg`);
  await page.route(searchFixtureUrl, (route) =>
    route.fulfill({ contentType: 'text/html', body: searchHtml }),
  );
  await worker.evaluate(async () => {
    globalThis.__mewnichFeedsOffline = false;
    await chrome.storage.local.set({
      showGoodNews: true,
      showMiniGame: true,
      replaceImages: true,
    });
  });
  await page.goto(searchFixtureUrl);
  await page.bringToFront();
  await waitForMode('rules');
  await expectCount(2);
  assert.equal((await getSnapshot()).replacedImages, 2);
  await page.waitForFunction(
    () => document.querySelector('#harm-en .thumbnail').complete,
  );
  assert.ok(
    (await page.locator('#harm-en .thumbnail').getAttribute('src')).includes(
      '/replacements/',
    ),
  );
  assert.equal(
    await page.locator('.favicon').getAttribute('src'),
    `${origin}/photo.svg?favicon`,
  );
  assert.equal(
    await page.locator('#recovery-en img').getAttribute('src'),
    `${origin}/photo.svg?recovery-en`,
  );
  assert.equal(
    await page.locator('#recovery-de img').getAttribute('src'),
    `${origin}/photo.svg?recovery-de`,
  );
  await page.locator('[data-mewnich-good-news-host]').waitFor();
  await popup.evaluate(() => document.querySelector('#highlight').click());
  await page.locator('#harm-en h3[data-mewnich-distressing]').waitFor();
  assert.equal(
    await page.locator('aside[data-mewnich-distressing]').count(),
    0,
  );
  await page.evaluate(() => {
    const result = document.querySelector('#recovery-en').cloneNode(true);
    result.id = 'new-search-result';
    result.querySelector('h3').textContent =
      'A powerful earthquake strikes the coast';
    document.querySelector('#rso').append(result);
  });
  await expectCount(3);
  assert.equal((await getSnapshot()).replacedImages, 3);
  await worker.evaluate(() =>
    chrome.storage.local.set({ replaceImages: false }),
  );
  await page.waitForFunction(
    () =>
      ![...document.images].some((image) =>
        image.src.includes('/replacements/'),
      ),
  );
  assert.equal((await getSnapshot()).flaggedPassages, 3);
  console.log(
    'Search layout passed: English/German results, complete snippets, favicons untouched, queries excluded, new results detected, and optional photo restoration.',
  );

  // Start below the lazy-load threshold: no original image dimensions are
  // available when replacement begins. The site reserves space with padding.
  const imageCheckUrl = `${origin}/image-frame-check`;
  let originalLoads = 0;
  let releaseOriginal;
  const originalReady = new Promise((resolve) => {
    releaseOriginal = resolve;
  });
  await page.route(`${origin}/wide-original.svg`, async (route) => {
    originalLoads++;
    await originalReady;
    return route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="560"><rect width="1280" height="560" fill="#a8c8b0"/></svg>',
    });
  });
  await page.route(imageCheckUrl, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><html lang="en"><style>
        body { margin:16px; font:18px system-ui; }
        article { max-width:1024px; margin:300vh auto 32px; }
        picture { display:block; position:relative; padding-top:43.75%; }
        picture img { position:absolute; inset:0; width:100%; height:auto; }
        @media(max-width:600px) { picture { padding-top:75%; } }
      </style><header id="site-header" hidden style="position:sticky;top:0;height:80px;background:#122039;z-index:1000">Site navigation</header>
        <article id="frame-card"><a href="/should-not-navigate">
        <picture><source srcset="/wide-original.svg"><img loading="lazy" src="/wide-original.svg" alt="Original wide image"></picture>
        <h2>Three killed in a city centre shooting</h2></a></article>
        <article id="other-card"><img src="/photo.svg" width="300" height="160"><h2>A fatal crash closes the road</h2></article></html>`,
    }),
  );
  await worker.evaluate(() =>
    chrome.storage.local.set({ replaceImages: true }),
  );
  await page.goto(imageCheckUrl);
  await page.bringToFront();
  await expectCount(2);
  await page.waitForFunction(() =>
    document.querySelector('#frame-card img').src.includes('/replacements/'),
  );
  assert.equal(originalLoads, 0);
  assert.equal((await getSnapshot()).replacedImages, 2);
  for (const width of [1280, 390, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await page.locator('#frame-card img').scrollIntoViewIfNeeded();
    // Scrolling schedules lazy loading; decode() before that request starts can
    // reject even for a valid photo. Require a successfully loaded replacement.
    await page.waitForFunction(() => {
      const image = document.querySelector('#frame-card img');
      return (
        image.complete &&
        image.naturalWidth > 0 &&
        image.currentSrc.includes('/replacements/')
      );
    });
    const geometry = await page.locator('#frame-card').evaluate((card) => {
      const image = card.querySelector('img').getBoundingClientRect();
      const frame = card.querySelector('picture').getBoundingClientRect();
      const heading = card.querySelector('h2').getBoundingClientRect();
      return {
        width: Math.abs(image.width - frame.width),
        height: Math.abs(image.height - frame.height),
        overlaps: image.bottom > heading.top + 1,
      };
    });
    assert.ok(geometry.width < 1 && geometry.height < 1);
    assert.equal(geometry.overlaps, false);
  }
  const imageBadge = page.locator('[data-mewnich-image-control]').first();
  await imageBadge.waitFor();
  assert.equal(await imageBadge.locator('.cat').textContent(), '😺');
  const selectedReplacement = await page
    .locator('#frame-card img')
    .getAttribute('src');
  // A transparent media-player click layer must not hide the cat; site headers,
  // fixed overlays, and clipping must. Cover only the top edge to catch checks
  // that would otherwise miss partial overlap by testing just the center.
  await page.evaluate(() => {
    const player = document.createElement('div');
    player.id = 'transparent-player';
    player.style.cssText = 'position:absolute;inset:0';
    document.querySelector('#frame-card picture').append(player);
    document.querySelector('#site-header').hidden = false;
  });
  const positionImage = (top) =>
    page
      .locator('#frame-card img')
      .evaluate(
        (image, top) =>
          window.scrollBy(0, image.getBoundingClientRect().top - top),
        top,
      );
  await positionImage(60);
  await imageBadge.waitFor({ state: 'hidden' });
  await page.locator('#site-header').evaluate((header) => {
    header.style.transform = 'translateY(-100%)';
  });
  await imageBadge.waitFor();
  await page.locator('#site-header').evaluate((header) => {
    header.style.transform = '';
  });
  await imageBadge.waitFor({ state: 'hidden' });
  await positionImage(140);
  await imageBadge.waitFor();
  await page.evaluate(() => {
    const image = document
      .querySelector('#frame-card img')
      .getBoundingClientRect();
    const overlay = document.createElement('div');
    overlay.id = 'site-overlay';
    overlay.style.cssText = `position:fixed;left:${image.left}px;top:${image.top}px;width:80px;height:80px;background:#122039;z-index:2000`;
    document.body.append(overlay);
  });
  await imageBadge.waitFor({ state: 'hidden' });
  await page.locator('#site-overlay').evaluate((overlay) => overlay.remove());
  await imageBadge.waitFor();
  await page.locator('#frame-card picture').evaluate((frame) => {
    frame.style.clipPath = 'inset(80px 0 0)';
  });
  await imageBadge.waitFor({ state: 'hidden' });
  await page.locator('#frame-card picture').evaluate((frame) => {
    frame.style.clipPath = '';
  });
  await imageBadge.waitFor();
  assert.equal((await getSnapshot()).replacedImages, 2);
  assert.equal(await imageBadge.locator('.cat').textContent(), '😺');
  const imageBox = await page.locator('#frame-card img').boundingBox();
  const badgeBox = await imageBadge.locator('button').boundingBox();
  assert.ok(Math.abs(badgeBox.x - imageBox.x - 6) < 1);
  assert.ok(Math.abs(badgeBox.y - imageBox.y - 6) < 1);
  await imageBadge.getByRole('button', { name: 'Show original image' }).click();
  assert.equal(await imageBadge.locator('.cat').textContent(), '😿');
  assert.equal(
    await imageBadge
      .locator('button')
      .evaluate((button) => button === button.getRootNode().activeElement),
    true,
  );
  assert.equal(page.url(), imageCheckUrl);
  assert.equal(
    await page.locator('#frame-card img').getAttribute('src'),
    '/wide-original.svg',
  );
  assert.equal(
    await page.locator('#frame-card source').getAttribute('srcset'),
    '/wide-original.svg',
  );
  // The browser still paints the old cat while the original request is held.
  // It must stay inside its frame rather than expanding to its natural ratio.
  assert.equal(
    await page.locator('#frame-card img').evaluate((image) => image.complete),
    false,
  );
  const pendingSize = await page.locator('#frame-card img').boundingBox();
  assert.ok(Math.abs(pendingSize.width - imageBox.width) < 1);
  assert.ok(Math.abs(pendingSize.height - imageBox.height) < 1);
  assert.equal(
    await page
      .locator('#frame-card img')
      .evaluate((image) => image.style.objectFit),
    'cover',
  );
  releaseOriginal();
  await page.waitForFunction(() => {
    const image = document.querySelector('#frame-card img');
    return (
      image.complete &&
      image.currentSrc.includes('/wide-original.svg') &&
      image.getAttribute('style') === null
    );
  });
  assert.equal(
    await page.locator('#frame-card img').getAttribute('style'),
    null,
  );
  assert.equal((await getSnapshot()).replacedImages, 1);
  await worker.evaluate(async () => {
    const [tab] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });
    await chrome.tabs.sendMessage(tab.id, { type: 'mewnich:rescan' });
    await chrome.storage.local.set({ enabled: false });
  });
  await page.waitForFunction(
    () => !document.querySelector('[data-mewnich-image-control]'),
  );
  await worker.evaluate(() => chrome.storage.local.set({ enabled: true }));
  await expectCount(2);
  assert.equal((await getSnapshot()).replacedImages, 1);
  assert.equal(
    await page.locator('#frame-card img').getAttribute('src'),
    '/wide-original.svg',
  );
  assert.equal(await imageBadge.locator('.cat').textContent(), '😿');
  const replaceButton = imageBadge.getByRole('button', {
    name: 'Show replacement image',
  });
  await replaceButton.waitFor();
  await replaceButton.press('Enter');
  assert.equal(await imageBadge.locator('.cat').textContent(), '😺');
  assert.equal(
    await page.locator('#frame-card img').getAttribute('src'),
    selectedReplacement,
  );
  assert.equal((await getSnapshot()).replacedImages, 2);
  assert.equal(page.url(), imageCheckUrl);
  await imageBadge.getByRole('button', { name: 'Show original image' }).click();
  assert.equal(await imageBadge.locator('.cat').textContent(), '😿');
  assert.equal((await getSnapshot()).replacedImages, 1);
  console.log(
    'Image controls passed: happy/sad cat toggles, mouse/keyboard switching without navigation, sticky/fixed overlay and clipping visibility, transparent media layers, persistent choices, stable loading, and responsive frames.',
  );

  // Use a standalone card so viewport returns cannot change the expected index.
  await page.goto(`${origin}/photo.svg`);
  await worker.evaluate(async () => {
    await chrome.storage.local.set({ showGoodNews: true });
    await chrome.storage.local.remove([
      'goodNewsCache',
      'goodNewsCursor',
      'goodNewsHistory',
    ]);
    globalThis.__mewnichDailyPool = true;
    globalThis.__mewnichFeedRequests = [];
  });
  const requestNews = (forceRefresh = false) =>
    popup.evaluate(
      (forceRefresh) =>
        chrome.runtime.sendMessage({
          type: 'mewnich:get-good-news',
          forceRefresh,
        }),
      forceRefresh,
    );
  const daily = await requestNews(true);
  assert.equal(daily.stories.length, 10);
  assert.equal(daily.startIndex, 0);
  assert.ok(new Set(daily.stories.map((story) => story.source)).size >= 4);
  assert.deepEqual(
    daily.stories.map((story) => story.region),
    [...Array(6).fill('munich'), ...Array(4).fill('bayern')],
  );
  const feedRequests = () =>
    worker.evaluate(() => globalThis.__mewnichFeedRequests.length);
  assert.equal(await feedRequests(), 12);
  const cachedDaily = await requestNews();
  assert.equal(cachedDaily.fetchedAt, daily.fetchedAt);
  assert.equal(cachedDaily.startIndex, 1);
  const shown = new Set([daily.stories[0].url, daily.stories[1].url]);
  const standalone = await context.newPage();
  standalone.on('pageerror', (error) => errors.push(error.message));
  await standalone.goto(`chrome-extension://${extensionId}/good-news.html`);
  const expectStory = async (index, count = 10) => {
    await standalone.waitForFunction(
      async ({ index, count }) => {
        const { goodNewsCache, goodNewsCursor } =
          await chrome.storage.local.get(['goodNewsCache', 'goodNewsCursor']);
        return (
          goodNewsCursor === index + 1 &&
          goodNewsCache?.stories.length === count &&
          document.querySelector('#story-link').getAttribute('href') ===
            goodNewsCache.stories[index]?.url &&
          !document.querySelector('.scene').hasAttribute('aria-busy')
        );
      },
      { index, count },
    );
    assert.doesNotMatch(
      await standalone.locator('#story-source').textContent(),
      /\d+\/\d+/u,
    );
    await standalone.locator('#next-btn:enabled').waitFor();
    const url = await standalone.locator('#story-link').getAttribute('href');
    assert.equal(shown.has(url), false, `Story was repeated: ${url}`);
    shown.add(url);
  };
  for (let index = 2; index < 10; index++) {
    if (index > 2) await standalone.locator('#next-btn').click();
    await expectStory(index);
    if (index === 2)
      assert.equal(
        await standalone.locator('#previous-btn').isDisabled(),
        false,
      );
  }
  assert.equal(await feedRequests(), 12);
  // Rapid clicks must issue only one batch request, not skip fresh stories.
  await standalone.locator('#next-btn').evaluate((button) => {
    button.click();
    button.click();
    document.querySelector('#refresh-btn').click();
  });
  await expectStory(0);
  assert.equal(await feedRequests(), 24);
  const firstOfNextBatch = await standalone
    .locator('#story-link')
    .getAttribute('href');
  await standalone.locator('#previous-btn').click();
  assert.equal(
    await standalone.locator('#story-link').getAttribute('href'),
    daily.stories[9].url,
  );
  await standalone.locator('#next-btn').click();
  assert.equal(
    await standalone.locator('#story-link').getAttribute('href'),
    firstOfNextBatch,
  );
  assert.equal(await feedRequests(), 24);
  assert.equal(
    await worker.evaluate(
      async () =>
        (await chrome.storage.local.get('goodNewsCursor')).goodNewsCursor,
    ),
    1,
  );
  const secondBatch = await worker.evaluate(
    async () => (await chrome.storage.local.get('goodNewsCache')).goodNewsCache,
  );
  assert.ok(
    secondBatch.stories.every(
      (story) =>
        !daily.stories.some(
          (previous) =>
            previous.url === story.url || previous.title === story.title,
        ),
    ),
  );
  await standalone.locator('#story-summary .story-word').first().waitFor();
  await standalone.locator('#character').click();
  assert.equal(await standalone.locator('.is-talking').count(), 0);
  // Reloads and simultaneous readers continue the shared cursor without repeats.
  await standalone.reload();
  await expectStory(1);
  const concurrent = await Promise.all([requestNews(), requestNews()]);
  assert.deepEqual(
    concurrent.map((payload) => payload.startIndex),
    [2, 3],
  );
  for (const payload of concurrent) {
    const url = payload.stories[payload.startIndex].url;
    assert.equal(shown.has(url), false);
    shown.add(url);
  }
  for (let index = 4; index < 10; index++) {
    await standalone.locator('#next-btn').click();
    await expectStory(index);
  }
  assert.equal(await feedRequests(), 24);
  for (let index = 0; index < 10; index++) {
    await standalone.locator('#next-btn').click();
    await expectStory(index);
  }
  assert.equal(await feedRequests(), 36);
  assert.equal(shown.size, 30);
  await standalone.locator('#next-btn').click();
  await standalone
    .locator('#story-link')
    .filter({ hasText: 'No more suitable stories' })
    .waitFor();
  assert.equal(await standalone.locator('#next-btn').isDisabled(), false);
  assert.equal(
    await standalone.locator('#next-btn').textContent(),
    'Start again ↻',
  );
  assert.equal(
    await standalone.locator('#story-link').getAttribute('href'),
    null,
  );
  assert.equal(await standalone.locator('#read-more-link').isVisible(), false);
  await standalone.locator('#previous-btn').click();
  assert.ok(await standalone.locator('#story-link').getAttribute('href'));
  await standalone.locator('#next-btn').click();
  await standalone
    .locator('#story-link')
    .filter({ hasText: 'No more suitable stories' })
    .waitFor();
  await standalone.reload();
  await standalone
    .locator('#story-link')
    .filter({ hasText: 'No more suitable stories' })
    .waitFor();
  assert.equal(await standalone.locator('#previous-btn').isDisabled(), false);
  await standalone.locator('#previous-btn').click();
  assert.ok(await standalone.locator('#story-link').getAttribute('href'));
  await standalone.locator('#next-btn').click();
  await standalone
    .locator('#story-link')
    .filter({ hasText: 'No more suitable stories' })
    .waitFor();
  // A short batch is usable, and exhausting its single story fetches again.
  await worker.evaluate(() => {
    globalThis.__mewnichExtraStories = 1;
  });
  await standalone.locator('#refresh-btn').click();
  await expectStory(0, 1);
  await standalone.locator('#next-btn').click();
  await standalone
    .locator('#story-link')
    .filter({ hasText: 'No more suitable stories' })
    .waitFor();
  // A new local day refreshes the pool while keeping consumed-story history.
  await worker.evaluate(async () => {
    globalThis.__mewnichExtraStories = 2;
    const { goodNewsCache } = await chrome.storage.local.get('goodNewsCache');
    await chrome.storage.local.set({
      goodNewsCache: { ...goodNewsCache, dayKey: '2000-01-01' },
    });
  });
  const nextDay = await requestNews();
  assert.equal(nextDay.startIndex, 0);
  assert.equal(nextDay.stories.length, 1);
  assert.equal(shown.has(nextDay.stories[0].url), false);
  await worker.evaluate(() => {
    globalThis.__mewnichFeedsOffline = true;
  });
  await standalone.locator('#refresh-btn').click();
  await standalone
    .locator('#story-source')
    .filter({ hasText: 'Cached' })
    .waitFor();
  assert.ok(await standalone.locator('#story-link').getAttribute('href'));
  await worker.evaluate(() => chrome.storage.local.remove('goodNewsCache'));
  await standalone.locator('#refresh-btn').click();
  await standalone
    .locator('#story-link')
    .filter({ hasText: 'unavailable' })
    .waitFor();
  assert.equal(await standalone.locator('#next-btn').isDisabled(), false);
  assert.equal(
    await standalone.locator('#next-btn').textContent(),
    'Try again ↻',
  );
  assert.equal(
    await standalone.locator('#story-link').getAttribute('href'),
    null,
  );
  await standalone.close();
  // A legacy cache without history migrates only its consumed prefix. Unread
  // stories must remain usable, including a one-story cache at cursor zero.
  await worker.evaluate(async (legacy) => {
    globalThis.__mewnichFeedsOffline = false;
    await chrome.storage.local.set({
      goodNewsCache: legacy,
      goodNewsCursor: 1,
    });
    await chrome.storage.local.remove('goodNewsHistory');
  }, daily);
  const migrated = await requestNews();
  assert.equal(migrated.stories.length, 10);
  assert.equal(migrated.startIndex, 1);
  assert.equal(migrated.stories[migrated.startIndex].url, daily.stories[1].url);
  const migratedHistory = await worker.evaluate(
    async () =>
      (await chrome.storage.local.get('goodNewsHistory')).goodNewsHistory,
  );
  assert.equal(migratedHistory.length, 4);
  await worker.evaluate(async (legacy) => {
    await chrome.storage.local.set({
      goodNewsCache: { ...legacy, stories: [legacy.stories[0]] },
      goodNewsCursor: 0,
    });
    await chrome.storage.local.remove('goodNewsHistory');
  }, daily);
  const firstUnread = await requestNews();
  assert.equal(firstUnread.startIndex, 0);
  assert.equal(firstUnread.stories.length, 1);
  assert.equal(firstUnread.stories[0].url, daily.stories[0].url);
  // Offline fallback also screens old cached stories with the current policy.
  const policeStory = {
    ...migrated.stories[0],
    title: 'Großeinsatz in München: Drogen, Prostitution und Potenzhonig',
    summary: 'Polizei und Zoll kontrollieren Läden im Bahnhofsviertel.',
    url: 'https://www.sueddeutsche.de/test-police',
  };
  const foreignStory = {
    ...migrated.stories[0],
    source: 'Good News',
    title: 'Neuer Solarpark in Kopenhagen eröffnet',
    summary: 'Gute Nachrichten für eine gute Wochenmitte.',
    url: 'https://goodnews.eu/test-copenhagen/',
    region: 'munich',
    curated: true,
  };
  await worker.evaluate(
    async ({ payload, policeStory, foreignStory }) => {
      globalThis.__mewnichFeedsOffline = true;
      await chrome.storage.local.set({
        goodNewsCache: {
          ...payload,
          selectionVersion: undefined,
          stories: [policeStory, foreignStory, payload.stories[1]],
        },
        goodNewsCursor: 0,
        goodNewsHistory: ['previous-test-story'],
      });
    },
    { payload: migrated, policeStory, foreignStory },
  );
  const safeOffline = await requestNews();
  assert.equal(safeOffline.stale, true);
  assert.equal(safeOffline.startIndex, 2);
  assert.notEqual(
    safeOffline.stories[safeOffline.startIndex].url,
    policeStory.url,
  );
  assert.notEqual(
    safeOffline.stories[safeOffline.startIndex].url,
    foreignStory.url,
  );
  await worker.evaluate(
    async ({ policeStory, foreignStory }) => {
      const { goodNewsCache } = await chrome.storage.local.get('goodNewsCache');
      await chrome.storage.local.set({
        goodNewsCache: {
          ...goodNewsCache,
          stories: [policeStory, foreignStory],
        },
        goodNewsCursor: 0,
      });
    },
    { policeStory, foreignStory },
  );
  const unsafeCache = await requestNews();
  assert.equal(unsafeCache.stories.length, 0);
  assert.equal(unsafeCache.unavailable, true);
  console.log(
    'News batches passed: 30 distinct stories in mixed-source batches, Previous/Next across batches without requests or cursor changes, no visible counter, shared progress, empty/offline states, single-story batches, date changes, legacy migration, and unsafe-cache screening.',
  );

  // Small batches stay local: Munich first, then Bavaria, then the empty
  // screen. Foreign articles in regional feeds must never fill spare slots.
  await worker.evaluate(async () => {
    globalThis.__mewnichFeedsOffline = false;
    globalThis.__mewnichSmallRegionalPool = true;
    globalThis.__mewnichFeedRequests = [];
    await chrome.storage.local.remove([
      'goodNewsCache',
      'goodNewsCursor',
      'goodNewsHistory',
    ]);
  });
  const limited = await context.newPage();
  await limited.goto(`chrome-extension://${extensionId}/good-news.html`);
  await limited.locator('#story-link[href]').waitFor();
  await limited.locator('.scene:not([aria-busy])').waitFor();
  assert.match(
    await limited.locator('#story-link').getAttribute('href'),
    /test-regional-only/u,
  );
  const firstPool = await worker.evaluate(
    async () => (await chrome.storage.local.get('goodNewsCache')).goodNewsCache,
  );
  assert.deepEqual(
    firstPool.stories.map((story) => story.region),
    ['munich', 'bayern'],
  );
  await limited.locator('#refresh-btn').click();
  await waitForNewStory(limited, firstPool.stories[0].url);
  const refreshedPool = await worker.evaluate(
    async () => (await chrome.storage.local.get('goodNewsCache')).goodNewsCache,
  );
  assert.ok(
    firstPool.stories
      .slice(1)
      .every((unread) =>
        refreshedPool.stories.some((story) => story.url === unread.url),
      ),
  );
  assert.equal(refreshedPool.stories.length, 1);
  assert.match(
    await limited.locator('#story-link').getAttribute('href'),
    /test-bayern-only/u,
  );
  await limited.locator('#next-btn').click();
  await limited
    .locator('#story-link')
    .filter({ hasText: 'No more suitable stories' })
    .waitFor();
  assert.equal(await limited.locator('#next-btn').isDisabled(), false);
  assert.equal(await limited.locator('#story-link').getAttribute('href'), null);
  // Reopening an exhausted card restores Previous from the persisted cache.
  await limited.reload();
  await limited
    .locator('#story-link')
    .filter({ hasText: 'No more suitable stories' })
    .waitFor();
  assert.equal(await limited.locator('#previous-btn').isDisabled(), false);
  await limited.locator('#previous-btn').click();
  assert.match(
    await limited.locator('#story-link').getAttribute('href'),
    /test-bayern-only/u,
  );
  // Refresh after exhausting the supply starts a new round; unread stories
  // above still took priority over repeats, and Next alone stayed exhausted.
  await limited.locator('#refresh-btn').click();
  await limited.locator('.scene:not([aria-busy])').waitFor();
  assert.match(
    await limited.locator('#story-link').getAttribute('href'),
    /test-regional-only/u,
  );
  const restartedHistory = await worker.evaluate(
    async () =>
      (await chrome.storage.local.get('goodNewsHistory')).goodNewsHistory,
  );
  assert.equal(restartedHistory.length, 2);
  await limited.locator('#next-btn').click();
  await waitForNewStory(limited, firstPool.stories[0].url);
  assert.match(
    await limited.locator('#story-link').getAttribute('href'),
    /test-bayern-only/u,
  );
  await limited.locator('#next-btn').click();
  await limited
    .getByRole('button', { name: 'Start again ↻', exact: true })
    .click();
  await limited.locator('.scene:not([aria-busy])').waitFor();
  assert.match(
    await limited.locator('#story-link').getAttribute('href'),
    /test-regional-only/u,
  );
  const supplyRequests = await worker.evaluate(
    () => globalThis.__mewnichFeedRequests,
  );
  assert.ok(
    supplyRequests.every((request) =>
      /sueddeutsche\.de|abendzeitung-muenchen\.de|tz\.de|merkur\.de|feeds\.br24\.de|ru\.muenchen\.de/u.test(
        new URL(request.url).hostname,
      ),
    ),
  );
  const manifest = await limited.evaluate(() => chrome.runtime.getManifest());
  assert.ok(
    manifest.host_permissions.every((host) => !host.includes('goodnews')),
  );
  assert.doesNotMatch(
    manifest.content_security_policy.extension_pages,
    /goodnews/u,
  );
  await limited.close();
  console.log(
    'Regional scope passed: Munich then Bavaria then the empty screen, unread articles retained on refresh, international articles excluded from feeds and legacy caches, and broad feed permissions removed.',
  );

  // Merely creating a hidden iframe must not consume a story. The first
  // request belongs to the parent's first visible transition.
  await worker.evaluate(async () => {
    globalThis.__mewnichFeedRequests = [];
    await chrome.storage.local.remove([
      'goodNewsCache',
      'goodNewsCursor',
      'goodNewsHistory',
    ]);
  });
  const visibilityPage = await context.newPage();
  visibilityPage.on('pageerror', (error) => errors.push(error.message));
  await visibilityPage.route('**/news-visibility-fixture', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><title>Visibility fixture</title><body></body>',
    }),
  );
  await visibilityPage.goto(`${origin}/news-visibility-fixture`);
  await visibilityPage.evaluate(
    (src) =>
      new Promise((resolve, reject) => {
        const iframe = document.createElement('iframe');
        iframe.id = 'unseen-news';
        iframe.src = src;
        iframe.hidden = true;
        const timeout = setTimeout(
          () => reject(new Error('Hidden card did not become ready.')),
          5000,
        );
        window.addEventListener('message', function onReady(event) {
          if (
            event.source !== iframe.contentWindow ||
            event.data?.type !== 'mewnich-good-news-ready'
          )
            return;
          window.removeEventListener('message', onReady);
          clearTimeout(timeout);
          resolve();
        });
        document.body.append(iframe);
      }),
    `chrome-extension://${extensionId}/good-news.html`,
  );
  await visibilityPage.waitForTimeout(150);
  const beforeVisible = await worker.evaluate(async () => ({
    requests: globalThis.__mewnichFeedRequests.length,
    history: (await chrome.storage.local.get('goodNewsHistory'))
      .goodNewsHistory,
  }));
  assert.equal(beforeVisible.requests, 0);
  assert.equal(beforeVisible.history, undefined);
  await visibilityPage.evaluate(() => {
    const iframe = document.querySelector('#unseen-news');
    iframe.hidden = false;
    iframe.contentWindow.postMessage(
      { type: 'mewnich:widget-visibility', visible: true },
      '*',
    );
  });
  const visibleFrame = visibilityPage.frameLocator('#unseen-news');
  await visibleFrame.locator('#story-link[href]').waitFor();
  await visibleFrame.locator('.scene:not([aria-busy])').waitFor();
  assert.match(
    await visibleFrame.locator('#story-link').getAttribute('href'),
    /test-regional-only/u,
  );
  assert.equal(
    await worker.evaluate(
      async () =>
        (await chrome.storage.local.get('goodNewsHistory')).goodNewsHistory
          .length,
    ),
    2,
  );
  await visibilityPage.close();
  console.log(
    'First-story checks passed: legacy unread caches survive migration, and hidden cards make no feed request or history entry before becoming visible.',
  );
  assert.deepEqual(errors, []);
  assert.deepEqual(externalRequests, []);
  console.log(
    'Browser checks passed: both detectors, real model inference, images, widgets, offline feeds, and no external requests.',
  );
} finally {
  await context?.close();
  await new Promise((resolve) => server.close(resolve));
  await rm(profile, { recursive: true, force: true });
}
