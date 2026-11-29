import { mkdir, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { defineConfig } from 'wxt';
import encoder from './model/encoder.json';
import { inspectModelAssets, verifyEncoderFiles } from './model/asset-files';

export default defineConfig({
  manifestVersion: 3,
  hooks: {
    'prepare:publicPaths'(_wxt, paths) {
      paths.push('model/head.json', 'wasm/ort-wasm-simd-threaded.wasm');
    },
    async 'config:resolved'(wxt) {
      if (wxt.config.command !== 'serve' || wxt.config.browser !== 'firefox') {
        return;
      }

      const browserConfig = wxt.config.webExt.config;
      if (browserConfig.firefoxProfile) return;

      // Snap Firefox cannot access web-ext's default profile in /tmp.
      const profile = resolve(wxt.config.wxtDir, 'firefox-profile');
      await mkdir(profile, { recursive: true });
      browserConfig.firefoxProfile = profile;
      browserConfig.keepProfileChanges = true;
    },
    async 'build:publicAssets'(_wxt, files) {
      // Downloads stay out of the source tree. WXT copies only pinned model
      // files and the CPU runtime into the extension, ready for offline use.
      const directory = resolve('.cache/model/encoder');
      const installed = await stat(directory).catch(() => undefined);
      if (!installed) return; // Rules-only development needs no model download.
      const headBytes = (await stat(resolve('model/head.json'))).size;
      await inspectModelAssets(directory, encoder.maxModelBytes - headBytes);
      await verifyEncoderFiles(directory, encoder.files);
      for (const file of encoder.files) {
        files.push({
          absoluteSrc: resolve(directory, file.path),
          relativeDest: `model/encoder/${file.path}`,
        });
      }
      files.push(
        {
          absoluteSrc: resolve('model/head.json'),
          relativeDest: 'model/head.json',
        },
        {
          absoluteSrc: resolve(
            'node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm',
          ),
          relativeDest: 'wasm/ort-wasm-simd-threaded.wasm',
        },
      );
    },
  },
  vite: () => ({
    resolve: {
      alias: [
        {
          // Force Transformers.js onto the CPU WASM bundle so WebGPU runtime
          // code is not packaged into the extension.
          find: /^onnxruntime-web\/webgpu$/,
          replacement: resolve(
            'node_modules/onnxruntime-web/dist/ort.wasm.bundle.min.mjs',
          ),
        },
      ],
    },
    build: { chunkSizeWarningLimit: 1800 },
  }),
  manifest: ({ browser, command }) => ({
    name: 'Mewnich',
    description: 'Local English and German news detection for calmer browsing.',
    permissions: ['storage'],
    host_permissions: [
      'https://rss.sueddeutsche.de/*',
      'https://www.abendzeitung-muenchen.de/*',
      'https://www.tz.de/*',
      'https://www.merkur.de/*',
      'https://feeds.br24.de/*',
      'https://ru.muenchen.de/*',
    ],
    web_accessible_resources: [
      {
        resources: ['cat-runner.html', 'good-news.html', 'replacements/*.jpg'],
        matches: ['http://*/*', 'https://*/*'],
      },
    ],
    content_security_policy: {
      extension_pages: `script-src 'self' 'wasm-unsafe-eval'; object-src 'self'${command === 'build' ? "; connect-src 'self' https://rss.sueddeutsche.de https://www.abendzeitung-muenchen.de https://www.tz.de https://www.merkur.de https://feeds.br24.de https://ru.muenchen.de" : ''}`,
    },
    action: {
      default_title: 'Mewnich',
    },
    ...(browser === 'firefox'
      ? {
          browser_specific_settings: {
            gecko: {
              id: 'mewnich@extensions.local',
              strict_min_version: '140.0',
              data_collection_permissions: {
                required: ['none'],
              },
            },
            gecko_android: {
              strict_min_version: '142.0',
            },
          },
        }
      : {}),
  }),
});
