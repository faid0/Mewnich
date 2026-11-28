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
npm run format:check  # Check formatting
npm run format        # Apply formatting
npm run zip           # Package Chrome build
npm run zip:firefox   # Package Firefox build and source archive
```

Builds and zip archives are written to `.output/`, which is ignored by Git. Store publication and signing are separate steps.

## Project layout

```text
entrypoints/
  background.ts     Toolbar badge; fetches & filters good-news RSS feeds
  cat-runner/       Unlisted iframe game: cat with Trachtenhut jumping over Munich landmarks
  content.ts        Replaces mock-flagged images with a cat and mounts runner & good-news iframes
  good-news/        Unlisted iframe displaying selected uplifting stories from media feeds
  popup/            Toolbar popup with a saved on/off switch
examples/
  mock-news.html    Mock news page with pre-flagged isBadNews boolean examples
scripts/
  serve-mock.mjs    Local HTTP server (`npm run mock`) for testing the mock page
utils/
  badNewsFilter.ts  Boolean flag helpers and mock filter results
  goodNews.ts       RSS parser, negative-news filter, positivity scorer, and Munich fallback pool
  settings.ts       Typed local settings and cached good-news feed data
wxt.config.ts       Extension metadata, permissions, browser configuration
```

WXT generates `manifest.json` from the configuration and entrypoints. For Firefox, it generates a background script instead of Chrome's service worker.

## Testing the mock example

Start the extension (`npm run dev` or `npm run dev:firefox`), then in another terminal run:

```sh
npm run mock
```

Open `http://127.0.0.1:4173` in the development browser. Cards where `isBadNews` is `true` already have `data-mewnich-bad-news="true"` set, so Mewnich replaces their thumbnails with the cat illustration. Cards with `isBadNews: false` keep their original thumbnails, and you can toggle each card's boolean flag live or pause Mewnich from the popup to restore original images.

## Current behavior

The popup saves the enabled state on this device. The background script displays an ON/OFF badge. When enabled, the content script replaces images marked with `data-mewnich-bad-news="true"` with a local cat illustration. It observes newly added images and flag changes, and restores original `src`/`srcset` attributes when paused.

The attribute is a mock detection signal for integration with the in-progress detector. For example, adding `data-mewnich-bad-news="true"` to an `<img>` in the page marks it for replacement. No bad-news detection is implemented yet.

The only API permission is `storage`. The cat illustration is embedded in the content script, so there are no image network requests. The content script matches HTTP/HTTPS pages; browser site-access settings still apply. There are no analytics, credentials, or backend services. The Firefox manifest declares no data collection; revisit this if a future feature transmits data.

## Next stage

- Connect the bad-news detector to the `data-mewnich-bad-news` mock signal.
- Replace the mock cat illustration with the final cat image source if desired.
- Consider website allowlists or exclusions.
- Add final extension icons before store distribution.

If an external AI or news API needs a secret, keep that secret on a backend; extension bundles are readable by users.
