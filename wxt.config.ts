import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { defineConfig } from 'wxt';

export default defineConfig({
  manifestVersion: 3,
  hooks: {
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
  },
  manifest: ({ browser }) => ({
    name: 'Mewnich',
    description:
      'A calmer way to browse, with cute cats and uplifting news from Munich.',
    permissions: ['storage'],
    host_permissions: [
      'https://www.goodnewsnetwork.org/*',
      'https://www.positive.news/*',
    ],
    web_accessible_resources: [
      {
        resources: [
          'cat-runner.html',
          'good-news.html',
          'chunks/*',
          'assets/*',
        ],
        matches: ['http://*/*', 'https://*/*'],
      },
    ],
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
