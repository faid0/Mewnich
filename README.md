# Mewnich

A Chrome/Firefox extension that detects potentially distressing English and German text, replaces associated article images with cats, and offers an optional Cat Runner game and Homer good-news widget. Detection runs locally and can explain and highlight passages.

Built with [WXT](https://wxt.dev/), TypeScript, and plain HTML/CSS.

## Get started

Requires Node.js 22.12+ (`nvm use`) and Chrome or Firefox 140+.

```sh
npm install
npm run dev          # Chrome
# npm run dev:firefox
```

Rules work immediately. To try **Small model (experimental)**, download its pinned assets, then restart the development browser:

```sh
npm run model:setup
```

This downloads and verifies about **135 MB** into ignored `.cache/model/encoder/`. The small trained head is already in `model/head.json`; setup does not retrain it. Builds copy the model into the extension for offline use. No model downloads or remote inference happen while browsing. All model assets together remain strictly below **200 MB**.

Open a normal web page, then the Mewnich popup. Choose a detection method and optionally **Highlight passages**. Rules are the default; model failures are shown explicitly. Confirmed flags replace associated article images automatically; highlighting is independent. Recovery and uncertain passages keep their images. Pause to restore images, clear highlights, and remove widgets. The two widget toggles are saved independently.

For a local demo, run `npm run demo` and open `http://127.0.0.1:4173` in the development browser. With Rules, expect **three flags and two passages for review**. The demo includes recovery stories that should stay unflagged and a button to insert another passage.

Open `http://127.0.0.1:4173/images` to try responsive image replacement. With Rules, expect **two flags and two replaced images**; the recovery story and unconfirmed report stay unchanged. Both demos use actual classification rather than preassigned image flags. Widgets can appear on flagged text-only pages too.

## Build and check

```sh
npm run check          # TypeScript
npm test               # Classifier, model contract, and DOM regressions
npm run evaluate       # Current rules on all evaluation examples
npm run evaluate:model # Compare rules and model (requires model setup)
npm run format:check
npm run build          # .output/chrome-mv3
npm run build:firefox  # .output/firefox-mv3
```

Load the Chrome directory through `chrome://extensions` → **Developer mode** → **Load unpacked**. For Firefox, open `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on** and select the build's `manifest.json`. Refresh existing pages after loading or reloading the extension. Browser settings pages and extension stores restrict content scripts.

`npm run zip` and `npm run zip:firefox` create archives in ignored `.output/`.

For an optional browser smoke test after model setup:

```sh
CHROMIUM_PATH=/path/to/chromium npm run test:browser
```

Use a Chromium build that supports unpacked extensions. The test uses a temporary profile and local fixture server to check both engines, popup controls, live updates, highlights, pause/resume, German detection, browser/offline model agreement, responsive image restoration, widgets, and cached/offline news. RSS responses are mocked and unexpected external requests fail the test. `playwright-core` does not download a browser automatically. Set `SCREENSHOT_PATH=/tmp/mewnich-popup.png` to save a popup screenshot.

## Find your way around

| Location                                            | Purpose                                                          |
| --------------------------------------------------- | ---------------------------------------------------------------- |
| `entrypoints/content.ts`                            | Starts/stops the detector and handles popup requests             |
| `utils/page-detector.ts`                            | Scan lifecycle, batching, cache, live updates, highlights        |
| `utils/text-extraction.ts`                          | Readable text, headline/summary grouping, deduplication          |
| `utils/image-replacement.ts`                        | Article image association, replacement, and original attributes  |
| `utils/page-widgets.ts`                             | Shadow-root widget hosts, iframe lifecycle, dismiss/minimize     |
| `utils/good-news.ts`                                | RSS/Atom parsing, shared context filtering, topic ranking        |
| `entrypoints/cat-runner/`, `entrypoints/good-news/` | Game and Homer widget pages                                      |
| `utils/news-classifier.ts`, `utils/topic-rules.ts`  | English/German context rules                                     |
| `model/browser-runtime.ts`, `model/classifier.ts`   | Local encoder inference and learned classification head          |
| `entrypoints/background.ts`                         | Shared model requests, feed fetching/cache, and toolbar badge    |
| `entrypoints/popup/`, `assets/detection.css`        | Popup UI and page highlights                                     |
| `shared/`, `utils/settings.ts`                      | Common types, messages, labels, saved settings                   |
| `model/training-data.ts`, `scripts/`                | Optional retraining, evaluation, downloads, demo, browser checks |
| `evaluation/`, `tests/`                             | Labeled examples, model report, and regression tests             |

Start with `content.ts` → `page-detector.ts` → `text-extraction.ts`. A scan passes the extracted text to either the rules or the model; both return the same `flag`, `leave`, or `review` decision. Only flags are highlighted.

Tests are grouped into three files: `news-classifier.test.ts` checks text decisions, context, and feed parsing/filtering; `model.test.ts` checks model files, size limits, messages, and separation of training/evaluation data; `page-detector.test.ts` checks DOM extraction, updates, highlights, image restoration, and scan cancellation. Files under `evaluation/` contain example data and the comparison report.

Training data and evaluation examples account for much of the repository's size. They are development inputs; they are not included in the extension. Large downloaded weights live in `.cache/`, generated browser packages in `.output/`, and WXT's types/profile in `.wxt/`. The small head is versioned so the experiment can be reproduced. Run `npm run model:train` only when intentionally changing the training examples or settings.

## How detection works

Both engines share readable-text extraction, headline/summary grouping, deduplication, the popup, and highlights. A small container with one headline can contribute up to two following summary blocks. Neighboring cards stay separate; remaining text is checked independently. Exact duplicates count once, with all occurrences highlighted. Counts describe text units, not unique articles.

| Framing                                         | Decision |
| ----------------------------------------------- | -------- |
| Harmful development                             | `flag`   |
| Positive development, recovery, neutral context | `leave`  |
| Mixed or uncertain context                      | `review` |

**Rules** identify English/German topics with regular expressions, fixed evidence weights, and context patterns for negation, recovery, rescue, reunion, fiction, and uncertainty. Strong signals can flag a sentence; ambiguous signals need support from another topic. Repetition does not increase the evidence. Explanations include matched words.

**Small model** uses [Transformers.js](https://huggingface.co/docs/transformers.js/index) to run a quantized [multilingual MiniLM encoder](https://huggingface.co/Xenova/paraphrase-multilingual-MiniLM-L12-v2) with CPU WebAssembly in the extension background. Each passage becomes a normalized vector of 384 numbers. A logistic regression head, trained with `ml-logistic-regression`, maps that vector to a framing label. It checks text even without known keywords. Explanations name the predicted class. The model does not generate text or call an LLM service.

The encoder is pretrained and frozen. Only the head is trained here, using 198 synthetic examples and 54 separate validation examples to select duration and score/margin thresholds. Matching English/German translations stay in the same split. Both evaluation sets are excluded from fitting and selection. `npm run model:train` reproduces the head and [training report](model/training-report.json).

Training, evaluation, and the browser use the same WASM backend. Each passage is encoded separately so dynamic quantization and padding cannot make its prediction depend on neighboring passages in a request. Model scores are not calibrated probabilities. Rules remain the default, and model failures are shown without silently switching engines.

## Evaluation

`npm run evaluate` checks current rules on all 126 examples. `npm run evaluate:model` compares both engines and writes the [detailed report](evaluation/model-report.json), including expected and predicted decisions.

| Evaluation set                           |  Rules correct |   Model correct |
| ---------------------------------------- | -------------: | --------------: |
| Original examples, used to develop rules |          86/86 |           81/86 |
| Additional synthetic examples            |           8/40 |           35/40 |
| English, combined                        |          51/66 |           59/66 |
| German, combined                         |          43/60 |           57/60 |
| Combined                                 | 94/126 (74.6%) | 116/126 (92.1%) |

Automatic-flag precision/recall are 90.5%/64.4% for rules and 94.7%/91.5% for the model. The model makes three false flags and misses five required flags; rules make four false flags and miss twenty-one. A required flag sent to review counts as a miss.

For the six original CNN excerpts, rules flag #2/#3/#6. The model leaves #1/#4/#5, flags #3/#6, and sends #2 (rape) to review, a known weakness. Demo counts can differ because headlines and summaries are grouped.

The six CNN excerpts were supplied by the user; the other examples were authored for this experiment and are synthetic. The 40 cases in `evaluation/additional-cases.ts` explore paraphrases and tricky context. They do not come from a hackathon challenge or an external dataset. The model did not train on the evaluation examples; the rules were developed against the original set. These figures are not a representative live-news benchmark or evidence of performance on complete live pages. A `leave` result does not establish that a passage is safe.

## Limits and privacy

Image association stays within nearby containers with at most one heading and up to four images. Ambiguous multi-story containers, navigation, and small icons are skipped. It does not identify what an image depicts. Replacement handles `src`, `srcset`, and `<picture>` sources, tracks later site updates, and restores original attributes on pause or changed decisions. Some site layouts and CSPs can prevent image replacement or widget iframes; widgets show a short fallback when blocked.

Homer fetches the public Good News Network and Positive News feeds only while Mewnich and that widget are enabled. The background shares requests, enforces a 4.5-second timeout and 1 MB limit per feed, and caches up to six selected articles for 15 minutes. Screening uses the existing English context rules, followed by topic ranking. This is heuristic selection, not a guarantee of uplifting content. Cached real articles may remain available offline with a **Cached** label; otherwise the widget shows an unavailable state. There are no fabricated fallback stories. Cat Runner keeps its high score locally; sound starts off and animation pauses when minimized or the tab is hidden.

- Only the top-level document is scanned. Hidden content, navigation, scripts, code snippets, and editable fields are skipped. Iframes, shadow roots, text inside images/canvas, and CSS-generated text are not covered.
- Extraction stops at 20,000 visited nodes, 2.7 million collected characters, or 1,500 chunks and reports when limited. Chunks contain at most 1,800 characters. Rules yield between batches of 40; model messages contain at most eight passages. The encoder truncates at 512 tokens.
- The popup shows the first 20 flags and first 10 reviews while retaining total counts. Headline grouping depends on page markup. Negation, quotations, competing events, and unfamiliar language can be misunderstood. Model training/evaluation cover English and German only.
- Tab and background model caches each hold up to 2,000 assessments in memory. Tab caches clear on pause/disposal; the shared model cache can outlive a tab and clears on pause or switching to Rules. New scans, edits, pause, disposal, and engine changes discard stale asynchronous results. An inference already running may finish.
- Page text stays in tab/background memory and is never sent to a server or saved to extension storage. Storage contains enabled/detector/widget preferences and public good-news cache data; the game uses extension-origin local storage for its high score. RSS requests omit credentials and the page referrer and carry no scanned text or page URL. Feed providers still receive ordinary network information such as the requesting IP address. There are no analytics or remote inference services. The API permission is `storage`, with host permissions limited to the two feed providers. Content scripts match HTTP/HTTPS pages, subject to browser site-access settings.

## Model files and Git

The combined encoder, tokenizer, and head occupy **135.44 MB**, below the strict **200 MB** cap. The complete extension, including its CPU WASM runtime, is about **150 MB**. Downloads verify pinned checksums and sizes; training and builds check the combined model size, including unexpected files. Builds without a cached encoder support Rules. For incomplete downloads, run `npm run model:download`.

Commit `.npmrc`, the small `model/head.json`, the encoder manifest, training data, and reports. `.npmrc` contains a shared setting that skips unused native/CUDA downloads; keep authentication tokens in user-level npm configuration or the environment. The head contains just 2,310 learned coefficients plus metadata, so readable JSON is sufficient. Large encoder weights use binary ONNX format and stay in ignored `.cache/`.

Dependencies, caches, browser profiles, builds, and model/runtime binaries are ignored by Git. Package manifests, the model manifest, and the small JSON head remain project files. Formatting skips generated files.

## Firefox development

WXT opens a separate browser profile and reloads code changes. Firefox uses ignored `.wxt/firefox-profile` because Snap Firefox cannot access web-ext's usual temporary profile in `/tmp`. Settings persist between runs; close the development browser before restarting it. Override the profile in your own `web-ext.config.ts` if needed. Temporary add-ons last until Firefox closes; grant website access if requested. WXT generates a service worker for Chrome and a background script for Firefox.

Firefox's linter rejects data files larger than 100 MB and parsed text larger than 5 MB. Check extension code separately from the pinned encoder assets:

```sh
npx web-ext lint --source-dir .output/firefox-mv3 --no-config-discovery --ignore-files 'model/encoder/**'
```

The bundled ONNX Runtime produces one `UNSAFE_VAR_ASSIGNMENT` warning about its generic dynamic-import loader. Production uses a bundled WASM factory and a fixed local WASM file. CSP scripts stay local; connections allow the extension itself and the two feed providers. Only the widget HTML pages are web-accessible, while model assets remain private. The warning remains visible for review; this prototype is not store-ready. Encoder downloads are verified separately by pinned sizes and hashes. Model inference and highlighting have also been checked in a dedicated headless Firefox profile.
