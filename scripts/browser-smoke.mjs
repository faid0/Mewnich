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
      const munichFeeds = new Set([
        'https://rss.sueddeutsche.de/rss/Muenchen',
        'https://www.abendzeitung-muenchen.de/storage/rss/rss/muenchen-news-abendzeitung.xml',
        'https://www.tz.de/muenchen/rssfeed.rdf',
        'https://www.merkur.de/lokales/muenchen/rssfeed.rdf',
      ]);
      const bayernFeeds = new Set([
        'https://www.merkur.de/bayern/rssfeed.rdf',
        'https://www.tz.de/bayern/rssfeed.rdf',
        'https://feeds.br24.de/rss/nachrichten',
      ]);
      if (munichFeeds.has(url) || bayernFeeds.has(url)) {
        globalThis.__mewnichFeedRequests.push({
          url,
          credentials: options?.credentials,
          referrerPolicy: options?.referrerPolicy,
          body: options?.body,
        });
        if (globalThis.__mewnichFeedsOffline)
          throw new Error('Test feed offline');
        const rss = munichFeeds.has(url)
          ? `<rss><channel>
          <item><title>Community volunteers open a new garden in Munich</title><link>https://www.abendzeitung-muenchen.de/test-garden/</link><description>Neighbours plant flowers together in München.</description></item>
          <item><title>Solar panels brighten a Munich village</title><link>https://www.abendzeitung-muenchen.de/test-solar/</link><description>Residents celebrate their new energy project in München.</description></item>
          <item><title>Three killed in a shooting near community garden</title><link>https://www.abendzeitung-muenchen.de/test-harm/</link><description>Police investigate.</description></item>
        </channel></rss>`
          : `<rss><channel>
          <item><title>Neuer Radweg in Oberbayern eröffnet</title><link>https://www.merkur.de/bayern/test-radweg/</link><description>Mehr Natur und Kultur für Familien in Bayern.</description></item>
        </channel></rss>`;
        return new Response(rss, {
          headers: { 'Content-Type': 'application/rss+xml' },
        });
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
  await page.locator('[data-mewnich-runner-host] iframe').waitFor();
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
          .textContent.startsWith(`${expected} potentially`),
      count,
    );
  await expectCount(3);
  assert.equal(await popup.locator('#results li').count(), 3);
  assert.equal(await popup.locator('#reviews li').count(), 2);
  assert.equal(await popup.locator('#result-limit').isVisible(), false);
  await popup.evaluate(() => {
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
      .startsWith('data:image/jpeg'),
  );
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
      .startsWith('data:image/jpeg'),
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
  await page.locator('[data-mewnich-runner-host] iframe').waitFor();
  const gameHost = page.locator('[data-mewnich-runner-host]');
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
  await popup.evaluate(() => document.querySelector('#show-mini-game').click());
  await page.waitForFunction(
    () => !document.querySelector('[data-mewnich-runner-host]'),
  );
  const newsFrame = page.frameLocator('[data-mewnich-good-news-host] iframe');
  await newsFrame
    .locator('#story-link')
    .filter({ hasText: 'Community volunteers' })
    .waitFor();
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

  // Set a 2s reading delay, re-enable both widgets, and confirm they wait before appearing.
  await popup.evaluate(() => {
    const delay = document.querySelector('#popup-delay');
    delay.value = '2';
    delay.dispatchEvent(new Event('change', { bubbles: true }));
    document.querySelector('#show-good-news').click();
    document.querySelector('#show-mini-game').click();
  });
  await new Promise((resolve) => setTimeout(resolve, 400));
  assert.equal(await page.locator('[data-mewnich-widget]').count(), 0);
  await page.locator('[data-mewnich-runner-host] iframe').waitFor({
    timeout: 5000,
  });
  await page.locator('[data-mewnich-good-news-host] iframe').waitFor({
    timeout: 5000,
  });
  // Reset delay back to 0s so subsequent popup state stays clean.
  await popup.locator('.delay-preset[data-delay="0"]').click();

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
    'Image/widget checks passed: responsive images, independent highlights, latest-source restoration, toggles, real feed rendering, cached/offline states, and paused requests.',
  );

  if (process.env.SCREENSHOT_PATH)
    await popup.screenshot({
      path: process.env.SCREENSHOT_PATH,
      fullPage: true,
    });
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
