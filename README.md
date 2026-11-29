# Mewnich

A Chrome/Firefox extension that detects potentially distressing English and German text, replaces associated article images with cats and Munich scenery, and offers an optional Cat Runner game and Homer good-news widget. Detection runs locally and can explain and highlight passages. Image replacement is optional and off by default; enable **Replace article images** under **Preferences** in the popup to use cats and Munich scenery.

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

Open a normal web page, then the Mewnich popup. The main view has an on/off switch and a short page summary. Open **Detection details** for explanations, review passages, highlighting, and rescanning. Open **Preferences** for image replacement, the detection method, and the two independent widget toggles. Rules are the default; model failures are shown explicitly. Use **Preferences → Replace article images** to enable or disable photo replacement; detection and highlighting work independently. Recovery and uncertain passages keep their images. Pause to restore images, clear highlights, and remove widgets.

For a local demo, run `npm run demo` and open `http://127.0.0.1:4173` in the development browser. With Rules, expect **three flags and two passages for review**. The demo includes recovery stories that should stay unflagged and a button to insert another passage.

Open `http://127.0.0.1:4173/images` to try responsive image replacement. With Rules and **Replace article images** enabled, expect **two flags and two replaced images**; the recovery story and unconfirmed report stay unchanged. Both demos use actual classification rather than preassigned image flags. Scroll to **A quieter corner** to hide the widgets, then return to a flagged headline to bring them back. This also works on flagged text-only pages. Cat Runner starts as a small **Play** control.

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

Use a current Chromium build that supports unpacked extensions. The test uses a temporary profile and local fixture server to check both engines, popup controls, live updates, highlights, pause/resume, German detection, browser/offline model agreement, bundled photo loading/restoration, per-image cat toggles, responsive cropping, scrolling visibility, preserved game frames, Homer headline/summary animation and story changes on return, Previous/Next navigation across batches, narrow-screen controls, reduced motion, cached/offline news, automatic fresh batches without repeats, shared progress across reloads/concurrent readers, empty and single-story batches, Munich-to-Bavaria ordering before the empty state, regional location checks in feeds and legacy caches, retention of unread articles on refresh and legacy-cache migration, deferred loading of hidden cards, and authored Google result layouts. Google fixture requests are fulfilled locally under a Google URL; they are not live search tests. RSS responses are mocked and unexpected external requests fail the test. `playwright-core` does not download a browser automatically. Set `SCREENSHOT_PATH=/tmp/mewnich-popup.png` to save a popup screenshot, or `PAGE_SCREENSHOT_PATH=/tmp/mewnich-widgets.png` for the expanded widgets.

## Live compatibility checks

On 2026-11-28, these pages passed live Chromium checks with both detection engines, highlights, optional photo loading/restoration, widget startup, and hover stability:

| German                                                | English                                          |
| ----------------------------------------------------- | ------------------------------------------------ |
| [Tagesschau](https://www.tagesschau.de/)              | [BBC News](https://www.bbc.com/news)             |
| [ZDFheute](https://www.zdfheute.de/)                  | [NPR](https://www.npr.org/sections/news/)        |
| [Deutsche Welle](https://www.dw.com/de/themen/s-9077) | [Al Jazeera](https://www.aljazeera.com/news/)    |
| [Deutschlandfunk](https://www.deutschlandfunk.de/)    | [ABC News US](https://abcnews.com/International) |
| [rbb24](https://www.rbb24.de/)                        | [CBS News](https://www.cbsnews.com/world/)       |

ABC Australia also passed. NPR was checked after closing its donation dialog. RSS responses were mocked so widget readiness did not depend on feed availability. These are layout/runtime checks, not a detection-accuracy benchmark or a guarantee for every article. Firefox passed the local model/widget integration checks; this live matrix was run in Chromium.

Google returned automated-traffic challenges for both English and German searches, so real search-result pages could not be verified here. Their echoed queries are now ignored. Authored Google-style layouts are covered by DOM and browser tests for title/snippet grouping, English/German flags, recovery context, unchanged favicons, new results, and optional image restoration. Google A/B layouts still need live verification. Initial attempts at ZEIT, Reuters, AP, and Sky returned access errors; CNN returned an error page, and Guardian/Spiegel presented consent/subscription gates. These are not counted as passing sites.

## Find your way around

| Location                                              | Purpose                                                          |
| ----------------------------------------------------- | ---------------------------------------------------------------- |
| `entrypoints/content.ts`                              | Starts/stops the detector and handles popup requests             |
| `utils/page-detector.ts`                              | Scan lifecycle, batching, cache, live updates, highlights        |
| `utils/page-layout.ts`                                | Visible layout boxes, story headings, Google results scope       |
| `utils/text-extraction.ts`                            | Readable text, headline/summary grouping, deduplication          |
| `utils/image-replacement.ts`                          | Article image association, replacement, and original attributes  |
| `utils/image-controls.ts`                             | Cat toggles, positioning, and per-image choices                  |
| `utils/replacement-images.ts`, `public/replacements/` | Bundled cat and German landmark photographs                      |
| `utils/visible-passages.ts`                           | Visible flagged text anchors and tab visibility                  |
| `utils/page-widgets.ts`                               | Shadow-root widget hosts, iframe lifecycle, dismiss/minimize     |
| `utils/good-news.ts`                                  | RSS/Atom parsing, shared context filtering, topic ranking        |
| `entrypoints/cat-runner/`, `entrypoints/good-news/`   | Game and Homer widget pages                                      |
| `utils/news-classifier.ts`, `utils/topic-rules.ts`    | English/German context rules                                     |
| `model/browser-runtime.ts`, `model/classifier.ts`     | Local encoder inference and learned classification head          |
| `entrypoints/background.ts`                           | Shared model requests, feed fetching/cache, and toolbar badge    |
| `entrypoints/popup/`, `assets/detection.css`          | Popup UI and page highlights                                     |
| `shared/`, `utils/settings.ts`                        | Common types, messages, labels, saved settings                   |
| `model/training-data.ts`, `scripts/`                  | Optional retraining, evaluation, downloads, demo, browser checks |
| `evaluation/`, `tests/`                               | Labeled examples, model report, and regression tests             |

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

Image association stays within nearby containers with at most one story headline and up to four images. Category labels, headings in media-player controls, and hidden menus do not count as separate stories. Ambiguous multi-story containers, navigation, and small icons are skipped. It does not identify what an image depicts. Replacement handles `src`, `srcset`, and `<picture>` sources, tracks later site updates, keeps the original image proportions with a cropped fit, and restores original attributes and styles when replacement is switched off, detection is paused, or decisions change. Turning replacement off leaves detection, highlights, and widgets active. Lazy images use the site's reserved frame, including padding-based frames such as Tagesschau's; absolutely positioned replacements fill that frame as it resizes. Each bundled photo has a crop position to keep faces and landmarks in view. The six bundled photos use a shuffled collection, so each appears before the collection repeats. Each DOM image keeps its choice across rescans and pause/resume. Photos need no browsing-time network requests. Some site layouts and CSPs can prevent image replacement or widget iframes; widgets show a short fallback when blocked.

Each affected photo has a small cat toggle: **😺** selects the replacement, and **😿** selects the original. Click the cat to switch between the original and the same selected replacement. Switching back to the original restores its responsive sources and site styles. While the original loads, the fitted image box stays in place so the previous photo cannot briefly stretch over the page. Switching back again cancels that pending style cleanup. Your choice survives rescans and preference/pause toggles until the page reloads. The button supports the keyboard and has an accessible action label (**Show original image** or **Show replacement image**). Controls follow their image without wrapping it or inserting buttons into the site's article links; they are excluded from detection. The cat hides when its corner is covered by a sticky header, overlay, or clipping, and returns when exposed. Visibility updates are coalesced per frame and also follow page style changes, so hiding an overlay works without scrolling. Empty transparent media-player layers inside the image frame are ignored. Turning image replacement off or pausing removes the cats and restores originals.

Page changes are coalesced before comparing extracted text, language, and DOM anchors. Cosmetic hover/style changes do not restart classification or reset results. Real updates replace the previous results when ready, preserving unchanged highlights, photos, and widget state.

Widgets follow confirmed text anchors using `IntersectionObserver`: at least 10% of an anchor must be on screen, excluding a 24px strip at the top and bottom. Scrolling away hides both widgets and pauses animation; returning preserves the game and selects the next loaded news story. They stay hidden in background tabs. The game starts collapsed and opens only when **Play** is chosen. In short windows, opening the game temporarily hides the news card so the two cannot overlap. Closing a widget dismisses it for the current page until its preference or the main switch is toggled. Homer reveals the headline followed by the summary, with a soft fade and punctuation pauses, accompanied by a nodding motion and speech dots. The headline and summary reserve their space to prevent text jumping; long stories can be scrolled inside the card. Each time the card or its tab becomes visible again, it advances to the next story and restarts the reveal. The footer shows the publisher without a story counter. **Previous** revisits viewed stories, including earlier batches; **Next** moves forward through that trail before requesting another unseen story. The trail holds up to 100 stories for that card. Reopening a card restores previously read, still-eligible stories from the saved batch, so Previous remains available even when no unseen stories remain. Going back or forward within it makes no feed request and does not consume another story. Requests for unseen stories use the cached batch until it is exhausted, then fetch another batch. Even a batch containing only one story fetches more on the next advance. Click Homer to reveal all text immediately; the system's reduced-motion preference displays all text and disables movement. There is no generated speech or lip sync.

Homer first loads when flagged text becomes visible and Mewnich and that widget are enabled. Embedded cards wait for both the parent’s visible signal and a visible document; creating a hidden/background card does not fetch or consume a story. It fetches public Munich news RSS feeds first (`SZ München`, `Abendzeitung München`, `tz München`, `Merkur München`, and the official [Rathaus Umschau](https://ru.muenchen.de/)) and expands to Bayern feeds (`Merkur Bayern`, `tz Bayern`, `BR24 Bayern`) only when Munich alone does not fill a 10-article batch. The city source covers its latest 100 news reports across five RSS search pages, excluding appointments and roadworks. Stories stay within Munich and Bavaria; there is no national or international fallback. The background serializes story requests, enforces a 4.5-second timeout and 1 MB limit per feed, considers up to 100 articles per response, and caches batches of up to 10 selected articles in local storage. Displaying a card or advancing past the end of its navigation trail takes the next unused story. After the last story, the next advance fetches a new batch immediately, even on the same day. An expired cache also refreshes on the next request (a new local calendar day or 24 hours old); there is no midnight timer. The refresh button fetches immediately and keeps unread cached stories eligible; it does not discard the rest of a batch. A shared cursor and a bounded history of 2,000 article URL/headline identifiers prevent repeats across tabs and page reloads. When migrating a cache without history, only the prefix before its saved cursor counts as read; unread entries remain available. History is shared across pages, so a card can open empty if every currently eligible local story has already been shown elsewhere. Selection excludes served articles, ignoring common tracking parameters and headline casing/whitespace changes. If fewer than 10 unseen stories are available, Homer uses that smaller batch; if none remain, it shows **No more suitable stories right now** instead of recycling old stories. Refresh checks for new articles first. If all suitable stories have already been shown and no unread cache remains, an explicit refresh or the empty screen’s **Start again** button starts a new reading round with the currently eligible stories. If fetching yields none, previously read cached articles can be replayed after passing the current filters and are labeled **Cached**. An unavailable empty screen offers **Try again**. Normal Next navigation does not reset history or repeat stories.

An in-flight request can finish after scrolling away. Article titles and summaries must name Munich, a recognized Munich location, or Bavaria/a recognized Bavarian location. Publisher names and cached region labels alone do not establish location. Missing summaries stay empty. Articles without a recognizable local reference are skipped, so some relevant local articles may be missed. All feeds use the existing English/German context screening and additionally require an affirmative benefit in the headline or a concrete benefit in the first two summary sentences, using language-specific cues. Free activities and access improvements can qualify; vague praise in a summary cannot. Dates and common titles stay intact when summaries are split into sentences. Crime, police-operation reports, setbacks, promotional headlines, and negated benefits are excluded by the screening rules. Place names and neutral topic mentions do not establish positivity. Eligible articles are selected Munich first, then Bayern, with one article per publisher each round so the first feed cannot fill the batch. This order is not random; diversity depends on which publishers have eligible unseen articles. A changed selection policy refreshes the old pool; cached candidates are checked again with current location and positivity rules, including offline. Selection remains heuristic, not a guarantee of uplifting content or perfect geographic classification.

Unused cached articles may remain available offline with a **Cached** label; consumed stories are never automatically replayed as a fallback. If no unused cache remains and all feeds fail, the widget shows an unavailable state. There are no fabricated fallback stories. Cat Runner keeps its high score locally; sound starts off and animation pauses when minimized, scrolled away, or the tab is hidden.

- Only the top-level document is scanned. Hidden content, navigation, scripts, forms, code snippets, and editable fields are skipped. Visible children of `display: contents` wrappers are included. Iframes, shadow roots, text inside images/canvas, and CSS-generated text are not covered. On Google search pages, only `#search`/`#rso` results are scanned; the query box, surrounding suggestions, consent pages, and automated-traffic challenges are excluded.
- Extraction stops at 20,000 visited nodes, 2.7 million collected characters, or 1,500 chunks and reports when limited. Chunks contain at most 1,800 characters. Rules yield between batches of 40; model messages contain at most eight passages. The encoder truncates at 512 tokens.
- The popup shows the first 20 flags and first 10 reviews while retaining total counts. Headline grouping depends on page markup. Negation, quotations, competing events, and unfamiliar language can be misunderstood. Model training/evaluation cover English and German only.
- Tab and background model caches each hold up to 2,000 assessments in memory. Tab caches clear on pause/disposal; the shared model cache can outlive a tab and clears on pause or switching to Rules. New scans, edits, pause, disposal, and engine changes discard stale asynchronous results. An inference already running may finish.
- Page text stays in tab/background memory and is never sent to a server or saved to extension storage. Storage contains enabled/detector/image/widget preferences and public good-news cache data, progress, and the bounded article-identifier history; the game uses extension-origin local storage for its high score. RSS requests omit credentials and the page referrer and carry no scanned text or page URL. Feed providers still receive ordinary network information such as the requesting IP address. There are no analytics or remote inference services. The API permission is `storage`, with host permissions limited to the configured Munich and Bayern feed providers. Content scripts match HTTP/HTTPS pages, subject to browser site-access settings.

## Model files and Git

The combined encoder, tokenizer, and head occupy **135.44 MB**, below the strict **200 MB** cap. The complete extension, including its CPU WASM runtime and photographs, is about **151.2 MB**. Downloads verify pinned checksums and sizes; training and builds check the combined model size, including unexpected files. Builds without a cached encoder support Rules. For incomplete downloads, run `npm run model:download`.

Commit `.npmrc`, the small `model/head.json`, the encoder manifest, training data, and reports. `.npmrc` contains a shared setting that skips unused native/CUDA downloads; keep authentication tokens in user-level npm configuration or the environment. The head contains just 2,310 learned coefficients plus metadata, so readable JSON is sufficient. Large encoder weights use binary ONNX format and stay in ignored `.cache/`.

Dependencies, caches, browser profiles, builds, and model/runtime binaries are ignored by Git. Package manifests, the model manifest, and the small JSON head remain project files. Formatting skips generated files.

## Image credits

The replacement photographs are bundled as small thumbnails. The four Wikimedia Commons photos are marked **CC0** on their source pages; the two additional cat pictures were supplied by the user:

| Local file                                | Photographer and source                                                                                            |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `public/replacements/cat-portrait.jpg`    | Roy Tanck — [Cat portrait](<https://commons.wikimedia.org/wiki/File:Cat_portrait_(17236370444).jpg>)               |
| `public/replacements/cat-white.jpg`       | freestocks.org — [White cat](<https://commons.wikimedia.org/wiki/File:White_cat_(29928888616).jpg>)                |
| `public/replacements/cat-curious.jpg`     | Marko Blažević — [Cat, cropped](<https://commons.wikimedia.org/wiki/File:Cat_(Unsplash)_(2017;_cropped_2023).jpg>) |
| `public/replacements/cat-trachtenhut.jpg` | User-supplied cat photograph (cropped for thumbnail framing)                                                       |
| `public/replacements/cat-buff.jpg`        | User-supplied cat photograph (cropped for thumbnail framing)                                                       |
| `public/replacements/isar.jpg`            | Gerda Arendt — [Munich, view across Isar](https://commons.wikimedia.org/wiki/File:Munich,_view_across_Isar.jpg)    |

`public/characters/homer.png` is the [Homer Simpson promotional image hosted on English Wikipedia](https://en.wikipedia.org/wiki/File:Homer_Simpson_2006.png). It remains a **non-free, copyrighted third-party asset**, separate from the CC0 photographs; bundling it does not grant reuse rights. The character animation uses CSS transforms on the original PNG.

## Firefox development

WXT opens a separate browser profile and reloads code changes. Firefox uses ignored `.wxt/firefox-profile` because Snap Firefox cannot access web-ext's usual temporary profile in `/tmp`. Settings persist between runs; close the development browser before restarting it. The game and good-news startup scripts are bundled locally in development too (`wxt-ignore` on their script tags), because Firefox blocks the remote development modules when these pages are embedded in a website. They rebuild through WXT rather than relying on iframe module hot replacement. Restart the development command after changing WXT configuration, then refresh existing news tabs. Override the profile in your own `web-ext.config.ts` if needed. Temporary add-ons last until Firefox closes; grant website access if requested. WXT generates a service worker for Chrome and a background script for Firefox.

Firefox's linter rejects data files larger than 100 MB and parsed text larger than 5 MB. Check extension code separately from the pinned encoder assets:

```sh
npx web-ext lint --source-dir .output/firefox-mv3 --no-config-discovery --ignore-files 'model/encoder/**'
```

Firefox validation reports two `UNSAFE_VAR_ASSIGNMENT` warnings: the bundled ONNX Runtime's generic dynamic-import loader and the cat control's static HTML template. The template contains no page or feed data. Production uses a bundled WASM factory and a fixed local WASM file. CSP scripts stay local; connections allow the extension itself and the configured Munich and Bayern feed providers. Only the widget HTML pages and replacement photographs are web-accessible, while model assets remain private. The warnings remain visible for review; this prototype is not store-ready. Encoder downloads are verified separately by pinned sizes and hashes. Model inference and highlighting have also been checked in a dedicated headless Firefox profile.
