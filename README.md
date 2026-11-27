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
  background.ts     Toolbar badge; future background tasks and API calls
  content.ts        Runs inside web pages; future image replacement
  popup/            Toolbar popup with a saved on/off switch
utils/
  settings.ts       Typed local settings shared by all three contexts
wxt.config.ts       Extension metadata, permissions, browser configuration
```

WXT generates `manifest.json` from the configuration and entrypoints. For Firefox, it generates a background script instead of Chrome's service worker.

## Current behavior

The popup saves the enabled state on this device. The background script displays an ON/OFF badge. The content script reads the same setting and listens for changes, logging its state in the page console during development. **Images and page contents are not modified yet.**

The only API permission is `storage`. The content script matches HTTP/HTTPS pages so the later replacement feature can operate on websites; browser site-access settings still apply. There are no network requests, analytics, credentials, or backend services in this starter. The Firefox manifest declares no data collection; revisit this if a future feature transmits data.

## Next stage

- Decide which images should be replaced and where cat images come from.
- Add image discovery and replacement in `entrypoints/content.ts`.
- Handle lazy-loaded images, `srcset`, and dynamically inserted content.
- Add a website allowlist or exclusions and restore images when paused.
- Add final extension icons before store distribution.

If an external AI or news API needs a secret, keep that secret on a backend; extension bundles are readable by users.
