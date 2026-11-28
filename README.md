# Mewnich

A browser extension that brings positivity to a world of negative news by replacing upsetting images with cute cats and sharing uplifting news from Munich.

Built with [WXT](https://wxt.dev/), TypeScript, and plain HTML/CSS. One codebase produces Manifest V3 extensions for Chrome and Firefox.

## Requirements

- Node.js 22.12 or newer (`nvm use` selects Node 22).
- npm.
- Chrome and/or Firefox (Firefox 140 or newer).

## Development

```sh
npm install
npm run dev          # Chrome
npm run dev:firefox  # Firefox
```

WXT opens a separate browser profile with the extension installed and reloads it as files change. Open an ordinary HTTP/HTTPS page to run the content script; browser settings pages and extension stores restrict extension scripts.

Firefox development uses a dedicated profile in `.wxt/firefox-profile`, created automatically and ignored by Git. This avoids the **Profile Missing** error with Snap Firefox, whose private `/tmp` cannot access the temporary profile normally created by `web-ext`. Settings in this development profile persist between runs. Close the development Firefox window before starting it again. You can override the profile in your own `web-ext.config.ts`.

## Build and load manually

```sh
npm run build
npm run build:firefox
```

- **Chrome:** Open `chrome://extensions`, enable **Developer mode**, choose **Load unpacked**, and select `.output/chrome-mv3`.
- **Firefox:** Open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on**, and select `.output/firefox-mv3/manifest.json`. The temporary installation lasts until Firefox closes. If Firefox requests website access, grant it for the page being tested.

Refresh existing web pages after manually loading or reloading the extension.

## Checks and packaging

```sh
npm run check         # Generate WXT types and check TypeScript
npm test              # Classifier and page-detector regression tests
npm run evaluate      # Compare context rules with the previous keyword detector
npm run format:check  # Check formatting
npm run format        # Apply formatting
npm run zip           # Package Chrome build
npm run zip:firefox   # Package Firefox build and source archive
```

For the optional browser smoke test, point to a Chromium build that supports loading unpacked extensions:

```sh
CHROMIUM_PATH=/path/to/chromium npm run test:browser
```

The test builds Chrome, opens a temporary profile and local fixture server, exercises the popup and page updates, and removes the profile afterward. It uses `playwright-core` without automatically downloading a browser.

Builds and zip archives are written to `.output/`, which is ignored by Git. Store publication and signing are separate steps.

## Project layout

```text
entrypoints/
  background.ts       Toolbar ON/OFF badge
  content.ts          Page-wide text detection and popup messaging
  popup/              Saved on/off switch, results, optional highlights
assets/
  detection.css       Optional passage highlighting
utils/
  settings.ts         Typed local settings shared by all three contexts
  topic-rules.ts      English/German topic signals and categories
  news-classifier.ts  Context rules: flag, leave, or review
  text-extraction.ts  Readable text, headline/summary grouping, deduplication
  page-detector.ts    Batched scans, tab-local cache, updates, highlights
shared/                 Classification types and framing labels
evaluation/             Labeled examples and the previous keyword baseline
tests/                  Classifier, DOM behavior, and a browser demo fixture
scripts/                Demo server, evaluation, and optional browser smoke test
wxt.config.ts           Extension metadata, permissions, browser configuration
```

WXT generates `manifest.json` from the configuration and entrypoints. For Firefox, it generates a background script instead of Chrome's service worker.

## Current behavior

The popup saves the enabled state on this device. The background script displays an ON/OFF badge. When enabled, the content script scans readable text across the page: headlines, paragraphs, lists, and ordinary text containers. Images are not needed for detection.

Open the popup to see potentially distressing passages and their explanations. **Highlight passages** adds a temporary outline and tint. Pausing clears highlights and the text cache. The detector follows inserted, removed, edited, and newly visible text. **Rescan** extracts the current page again, reusing assessments for unchanged text.

### How a decision is made

1. **Extract readable text.** When a small container has a single headline, combine it with up to two following summary blocks in that container. Neighboring cards stay separate. Other paragraphs and ordinary text containers are still scanned independently, without needing an image.
2. **Identify topics.** English/German rules recognize violence, disasters, serious accidents, illness, death/injury, and financial hardship. Ambiguous words need supporting evidence in the same sentence; negated matches and common idioms are handled separately.
3. **Check framing.** Recovery, reunion, rescue, rebuilding, fiction, history, and advice can change the decision. Fresh harm takes priority over earlier hope. Conflicting outcomes and explicitly unconfirmed reports go to **mixed or uncertain passages**, rather than being highlighted automatically.
4. **Return a decision.** `flag` means potentially distressing; `leave` means no automatic flag; `review` means mixed or uncertain. The topic remains available even when the verdict changes. These are rule explanations, not confidence percentages.

For the six CNN excerpts you supplied, the expected flags are **#2 (rape), #3 (explosion/injuries), and #6 (double murder)**. The healing/recovery excerpts (#1 and #4) and family reunion (#5) stay unflagged.

**No LLM, model weights, model download, or backend is used. Model assets: 0 MB.** A compact multilingual model tested during development was not reliable enough on these examples, so this implementation uses explicit context rules. Any future model must keep the combined model assets **strictly below 200 MB** and demonstrate an improvement against labeled examples before being integrated. The removed experimental model runtimes are not dependencies.

### Limits and privacy

This is a rule-based prototype, not general semantic understanding. It can miss paraphrases, misread complicated negation, quotations or mixed events, and misunderstand page structure. It supports English and German. A `leave` result does not establish that a passage is safe. In the curated set, some positive stories receive a neutral or recovery label while still getting the intended `leave` decision.

Hidden content, navigation, scripts, code snippets, and editable fields are skipped. Only the top-level document is scanned; iframe and shadow-root text, text drawn in images/canvas, and CSS-generated text are not covered. Headline grouping is conservative and depends on the site's markup; only short summaries are combined, not a full article. A scan stops after 20,000 visited nodes, 2.7 million collected characters, or 1,500 extracted chunks and reports when that limit is reached. Text chunks are at most 1,800 characters, and classification yields between batches of 40 passages. Exact duplicate text is counted once, with every matching occurrence highlighted. Different headlines about the same story can still count separately. Counts describe text units, not unique articles.

The popup displays the first 20 flags and first 10 review passages, while retaining their total counts. A tab-local cache holds at most 2,000 assessments, is never persisted, and is cleared on pause or disposal. Text or language edits get new assessments. A new scan, pause, or disposal cancels unfinished batches so stale results cannot return later.

The only API permission is `storage`. The content script matches HTTP/HTTPS pages; browser site-access settings still apply. Text and results stay in the tab's memory and are never sent to a server or saved to extension storage. There are no application network requests, analytics, credentials, or backend services. The Firefox manifest declares no data collection; revisit this if a future feature transmits data. Image replacement is still a later stage.

### Evaluation

`npm run evaluate` compares the previous keyword detector with the current context rules on **86 curated examples**: your six CNN excerpts and 80 synthetic English/German headlines. It reports flag precision/recall, false flags, missed flags, decision agreement, and framing agreement separately. These examples were used during development and are regression checks, **not a held-out or representative news benchmark**. They do not establish accuracy on live news pages. Add examples in `evaluation/cases.ts` when a real mistake is found; keep the expected decision separate from the expected framing.

`npm test` also covers negation, real harm around fictional material, recovery followed by deaths, grouping/isolation, duplicate highlights, text/language changes, cache reuse, scan limits, and cancellation during batching.

## Try detection locally

Run the extension in one terminal, then start the fixture server in another:

```sh
npm run dev:firefox   # Or npm run dev for Chrome
npm run demo
```

Open `http://127.0.0.1:4173` in the development browser. The demo uses the six CNN examples, with some headlines and summaries split across elements. Expect **three flags and two mixed/uncertain passages**. Open Mewnich, inspect both lists, and choose **Highlight passages**. Only flagged stories get highlighted. Click **Add a new passage** to add an earthquake report: the flag count becomes four. Pause Mewnich to clear highlights. Refresh the page after manually reloading an extension build.

## Next stage

- Collect more labeled real-page examples and evaluate any future model below the 200 MB asset limit.
- Decide which images should be replaced and where cat images come from.
- Add image discovery and replacement in `entrypoints/content.ts`.
- Handle lazy-loaded images, `srcset`, and dynamically inserted content.
- Add a website allowlist or exclusions and restore images when paused.
- Add final extension icons before store distribution.

If an external AI or news API needs a secret, keep that secret on a backend; extension bundles are readable by users.
