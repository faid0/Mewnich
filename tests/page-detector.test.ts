import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { JSDOM } from 'jsdom';
import { readFileSync } from 'node:fs';
import { createPageDetector, scanPageText } from '../utils/page-detector.ts';
import { extractPageText } from '../utils/text-extraction.ts';
import { maxTextLength } from '../shared/classification.ts';
import {
  createImageReplacement,
  catImage,
} from '../utils/image-replacement.ts';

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
  await Promise.resolve();
  assert.equal(signal?.aborted, false);
  assert.equal(detector.mode, 'model');
  assert.equal(calls, 1);
  release();
  await Promise.resolve();
  assert.equal(detector.getSnapshot().flaggedPassages, 1);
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
  const replacement = createImageReplacement(document);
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
  assert.equal(image.src, catImage);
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
  const replacement = createImageReplacement(document);
  t.after(() => replacement.dispose());
  replacement.setMatches([[document.querySelector('h2')!]]);
  const image = document.querySelector('img')!;
  image.remove();
  await Promise.resolve();
  assert.equal(image.getAttribute('src'), 'original.jpg');
  assert.equal(replacement.count, 0);
  document.querySelector('article')!.prepend(image);
  await Promise.resolve();
  assert.equal(image.getAttribute('src'), catImage);
  replacement.dispose();
  assert.equal(image.getAttribute('src'), 'original.jpg');
});

test('lazy-loaded image and picture updates are restored to the latest site values', async (t) => {
  const document = page(
    t,
    '<article><picture><source srcset="first-large.jpg"><img src="first.jpg"></picture><h2>A fatal crash.</h2></article>',
  );
  const replacement = createImageReplacement(document);
  t.after(() => replacement.dispose());
  replacement.setMatches([[document.querySelector('h2')!]]);
  const image = document.querySelector('img')!;
  const source = document.querySelector('source')!;
  image.setAttribute('src', 'second.jpg');
  image.setAttribute('srcset', 'second-small.jpg 1x');
  source.setAttribute('srcset', 'second-large.jpg');
  await Promise.resolve();
  assert.equal(image.getAttribute('src'), catImage);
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
  const replacement = createImageReplacement(document);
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

test('inserting and changing extension widgets never restarts a page scan', async (t) => {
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
  await Promise.resolve();
  assert.equal(detector.getSnapshot().flaggedPassages, 1);
  assert.equal(detector.getSnapshot().scannedPassages, 1);
  assert.equal(completions, 1);
});
