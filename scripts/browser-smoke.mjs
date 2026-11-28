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
      !request.url().startsWith(`${origin}/`)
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
    globalThis.fetch = async (input, options) => {
      const url = typeof input === 'string' ? input : input.url;
      if (
        url === 'https://www.goodnewsnetwork.org/feed/' ||
        url === 'https://www.positive.news/feed/'
      ) {
        globalThis.__mewnichFeedRequests.push({
          url,
          credentials: options?.credentials,
          referrerPolicy: options?.referrerPolicy,
          body: options?.body,
        });
        if (globalThis.__mewnichFeedsOffline)
          throw new Error('Test feed offline');
        return new Response(
          `<rss><channel>
          <item><title>Community volunteers open a new garden</title><link>https://www.positive.news/test-garden/</link><description>Neighbours plant flowers together.</description></item>
          <item><title>Solar panels brighten a village</title><link>https://www.positive.news/test-solar/</link><description>Residents celebrate their new energy project.</description></item>
          <item><title>Three killed in a shooting near community garden</title><link>https://www.positive.news/test-harm/</link><description>Police investigate.</description></item>
        </channel></rss>`,
          { headers: { 'Content-Type': 'application/rss+xml' } },
        );
      }
      return originalFetch(input, options);
    };
  });
  const page = await context.newPage();
  page.on('pageerror', (error) => errors.push(error.message));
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
    .locator('#story-link')
    .filter({ hasText: 'Community volunteers' })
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
    await popup.locator('body').evaluate((body) => body.scrollHeight < 430),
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
  await newsFrame
    .locator('#story-link')
    .filter({ hasText: 'Community volunteers' })
    .waitFor();
  await newsFrame.locator('.homer-avatar').evaluate((image) => image.decode());
  const animated = await newsFrame.locator('#next-btn').evaluate((button) => {
    button.click();
    return {
      title: document.querySelector('#story-link').textContent,
      accessibleTitle: document
        .querySelector('#story-link')
        .getAttribute('aria-label'),
      talking: document
        .querySelector('.scene')
        .classList.contains('is-talking'),
    };
  });
  assert.equal(animated.talking, true);
  assert.notEqual(animated.title, animated.accessibleTitle);
  await newsFrame.locator('#character').click();
  assert.equal(
    await newsFrame.locator('#story-link').textContent(),
    animated.accessibleTitle,
  );
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await newsFrame.locator('#next-btn').click();
  assert.equal(
    await newsFrame
      .locator('.scene')
      .evaluate((scene) => scene.classList.contains('is-talking')),
    false,
  );
  await newsFrame
    .locator('#story-link')
    .filter({ hasText: 'Community volunteers' })
    .waitFor();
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
