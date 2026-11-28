import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { JSDOM } from 'jsdom';
import { readFileSync } from 'node:fs';
import { createPageDetector, scanPageText } from '../utils/page-detector.ts';
import { extractPageText } from '../utils/text-extraction.ts';
import { maxTextLength } from '../shared/classification.ts';
import { createImageReplacement } from '../utils/image-replacement.ts';
import { replacementImages } from '../utils/replacement-images.ts';
import { createVisiblePassages } from '../utils/visible-passages.ts';

const photos = replacementImages.map((image) => ({
  src: `https://extension.test${image.path}`,
  alt: image.alt,
  objectPosition: image.objectPosition,
}));
const testPhoto = photos[0]!;

function page(context: TestContext, markup: string) {
  const dom = new JSDOM(
    `<!doctype html><html lang="en"><body>${markup}</body></html>`,
  );
  context.after(() => dom.window.close());
  return dom.window.document;
}

test('detects headlines, paragraphs, and plain div text without any images', (t) => {
  const document = page(
    t,
    `
    <h1>Earthquake strikes coastal region</h1>
    <p>Three <strong>killed</strong> in a city centre shooting.</p>
    <div>Company announces layoffs affecting hundreds.</div>
    <p>Volunteers plant a community garden.</p>
  `,
  );
  const result = scanPageText(document);
  assert.equal(result.scannedPassages, 4);
  assert.equal(result.matches.length, 3);
  assert.equal(document.querySelectorAll('img').length, 0);
  assert.match(result.matches[1]!.passage.text, /Three killed/);
});

test('ignores hidden content, scripts, navigation, and editable fields', (t) => {
  const document = page(
    t,
    `
    <script>const text = 'murder and earthquake';</script>
    <style>.secret { display: none }</style>
    <div class="secret"><p>Three killed in a shooting.</p></div>
    <p hidden>A fatal crash.</p>
    <section aria-hidden="true"><p>A fatal crash.</p></section>
    <div style="opacity: 0">A fatal crash.</div>
    <nav><a href="#">Murder</a></nav>
    <textarea>Three killed in a shooting.</textarea>
    <div contenteditable="true"><p>Three killed in a shooting.</p></div>
    <p>A community garden opens today.</p>
  `,
  );
  const result = scanPageText(document);
  assert.equal(result.matches.length, 0);
  assert.equal(result.scannedPassages, 1);
});

test('does not combine weak signals from separate passages', (t) => {
  const document = page(
    t,
    '<p>The attack won the match.</p><p>A minor accident delayed traffic.</p>',
  );
  assert.equal(scanPageText(document).matches.length, 0);
});

test('inherits language and honors language changes within a page', (t) => {
  const document = page(
    t,
    '<p>War has broken out.</p><p lang="de">Das war ein guter Tag.</p>',
  );
  assert.equal(scanPageText(document).matches.length, 1);
});

test('reads text beyond the first chunk of a long paragraph', (t) => {
  const document = page(
    t,
    `<p>${'Ordinary local news. '.repeat(150)} A fatal car crash.</p>`,
  );
  const result = scanPageText(document);
  assert.ok(result.scannedPassages > 1);
  assert.equal(result.matches.length, 1);
  assert.match(result.matches[0]!.passage.text, /fatal car crash/);
});

test('updates after insertion, text edits, removal, and visibility changes', async (t) => {
  const document = page(
    t,
    '<p id="story">Community garden opens.</p><p hidden>A fatal crash.</p>',
  );
  const detector = createPageDetector(document);
  t.after(() => detector.dispose());
  detector.setEnabled(true);
  assert.equal(detector.getSnapshot().flaggedPassages, 0);

  const story = document.querySelector('#story')!;
  story.textContent = 'Three killed in a shooting.';
  await Promise.resolve();
  assert.equal(detector.getSnapshot().flaggedPassages, 1);

  const added = document.createElement('p');
  added.textContent = 'Company announces layoffs.';
  document.body.append(added);
  await Promise.resolve();
  assert.equal(detector.getSnapshot().flaggedPassages, 2);

  added.remove();
  story.textContent = 'Community garden opens.';
  document.querySelector('[hidden]')!.removeAttribute('hidden');
  await Promise.resolve();
  assert.equal(detector.getSnapshot().flaggedPassages, 1);
});

test('highlighting and pausing preserve the original text, styles, and image source', (t) => {
  const document = page(
    t,
    '<p style="color: red">A fatal car crash.</p><img src="cat.jpg">',
  );
  const original = document.body.innerHTML;
  const detector = createPageDetector(document);
  detector.setEnabled(true);
  detector.setHighlights(true);
  assert.equal(
    document.querySelectorAll('[data-mewnich-distressing]').length,
    1,
  );
  assert.equal(detector.getSnapshot().highlights, true);

  detector.setEnabled(false);
  assert.equal(document.body.innerHTML, original);
  assert.equal(detector.getSnapshot().flaggedPassages, 0);
  assert.equal(detector.getSnapshot().scannedPassages, 0);
  detector.dispose();
});

test('disposing cancels updates and clears highlights', async (t) => {
  const document = page(t, '<p>A fatal crash.</p>');
  const detector = createPageDetector(document);
  detector.setEnabled(true);
  detector.setHighlights(true);
  detector.dispose();
  document.body.append(document.createTextNode('Three killed.'));
  await Promise.resolve();
  assert.equal(
    document.querySelectorAll('[data-mewnich-distressing]').length,
    0,
  );
  assert.equal(detector.getSnapshot().enabled, false);
  assert.equal(detector.getSnapshot().flaggedPassages, 0);
});

test('reports scan limits and bounds the popup result payload', async (t) => {
  const document = page(
    t,
    Array.from(
      { length: 1505 },
      (_, index) => `<p>A fatal crash in district ${index}.</p>`,
    ).join(''),
  );
  const detector = createPageDetector(document);
  t.after(() => detector.dispose());
  detector.setEnabled(true);
  assert.equal(detector.getSnapshot().scanning, true);
  while (detector.getSnapshot().scanning)
    await new Promise((resolve) => setTimeout(resolve, 5));
  const result = detector.getSnapshot();
  assert.equal(result.scannedPassages, 1500);
  assert.equal(result.flaggedPassages, 1500);
  assert.equal(result.results.length, 20);
  assert.equal(result.limited, true);
  detector.dispose();
});

test('groups a headline with its own recovery summary', (t) => {
  const document = page(
    t,
    '<article><a><h2>Life after cancer</h2></a><p>The film follows her healing journey.</p></article>',
  );
  const result = scanPageText(document);
  assert.equal(result.scannedPassages, 1);
  assert.equal(result.matches.length, 0);
});

test('does not borrow positive context from a neighboring story', (t) => {
  const document = page(
    t,
    '<section><article><h2>Three killed in shooting</h2><p>Police investigate.</p></article><article><h2>A family reunites</h2><p>Children return home.</p></article></section>',
  );
  const result = scanPageText(document);
  assert.equal(result.scannedPassages, 2);
  assert.equal(result.matches.length, 1);
  assert.doesNotMatch(result.matches[0]!.passage.text, /reunites/);
});

test('keeps general paragraphs and unrelated weak signals separate', (t) => {
  const document = page(
    t,
    '<div>The attack won the match.</div><p>A minor accident delayed a bus.</p><div>A fatal collision occurred.</div>',
  );
  assert.equal(scanPageText(document).matches.length, 1);
});

test('counts duplicate text once and highlights every visible occurrence', (t) => {
  const document = page(
    t,
    '<article><h2>Three killed in shooting</h2><p>Police investigate.</p></article>'.repeat(
      2,
    ),
  );
  const detector = createPageDetector(document);
  t.after(() => detector.dispose());
  detector.setEnabled(true);
  detector.setHighlights(true);
  assert.equal(detector.getSnapshot().scannedPassages, 1);
  assert.equal(detector.getSnapshot().flaggedPassages, 1);
  assert.equal(
    document.querySelectorAll('[data-mewnich-distressing]').length,
    4,
  );
});

test('shows ambiguous context separately and never highlights it', (t) => {
  const document = page(
    t,
    '<p>Some families were rescued, but others remain missing after the flood.</p>',
  );
  const detector = createPageDetector(document);
  t.after(() => detector.dispose());
  detector.setEnabled(true);
  detector.setHighlights(true);
  const result = detector.getSnapshot();
  assert.equal(result.flaggedPassages, 0);
  assert.equal(result.reviewPassages, 1);
  assert.equal(result.reviews[0]!.framing, 'mixed');
  assert.equal(
    document.querySelectorAll('[data-mewnich-distressing]').length,
    0,
  );
});

test('reuses cached classifications but invalidates on text and language changes', async (t) => {
  const { assessText } = await import('../utils/news-classifier.ts');
  const document = page(t, '<p>A fatal crash.</p>');
  let calls = 0;
  const detector = createPageDetector(document, {
    classify: (text, language) => {
      calls++;
      return assessText(text, language);
    },
  });
  t.after(() => detector.dispose());
  detector.setEnabled(true);
  detector.rescan();
  assert.equal(calls, 1);
  document.querySelector('p')!.textContent = 'A powerful earthquake.';
  await Promise.resolve();
  detector.getSnapshot();
  assert.equal(calls, 2);
  document.documentElement.lang = 'de';
  await Promise.resolve();
  detector.getSnapshot();
  assert.equal(calls, 3);
  detector.setEnabled(false);
  detector.setEnabled(true);
  assert.equal(calls, 4);
});

test('pausing or disposing during a batch prevents late results and highlights', async (t) => {
  const document = page(
    t,
    Array.from(
      { length: 90 },
      (_, index) => `<p>A fatal crash in district ${index}.</p>`,
    ).join(''),
  );
  const detector = createPageDetector(document);
  t.after(() => detector.dispose());
  detector.setEnabled(true);
  detector.setHighlights(true);
  assert.equal(detector.getSnapshot().scanning, true);
  detector.setEnabled(false);
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(detector.getSnapshot().flaggedPassages, 0);
  assert.equal(
    document.querySelectorAll('[data-mewnich-distressing]').length,
    0,
  );
  detector.setEnabled(true);
  detector.dispose();
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(detector.getSnapshot().scanning, false);
  assert.equal(detector.getSnapshot().flaggedPassages, 0);
});

test('edits during batching discard stale results', async (t) => {
  const document = page(
    t,
    Array.from(
      { length: 90 },
      (_, index) => `<p>A fatal crash in district ${index}.</p>`,
    ).join(''),
  );
  const detector = createPageDetector(document);
  t.after(() => detector.dispose());
  detector.setEnabled(true);
  detector.setHighlights(true);
  document.body.innerHTML = '<p>A cancer patient celebrates her recovery.</p>';
  await Promise.resolve();
  const result = detector.getSnapshot();
  assert.equal(result.flaggedPassages, 0);
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(detector.getSnapshot().flaggedPassages, 0);
  assert.equal(
    document.querySelectorAll('[data-mewnich-distressing]').length,
    0,
  );
});

test('ignores hidden roots and code snippets', (t) => {
  const document = page(
    t,
    '<pre>A murder</pre><code>A fatal crash</code><p>A cancer diagnosis.</p>',
  );
  assert.equal(scanPageText(document).scannedPassages, 1);
  document.body.style.display = 'none';
  assert.equal(scanPageText(document).scannedPassages, 0);
  document.body.style.display = '';
  document.documentElement.style.display = 'none';
  assert.equal(scanPageText(document).scannedPassages, 0);
});

test('clears highlight attributes copied by the page onto new benign content', async (t) => {
  const document = page(t, '<p>A fatal car crash.</p>');
  const detector = createPageDetector(document);
  t.after(() => detector.dispose());
  detector.setEnabled(true);
  detector.setHighlights(true);
  const clone = document.querySelector('p')!.cloneNode(true) as Element;
  clone.textContent = 'A community garden opens.';
  document.body.append(clone);
  await Promise.resolve();
  detector.getSnapshot();
  assert.equal(clone.hasAttribute('data-mewnich-distressing'), false);
  detector.setEnabled(false);
  assert.equal(
    document.querySelectorAll('[data-mewnich-distressing]').length,
    0,
  );
});

test('demo fixture flags three CNN stories and keeps two passages for review', (t) => {
  const dom = new JSDOM(
    readFileSync(new URL('./fixtures/news.html', import.meta.url), 'utf8'),
  );
  t.after(() => dom.window.close());
  const result = scanPageText(dom.window.document);
  assert.equal(result.matches.length, 3);
  assert.deepEqual(
    result.reviews.map((review) => review.framing),
    ['mixed', 'uncertain'],
  );
});

test('keeps chunks within their character limit even at a sentence boundary', (t) => {
  const document = page(
    t,
    `<p>${'a'.repeat(maxTextLength)}. A fatal crash.</p>`,
  );
  const extracted = extractPageText(document);
  assert.ok(extracted.units.length > 1);
  assert.ok(extracted.units.every((unit) => unit.text.length <= maxTextLength));
  assert.equal(scanPageText(document).matches.length, 1);
});

test('uses a short summary even if the following paragraph is too long to group', (t) => {
  const document = page(
    t,
    `<article><h2>Life after cancer</h2><p>The film follows her healing journey.</p><p>${'Ordinary local news. '.repeat(150)}</p></article>`,
  );
  const result = scanPageText(document);
  assert.equal(result.matches.length, 0);
  const extracted = extractPageText(document);
  assert.match(extracted.units[0]!.text, /healing journey/);
});

test('async model results arrive in batches and are cached on rescan', async (t) => {
  const { assessText } = await import('../utils/news-classifier.ts');
  const document = page(
    t,
    '<p>A fatal crash.</p><p>A cancer patient celebrates recovery.</p>',
  );
  let calls = 0;
  const detector = createPageDetector(document, {
    mode: 'model',
    classifyBatch: async (inputs) => {
      calls++;
      return inputs.map((input) => assessText(input.text, input.language));
    },
  });
  t.after(() => detector.dispose());
  detector.setEnabled(true);
  assert.equal(detector.getSnapshot().scanning, true);
  detector.setEnabled(true);
  await Promise.resolve();
  assert.equal(detector.getSnapshot().flaggedPassages, 1);
  detector.rescan();
  assert.equal(detector.getSnapshot().scanning, false);
  assert.equal(calls, 1);
});

test('a late model response cannot restore results after pause', async (t) => {
  const { assessText } = await import('../utils/news-classifier.ts');
  const document = page(t, '<p>A fatal crash.</p>');
  let release: () => void = () => {};
  let requestSignal: AbortSignal | undefined;
  const publishedFlags: number[] = [];
  const detector = createPageDetector(document, {
    mode: 'model',
    onResults: (matches) => publishedFlags.push(matches.length),
    classifyBatch: (inputs, signal) => {
      requestSignal = signal;
      return new Promise((resolve) => {
        release = () =>
          resolve(
            inputs.map((input) => assessText(input.text, input.language)),
          );
      });
    },
  });
  t.after(() => detector.dispose());
  detector.setEnabled(true);
  detector.setHighlights(true);
  detector.setEnabled(false);
  assert.equal(requestSignal?.aborted, true);
  release();
  await Promise.resolve();
  assert.equal(detector.getSnapshot().flaggedPassages, 0);
  assert.ok(publishedFlags.every((count) => count === 0));
  assert.equal(
    document.querySelectorAll('[data-mewnich-distressing]').length,
    0,
  );
});

test('model failures are visible and never silently replaced with rules', async (t) => {
  const document = page(t, '<p>A fatal crash.</p>');
  const detector = createPageDetector(document, {
    mode: 'model',
    classifyBatch: async () => {
      throw new Error('Model assets missing');
    },
  });
  t.after(() => detector.dispose());
  detector.setEnabled(true);
  await Promise.resolve();
  await Promise.resolve();
  const snapshot = detector.getSnapshot();
  assert.equal(snapshot.error, 'Model assets missing');
  assert.equal(snapshot.scanning, false);
  assert.equal(snapshot.mode, 'model');
  assert.equal(snapshot.flaggedPassages, 0);
  detector.setHighlights(true);
  assert.equal(detector.getSnapshot().highlights, false);
});

for (const action of ['edit', 'dispose'] as const) {
  for (const response of ['success', 'failure'] as const) {
    test(`a late model ${response} is discarded after ${action}`, async (t) => {
      const { assessText } = await import('../utils/news-classifier.ts');
      const document = page(t, '<p>A fatal crash.</p>');
      let finish: () => void = () => {};
      let signal: AbortSignal | undefined;
      let firstRequest = true;
      const publishedFlags: number[] = [];
      const detector = createPageDetector(document, {
        mode: 'model',
        onResults: (matches) => publishedFlags.push(matches.length),
        classifyBatch: (inputs, currentSignal) => {
          if (!firstRequest)
            return Promise.resolve(
              inputs.map((input) => assessText(input.text, input.language)),
            );
          firstRequest = false;
          signal = currentSignal;
          return new Promise((resolve, reject) => {
            finish = () =>
              response === 'failure'
                ? reject(new Error('Stale failure'))
                : resolve(
                    inputs.map((input) =>
                      assessText(input.text, input.language),
                    ),
                  );
          });
        },
      });
      t.after(() => detector.dispose());
      detector.setEnabled(true);
      const finishOldRequest = finish;
      const oldSignal = signal;
      if (action === 'dispose') detector.dispose();
      else {
        document.querySelector('p')!.textContent = 'A community garden opens.';
        await Promise.resolve();
        detector.getSnapshot(); // Start the replacement scan.
      }
      assert.equal(oldSignal?.aborted, true);
      finishOldRequest();
      await Promise.resolve();
      await Promise.resolve();
      assert.equal(detector.getSnapshot().error, undefined);
      assert.equal(detector.getSnapshot().flaggedPassages, 0);
      assert.ok(publishedFlags.every((count) => count === 0));
      if (action === 'edit') {
        assert.equal(detector.getSnapshot().scanning, false);
        assert.equal(detector.getSnapshot().scannedPassages, 1);
      }
    });
  }
}

test('style/class jitter and excluded-subtree edits do not starve an in-flight scan', async (t) => {
  const { assessText } = await import('../utils/news-classifier.ts');
  const document = page(
    t,
    '<nav><span id="nav-clock">12:00</span></nav><p id="story">A fatal crash.</p>',
  );
  let release: () => void = () => {};
  let signal: AbortSignal | undefined;
  let calls = 0;
  const detector = createPageDetector(document, {
    mode: 'model',
    classifyBatch: (inputs, currentSignal) => {
      calls++;
      signal = currentSignal;
      return new Promise((resolve) => {
        release = () =>
          resolve(
            inputs.map((input) => assessText(input.text, input.language)),
          );
      });
    },
  });
  t.after(() => detector.dispose());
  detector.setEnabled(true);
  document.querySelector('#nav-clock')!.textContent = '12:01';
  document.querySelector('#story')!.className = 'hovered';
  document.querySelector('#story')!.append(document.createElement('span'));
  await Promise.resolve();
  detector.getSnapshot();
  assert.equal(signal?.aborted, false);
  assert.equal(detector.mode, 'model');
  assert.equal(calls, 1);
  release();
  await Promise.resolve();
  assert.equal(detector.getSnapshot().flaggedPassages, 1);
});

test('cosmetic changes leave completed results and highlight attributes untouched', async (t) => {
  const document = page(t, '<article><p>A fatal crash.</p></article>');
  const published: number[] = [];
  const detector = createPageDetector(document, {
    onResults: (matches) => published.push(matches.length),
  });
  t.after(() => detector.dispose());
  detector.setEnabled(true);
  detector.setHighlights(true);
  const highlightChanges: MutationRecord[] = [];
  const observer = new document.defaultView!.MutationObserver((records) =>
    highlightChanges.push(...records),
  );
  observer.observe(document.body, {
    subtree: true,
    attributes: true,
    attributeFilter: ['data-mewnich-distressing'],
  });
  t.after(() => observer.disconnect());
  const article = document.querySelector('article')!;
  article.classList.add('hovered');
  article.style.transform = 'translateX(1px)';
  const decoration = document.createElement('span');
  article.append(decoration);
  await Promise.resolve();
  assert.equal(detector.getSnapshot().scanning, false);
  decoration.remove();
  article.classList.remove('hovered');
  await new Promise((resolve) => setTimeout(resolve, 550));
  assert.equal(detector.getSnapshot().flaggedPassages, 1);
  assert.deepEqual(published, [1]);
  assert.equal(highlightChanges.length, 0);
});

test('an unrelated text update keeps confirmed images and highlights while the model runs', async (t) => {
  const { assessText } = await import('../utils/news-classifier.ts');
  const document = page(
    t,
    '<article><img src="original.jpg"><h2>A fatal crash.</h2></article>',
  );
  const replacement = createImageReplacement(document, [testPhoto]);
  const published: number[] = [];
  let hold = false;
  let release: () => void = () => {};
  const detector = createPageDetector(document, {
    mode: 'model',
    onResults: (matches) => {
      published.push(matches.length);
      replacement.setMatches(matches.map((match) => match.elements));
    },
    classifyBatch: (inputs) => {
      const results = inputs.map((input) =>
        assessText(input.text, input.language),
      );
      return hold
        ? new Promise((resolve) => (release = () => resolve(results)))
        : Promise.resolve(results);
    },
  });
  t.after(() => {
    detector.dispose();
    replacement.dispose();
  });
  detector.setEnabled(true);
  await Promise.resolve();
  detector.setHighlights(true);
  hold = true;
  const added = document.createElement('p');
  added.textContent = 'A new library opens.';
  document.body.append(added);
  await Promise.resolve();
  const checking = detector.getSnapshot();
  assert.equal(checking.scanning, true);
  assert.equal(checking.flaggedPassages, 1);
  assert.equal(document.querySelector('img')!.src, testPhoto.src);
  assert.equal(
    document.querySelector('h2')!.getAttribute('data-mewnich-distressing'),
    'true',
  );
  assert.deepEqual(published, [1]);
  release();
  await Promise.resolve();
  assert.equal(detector.getSnapshot().scanning, false);
  assert.deepEqual(published, [1, 1]);
});

test('class changes that really hide or reveal text still update detection', async (t) => {
  const document = page(
    t,
    '<style>.closed { display: none }</style><article><p>A fatal crash.</p></article>',
  );
  const detector = createPageDetector(document);
  t.after(() => detector.dispose());
  detector.setEnabled(true);
  detector.setHighlights(true);
  const article = document.querySelector('article')!;
  article.className = 'closed';
  await Promise.resolve();
  assert.equal(detector.getSnapshot().flaggedPassages, 0);
  assert.equal(document.querySelector('[data-mewnich-distressing]'), null);
  article.className = '';
  await Promise.resolve();
  assert.equal(detector.getSnapshot().flaggedPassages, 1);
  assert.equal(
    document.querySelectorAll('[data-mewnich-distressing]').length,
    1,
  );
});

test('a model response checks pending text edits before publishing', async (t) => {
  const { assessText } = await import('../utils/news-classifier.ts');
  const document = page(t, '<p>A fatal crash.</p>');
  const published: number[] = [];
  let release: () => void = () => {};
  let first = true;
  const detector = createPageDetector(document, {
    mode: 'model',
    onResults: (matches) => published.push(matches.length),
    classifyBatch: (inputs) => {
      const results = inputs.map((input) =>
        assessText(input.text, input.language),
      );
      if (!first) return Promise.resolve(results);
      first = false;
      return new Promise((resolve) => (release = () => resolve(results)));
    },
  });
  t.after(() => detector.dispose());
  detector.setEnabled(true);
  document.querySelector('p')!.textContent = 'A community garden opens.';
  await Promise.resolve();
  release();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(detector.getSnapshot().scanning, false);
  assert.deepEqual(published, [0]);
});

test('snippet anchoring prefers whole-word matches over substrings', (t) => {
  const document = page(
    t,
    `<p>An award-winning documentary covers ${'daily life in the valley. '.repeat(16)}Then war broke out.</p>`,
  );
  const result = scanPageText(document);
  assert.equal(result.matches.length, 1);
  assert.match(result.matches[0]!.passage.text, /war broke out/i);
});

test('repeated boilerplate does not exhaust the unique passage limit', (t) => {
  const document = page(
    t,
    `${'<p>Read more</p>'.repeat(1600)}<p>A fatal car crash.</p>`,
  );
  const extracted = extractPageText(document);
  assert.equal(extracted.limited, false);
  assert.equal(extracted.units.length, 2);
});

test('confirmed flags replace their own responsive images independently of highlights', (t) => {
  const document = page(
    t,
    `<section>
    <article id="bad"><picture><source srcset="large.jpg"><img src="original.jpg" srcset="small.jpg 1x" alt="Original" style="width: 100%"></picture><h2>Three killed in a shooting.</h2><p>Police investigate.</p></article>
    <article id="good"><img src="recovery.jpg"><h2>Cancer patient celebrates recovery.</h2><p>She returns home.</p></article>
    <article id="review"><img src="uncertain.jpg"><h2>Reports of an explosion remain unverified.</h2></article>
  </section>`,
  );
  const replacement = createImageReplacement(document, [testPhoto]);
  const detector = createPageDetector(document, {
    onResults: (matches) =>
      replacement.setMatches(matches.map((match) => match.elements)),
  });
  t.after(() => {
    detector.dispose();
    replacement.dispose();
  });
  detector.setEnabled(true);
  const image = document.querySelector<HTMLImageElement>('#bad img')!;
  assert.equal(image.src, testPhoto.src);
  assert.equal(replacement.count, 1);
  assert.equal(
    document.querySelector('#bad source')!.getAttribute('srcset'),
    null,
  );
  assert.equal(
    document.querySelector('#good img')!.getAttribute('src'),
    'recovery.jpg',
  );
  assert.equal(
    document.querySelector('#review img')!.getAttribute('src'),
    'uncertain.jpg',
  );
  assert.equal(detector.highlights, false);
  detector.setEnabled(false);
  assert.equal(image.getAttribute('src'), 'original.jpg');
  assert.equal(image.getAttribute('srcset'), 'small.jpg 1x');
  assert.equal(image.getAttribute('alt'), 'Original');
  assert.equal(image.getAttribute('style'), 'width: 100%');
  assert.equal(
    document.querySelector('#bad source')!.getAttribute('srcset'),
    'large.jpg',
  );
});

test('removed and reinserted images retain their actual originals', async (t) => {
  const document = page(
    t,
    '<article><img src="original.jpg"><h2>A fatal crash.</h2></article>',
  );
  const replacement = createImageReplacement(document, [testPhoto]);
  t.after(() => replacement.dispose());
  replacement.setMatches([[document.querySelector('h2')!]]);
  const image = document.querySelector('img')!;
  image.remove();
  await Promise.resolve();
  assert.equal(image.getAttribute('src'), 'original.jpg');
  assert.equal(replacement.count, 0);
  document.querySelector('article')!.prepend(image);
  await Promise.resolve();
  assert.equal(image.getAttribute('src'), testPhoto.src);
  replacement.dispose();
  assert.equal(image.getAttribute('src'), 'original.jpg');
});

test('cat toggles switch individual images and remember the choice across rescans and pause', async (t) => {
  const document = page(
    t,
    '<article><a href="/story"><picture><source srcset="large.jpg"><img src="original.jpg" srcset="small.jpg" alt="Original" width="300" height="160" style="border-radius:8px"></picture><h2>A fatal crash.</h2></a></article><article><img src="other.jpg"><h2>Three killed in a shooting.</h2></article>',
  );
  const replacement = createImageReplacement(document, [testPhoto]);
  t.after(() => replacement.dispose());
  const matches = [...document.querySelectorAll('h2')].map((heading) => [
    heading,
  ]);
  replacement.setMatches(matches);
  const image = document.querySelector('img')!;
  const controls = () =>
    document.querySelectorAll('[data-mewnich-image-control]');
  assert.equal(controls().length, 2);
  const button = controls()[0]!.shadowRoot!.querySelector('button')!;
  assert.equal(button.textContent, '😺');
  assert.equal(button.getAttribute('aria-label'), 'Show original image');
  // A lazy-load update just before switching must also survive restoration.
  image.setAttribute('src', 'latest.jpg');
  await Promise.resolve();
  let navigations = 0;
  document.querySelector('a')!.addEventListener('click', () => navigations++);
  button.click();
  assert.equal(button.textContent, '😿');
  assert.equal(button.getAttribute('aria-label'), 'Show replacement image');
  assert.equal(navigations, 0);
  assert.equal(replacement.count, 1);
  assert.equal(image.getAttribute('src'), 'latest.jpg');
  assert.equal(image.getAttribute('srcset'), 'small.jpg');
  assert.equal(image.getAttribute('alt'), 'Original');
  assert.equal(image.getAttribute('style'), 'border-radius:8px');
  assert.equal(
    document.querySelector('source')!.getAttribute('srcset'),
    'large.jpg',
  );
  assert.equal(controls().length, 2);
  assert.equal(controls()[0]!.shadowRoot!.querySelector('button'), button);
  assert.equal(document.querySelectorAll('img')[1]!.src, testPhoto.src);
  replacement.setMatches(matches);
  replacement.setMatches([]);
  assert.equal(controls().length, 0);
  replacement.setMatches(matches);
  await Promise.resolve();
  assert.equal(image.getAttribute('src'), 'latest.jpg');
  assert.equal(replacement.count, 1);
  const resumedButton = controls()[0]!.shadowRoot!.querySelector('button')!;
  assert.equal(resumedButton.textContent, '😿');
  // Site updates while showing the original become the next saved original.
  image.src = 'newer.jpg';
  document.querySelector('source')!.setAttribute('srcset', 'newer-large.jpg');
  image.style.borderRadius = '12px';
  resumedButton.click();
  assert.equal(image.getAttribute('src'), testPhoto.src);
  assert.equal(replacement.count, 2);
  assert.equal(resumedButton.textContent, '😺');
  resumedButton.click();
  assert.equal(image.getAttribute('src'), 'newer.jpg');
  assert.equal(
    document.querySelector('source')!.getAttribute('srcset'),
    'newer-large.jpg',
  );
  assert.equal(image.style.borderRadius, '12px');
  // Even when every image is original, its cat remains available to switch back.
  controls()[1]!.shadowRoot!.querySelector('button')!.click();
  assert.equal(replacement.count, 0);
  assert.equal(controls().length, 2);
  resumedButton.click();
  assert.equal(replacement.count, 1);
  assert.equal(image.getAttribute('src'), testPhoto.src);
  assert.equal(navigations, 0);
  replacement.dispose();
  assert.equal(controls().length, 0);
  assert.equal(
    document.querySelectorAll('img')[1]!.getAttribute('src'),
    'other.jpg',
  );
});

test('original images keep their fitted box until loading finishes, including cached loads and failures', async (t) => {
  const document = page(
    t,
    '<article><picture><source srcset="wide.jpg"><img src="original.jpg" width="1280" height="560" style="border-radius:8px"></picture><h2>A fatal crash.</h2></article>',
  );
  const image = document.querySelector('img')!;
  image.getClientRects = () =>
    [{ width: 1024, height: 448 }] as unknown as DOMRectList;
  let complete = true;
  let currentSrc = testPhoto.src;
  Object.defineProperty(image, 'complete', { get: () => complete });
  Object.defineProperty(image, 'currentSrc', { get: () => currentSrc });
  const replacement = createImageReplacement(document, [testPhoto]);
  t.after(() => replacement.dispose());
  replacement.setMatches([[document.querySelector('h2')!]]);
  const button = document
    .querySelector('[data-mewnich-image-control]')!
    .shadowRoot!.querySelector('button')!;
  button.click();
  // A queued event for the old cat must not remove the fitted box.
  image.dispatchEvent(new document.defaultView!.Event('load'));
  await Promise.resolve();
  assert.equal(image.style.aspectRatio, '1280 / 560');
  complete = false;
  currentSrc = '';
  assert.equal(image.getAttribute('src'), 'original.jpg');
  assert.equal(
    document.querySelector('source')!.getAttribute('srcset'),
    'wide.jpg',
  );
  assert.equal(button.textContent, '😿');
  assert.equal(replacement.count, 0);
  assert.equal(image.style.objectFit, 'cover');
  // Preserve a site update made while the original is still downloading.
  image.style.borderRadius = '12px';
  complete = true;
  currentSrc = 'https://news.test/wide.jpg';
  image.dispatchEvent(new document.defaultView!.Event('load'));
  assert.equal(image.style.aspectRatio, '');
  assert.equal(image.style.objectFit, '');
  assert.equal(image.style.borderRadius, '12px');
  // Cached originals can finish without a new load event.
  button.click();
  currentSrc = testPhoto.src;
  button.click();
  currentSrc = 'https://news.test/wide.jpg';
  await Promise.resolve();
  assert.equal(image.style.aspectRatio, '');
  // Failed originals also release listeners and restore the site's styles.
  button.click();
  complete = false;
  button.click();
  complete = true;
  image.dispatchEvent(new document.defaultView!.Event('error'));
  assert.equal(image.style.aspectRatio, '');
});

test('a pending original cannot remove replacement sizing after a rapid toggle, removal, or dispose', async (t) => {
  const document = page(
    t,
    '<article><img src="original.jpg" width="1280" height="560"><h2>A fatal crash.</h2></article>',
  );
  const image = document.querySelector('img')!;
  image.getClientRects = () =>
    [{ width: 1024, height: 448 }] as unknown as DOMRectList;
  let complete = false;
  Object.defineProperty(image, 'complete', { get: () => complete });
  const replacement = createImageReplacement(document, [testPhoto]);
  t.after(() => replacement.dispose());
  const matches = [[document.querySelector('h2')!]];
  replacement.setMatches(matches);
  const button = document
    .querySelector('[data-mewnich-image-control]')!
    .shadowRoot!.querySelector('button')!;
  button.click();
  button.click();
  complete = true;
  image.dispatchEvent(new document.defaultView!.Event('load'));
  await Promise.resolve();
  assert.equal(image.style.aspectRatio, '1280 / 560');
  assert.equal(image.getAttribute('src'), testPhoto.src);
  complete = false;
  button.click();
  image.remove();
  await Promise.resolve();
  assert.equal(image.getAttribute('style'), null);
  document.querySelector('article')!.prepend(image);
  await Promise.resolve();
  document
    .querySelector('[data-mewnich-image-control]')!
    .shadowRoot!.querySelector('button')!
    .click();
  replacement.setMatches([]);
  assert.equal(image.style.aspectRatio, '1280 / 560');
  replacement.dispose();
  complete = true;
  image.dispatchEvent(new document.defaultView!.Event('load'));
  assert.equal(image.getAttribute('style'), null);
});

test('lazy-loaded image and picture updates are restored to the latest site values', async (t) => {
  const document = page(
    t,
    '<article><picture><source srcset="first-large.jpg"><img src="first.jpg"></picture><h2>A fatal crash.</h2></article>',
  );
  const replacement = createImageReplacement(document, [testPhoto]);
  t.after(() => replacement.dispose());
  replacement.setMatches([[document.querySelector('h2')!]]);
  const image = document.querySelector('img')!;
  const source = document.querySelector('source')!;
  image.setAttribute('src', 'second.jpg');
  image.setAttribute('srcset', 'second-small.jpg 1x');
  source.setAttribute('srcset', 'second-large.jpg');
  await Promise.resolve();
  assert.equal(image.getAttribute('src'), testPhoto.src);
  assert.equal(source.getAttribute('srcset'), null);
  replacement.setMatches([]);
  assert.equal(image.getAttribute('src'), 'second.jpg');
  assert.equal(image.getAttribute('srcset'), 'second-small.jpg 1x');
  assert.equal(source.getAttribute('srcset'), 'second-large.jpg');
});

test('ambiguous containers and navigation images are never borrowed for a flagged paragraph', (t) => {
  const document = page(
    t,
    '<nav><img src="logo.jpg"></nav><section><p>A fatal crash.</p><div><h2>Other story</h2><img src="other.jpg"></div><div><h2>Another story</h2></div></section>',
  );
  const replacement = createImageReplacement(document, [testPhoto]);
  t.after(() => replacement.dispose());
  replacement.setMatches([[document.querySelector('p')!]]);
  assert.equal(replacement.count, 0);
  assert.equal(
    document.querySelector('nav img')!.getAttribute('src'),
    'logo.jpg',
  );
  assert.equal(
    document.querySelector('section img')!.getAttribute('src'),
    'other.jpg',
  );
});

test('inserting and changing extension widgets and image controls never restarts a page scan', async (t) => {
  const document = page(t, '<p>A fatal crash.</p>');
  let completions = 0;
  const detector = createPageDetector(document, {
    onResults: () => {
      completions++;
    },
  });
  t.after(() => detector.dispose());
  detector.setEnabled(true);
  const widget = document.createElement('div');
  widget.setAttribute('data-mewnich-widget', 'true');
  widget.textContent = 'Three killed in another shooting.';
  document.body.append(widget);
  await Promise.resolve();
  widget.textContent = 'Cancer and war';
  widget.style.top = '10px';
  const control = document.createElement('div');
  control.setAttribute('data-mewnich-image-control', '');
  control.textContent = 'Show original image';
  document.body.append(control);
  await Promise.resolve();
  control.style.left = '20px';
  control.remove();
  await Promise.resolve();
  assert.equal(detector.getSnapshot().flaggedPassages, 1);
  assert.equal(detector.getSnapshot().scannedPassages, 1);
  assert.equal(completions, 1);
});

test('replacement photos cycle through a shuffled collection and stay stable across rescans and pause', (t) => {
  const document = page(
    t,
    Array.from(
      { length: photos.length * 2 + 1 },
      (_, index) =>
        `<article><img src="original-${index}.jpg"><h2>A fatal crash.</h2></article>`,
    ).join(''),
  );
  const replacement = createImageReplacement(document, photos);
  t.after(() => replacement.dispose());
  const matches = [...document.querySelectorAll('h2')].map((element) => [
    element,
  ]);
  replacement.setMatches(matches);
  const sources = () =>
    [...document.querySelectorAll('img')].map((image) => image.src);
  const initial = sources();
  assert.equal(new Set(initial.slice(0, photos.length)).size, photos.length);
  assert.equal(
    new Set(initial.slice(photos.length, photos.length * 2)).size,
    photos.length,
  );
  assert.notEqual(initial[photos.length - 1], initial[photos.length]);
  assert.equal(replacement.count, photos.length * 2 + 1);
  replacement.setMatches(matches);
  assert.deepEqual(sources(), initial);
  replacement.setMatches([]);
  assert.equal(
    document.querySelector('img')!.getAttribute('src'),
    'original-0.jpg',
  );
  replacement.setMatches(matches);
  assert.deepEqual(sources(), initial);
  for (const image of document.querySelectorAll('img'))
    assert.equal(
      image.alt,
      photos.find((photo) => photo.src === image.src)!.alt,
    );
});

test('visible flagged groups ignore offscreen text, count duplicates once, and clear on hide or disposal', (t) => {
  const document = page(
    t,
    '<h2 id="a">A fatal crash.</h2><p id="b">Three people killed.</p><h2 id="c">An earthquake.</h2>',
  );
  let hidden = false;
  Object.defineProperty(document, 'hidden', { get: () => hidden });
  const observed = new Set<Element>();
  let deliver: (
    entries: {
      target: Element;
      isIntersecting: boolean;
      intersectionRatio: number;
    }[],
  ) => void = () => {};
  Object.defineProperty(document.defaultView!, 'IntersectionObserver', {
    value: class {
      constructor(callback: typeof deliver) {
        deliver = callback;
      }
      observe(element: Element) {
        observed.add(element);
      }
      unobserve(element: Element) {
        observed.delete(element);
      }
      disconnect() {
        observed.clear();
      }
    },
  });
  let visible = 0;
  const tracker = createVisiblePassages(document, (count) => {
    visible = count;
  });
  t.after(() => tracker.dispose());
  const a = document.querySelector('#a')!,
    b = document.querySelector('#b')!,
    c = document.querySelector('#c')!;
  tracker.setMatches([[a, b], [c]]);
  assert.equal(visible, 0);
  assert.equal(observed.size, 3);
  const entry = (target: Element, ratio: number) => ({
    target,
    isIntersecting: ratio > 0,
    intersectionRatio: ratio,
  });
  deliver([entry(a, 1), entry(b, 1), entry(c, 0.01)]);
  assert.equal(visible, 1);
  deliver([entry(c, 1)]);
  assert.equal(visible, 2);
  hidden = true;
  document.dispatchEvent(new document.defaultView!.Event('visibilitychange'));
  assert.equal(visible, 0);
  hidden = false;
  document.dispatchEvent(new document.defaultView!.Event('visibilitychange'));
  assert.equal(visible, 2);
  tracker.setMatches([[c]]);
  assert.equal(visible, 1);
  deliver([entry(a, 1)]); // An old observer callback cannot revive a removed flag.
  assert.equal(visible, 1);
  tracker.dispose();
  assert.equal(visible, 0);
  assert.equal(observed.size, 0);
});

test('a media player adding its own headings does not restore a flagged news image', async (t) => {
  const document = page(
    t,
    `<div class="teaser"><div class="teaser__media"><picture><source srcset="original.webp"><img src="original.jpg"></picture></div><div class="columns"><a href="/news"><div class="teaser__teaserinfo"><div class="teaser__head"><h3>Bei einem Angriff wurden zwei Menschen getötet.</h3><p>Die Polizei untersucht den Angriff.</p></div></div></a></div></div>`,
  );
  const replacement = createImageReplacement(document, [testPhoto]);
  t.after(() => replacement.dispose());
  replacement.setMatches([
    [document.querySelector('h3')!, document.querySelector('p')!],
  ]);
  const image = document.querySelector('img')!;
  assert.equal(image.getAttribute('src'), testPhoto.src);
  const player = document.createElement('div');
  player.className = 'player';
  player.innerHTML =
    '<div role="heading" aria-level="1">Audio title</div><h2>Menü</h2><div role="toolbar"><h3>Playback settings</h3></div>';
  document.querySelector('.teaser__media')!.append(player);
  await Promise.resolve();
  assert.equal(image.getAttribute('src'), testPhoto.src);
  assert.equal(document.querySelector('source')!.getAttribute('srcset'), null);
  assert.equal(replacement.count, 1);
  replacement.setMatches([]);
  assert.equal(image.getAttribute('src'), 'original.jpg');
  assert.equal(
    document.querySelector('source')!.getAttribute('srcset'),
    'original.webp',
  );
});

test('replacement photos preserve wide news image proportions and restore site styles', (t) => {
  const document = page(
    t,
    '<article><img src="wide.jpg" width="1280" height="560" style="border-radius: 8px"><h2>A fatal crash.</h2></article>',
  );
  const replacement = createImageReplacement(document, [testPhoto]);
  t.after(() => replacement.dispose());
  const image = document.querySelector('img')!;
  const matches = [[document.querySelector('h2')!]];
  replacement.setMatches(matches);
  assert.equal(image.style.aspectRatio, '1280 / 560');
  assert.equal(image.style.objectFit, 'cover');
  assert.equal(image.style.objectPosition, testPhoto.objectPosition);
  replacement.setMatches([]);
  assert.equal(image.getAttribute('style'), 'border-radius: 8px');
  replacement.setMatches(matches);
  image.style.borderRadius = '12px';
  replacement.setMatches([]);
  assert.equal(image.style.borderRadius, '12px');
  assert.equal(image.style.aspectRatio, '');
  assert.equal(image.style.objectFit, '');
  assert.equal(image.style.objectPosition, '');
});

test('display:contents wrappers retain visible text even though checkVisibility returns false', (t) => {
  const document = page(
    t,
    '<div id="layout" style="display:contents"><p>A fatal crash.</p></div><div id="hidden" style="display:contents;visibility:hidden"><p>A fatal crash elsewhere.</p></div>',
  );
  for (const element of document.querySelectorAll('#layout,#hidden'))
    Object.defineProperty(element, 'checkVisibility', { value: () => false });
  assert.equal(scanPageText(document).matches.length, 1);
});

test('Google results keep each snippet with its headline, without flagging queries or replacing favicons', (t) => {
  const dom = new JSDOM(
    readFileSync(new URL('./fixtures/search.html', import.meta.url), 'utf8'),
    { url: 'https://www.google.com/search?q=murder+war&hl=en' },
  );
  t.after(() => dom.window.close());
  const document = dom.window.document;
  const scan = scanPageText(document);
  assert.equal(scan.matches.length, 2);
  assert.ok(
    scan.matches.some((match) =>
      match.passage.text.includes('Police investigate'),
    ),
  );
  const replacement = createImageReplacement(document, [testPhoto]);
  t.after(() => replacement.dispose());
  replacement.setMatches(scan.matches.map((match) => match.elements));
  assert.equal(replacement.count, 2);
  assert.equal(
    document.querySelector('#harm-en .thumbnail')!.getAttribute('src'),
    testPhoto.src,
  );
  assert.equal(
    document.querySelector('.favicon')!.getAttribute('src'),
    '/photo.svg?favicon',
  );
  assert.equal(
    document.querySelector('#recovery-en img')!.getAttribute('src'),
    '/photo.svg?recovery-en',
  );
  assert.equal(
    document.querySelector('#recovery-de img')!.getAttribute('src'),
    '/photo.svg?recovery-de',
  );
});

test('Google consent and challenge pages do not classify the echoed search query', (t) => {
  for (const url of [
    'https://www.google.com/sorry/index?continue=war',
    'https://consent.google.com/m?continue=war',
    'https://www.google.de/',
    'https://www.google.com/search?q=murder',
  ]) {
    const dom = new JSDOM('<p>Search: three killed in a shooting.</p>', {
      url,
    });
    t.after(() => dom.window.close());
    assert.equal(scanPageText(dom.window.document).scannedPassages, 0);
  }
});

test('category headings do not stop a single news card from replacing its image', (t) => {
  const document = page(
    t,
    '<section><article><img src="bad.jpg"><div><h3 class="slug"><a>World news</a></h3><h2>A fatal crash.</h2><p>Police investigate.</p></div></article><article><img src="good.jpg"><h2>A new library opens.</h2></article></section>',
  );
  const replacement = createImageReplacement(document, [testPhoto]);
  t.after(() => replacement.dispose());
  const scan = scanPageText(document);
  assert.equal(scan.matches.length, 1);
  replacement.setMatches(scan.matches.map((match) => match.elements));
  assert.equal(
    document.querySelector('img')!.getAttribute('src'),
    testPhoto.src,
  );
  assert.equal(
    document.querySelectorAll('img')[1]!.getAttribute('src'),
    'good.jpg',
  );
});

test('lazy photographs use their reserved figure proportions rather than an alt-text placeholder', (t) => {
  const document = page(
    t,
    '<article><figure style="aspect-ratio:16/7"><img src="lazy.jpg"></figure><h2>A fatal crash.</h2></article>',
  );
  const image = document.querySelector('img')!;
  const figure = document.querySelector('figure')!;
  image.getBoundingClientRect = () => ({ width: 1000, height: 16 }) as DOMRect;
  figure.getBoundingClientRect = () =>
    ({ width: 1000, height: 437.5 }) as DOMRect;
  const replacement = createImageReplacement(document, [testPhoto]);
  t.after(() => replacement.dispose());
  replacement.setMatches([[document.querySelector('h2')!]]);
  assert.equal(image.style.aspectRatio, '1000 / 437.5');
  assert.equal(image.style.objectFit, 'cover');
  replacement.dispose();
  assert.equal(image.getAttribute('style'), null);
});

test('unloaded absolute images fill a padded frame without changing its layout', (t) => {
  const document = page(
    t,
    '<article><picture style="display:block;position:relative;padding-top:43.75%"><img src="lazy.jpg" style="position:absolute;width:100%;height:auto"></picture><h2>A fatal crash.</h2></article>',
  );
  const image = document.querySelector('img')!;
  const frame = document.querySelector('picture')!;
  const frameStyle = frame.getAttribute('style');
  const original = image.getAttribute('style');
  image.getBoundingClientRect = () => ({ width: 1024, height: 0 }) as DOMRect;
  frame.getBoundingClientRect = () => ({ width: 1024, height: 448 }) as DOMRect;
  const replacement = createImageReplacement(document, [testPhoto]);
  t.after(() => replacement.dispose());
  replacement.setMatches([[document.querySelector('h2')!]]);
  assert.equal(image.style.aspectRatio, '1024 / 448');
  assert.equal(image.style.width, '100%');
  assert.equal(image.style.height, '100%');
  assert.equal(image.style.getPropertyPriority('height'), 'important');
  assert.equal(image.style.objectFit, 'cover');
  assert.equal(frame.getAttribute('style'), frameStyle);
  replacement.setMatches([]);
  assert.equal(image.getAttribute('style'), original);
});

test('a scoped Google result root still respects hidden ancestors', (t) => {
  for (const attribute of [
    'hidden',
    'inert',
    'aria-hidden="true"',
    'contenteditable="true"',
  ]) {
    const dom = new JSDOM(
      `<div ${attribute}><div id="search"><h3>A fatal crash.</h3></div></div>`,
      { url: 'https://www.google.de/search?q=news' },
    );
    t.after(() => dom.window.close());
    assert.equal(scanPageText(dom.window.document).scannedPassages, 0);
  }
});
