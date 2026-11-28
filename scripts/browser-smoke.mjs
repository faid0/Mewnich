import assert from 'node:assert/strict';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const root = fileURLToPath(new URL('../', import.meta.url));
const fixture = await readFile(
  new URL('../tests/fixtures/news.html', import.meta.url),
);
const server = createServer((_request, response) => {
  response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  response.end(fixture);
});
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

  if (process.env.SCREENSHOT_PATH)
    await popup.screenshot({
      path: process.env.SCREENSHOT_PATH,
      fullPage: true,
    });
  assert.deepEqual(errors, []);
  assert.deepEqual(externalRequests, []);
  console.log(
    'Browser checks passed: rules, real model inference, German paraphrase, CNN browser/Node agreement, switching, highlights, live updates, pause/resume, no external requests.',
  );
} finally {
  await context?.close();
  await new Promise((resolve) => server.close(resolve));
  await rm(profile, { recursive: true, force: true });
}
