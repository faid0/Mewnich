// Small, bundled photographs: no image service or browsing-time downloads.
// Sources and credits are in README.md.
// Crop positions keep faces and landmark tops in view inside wide image frames.
export const replacementImages = [
  {
    path: '/replacements/cat-portrait.jpg',
    alt: 'A cat resting in the sunshine',
    objectPosition: '55% 65%',
  },
  {
    path: '/replacements/cat-white.jpg',
    alt: 'A white cat relaxing on a bench',
    objectPosition: '45% 45%',
  },
  {
    path: '/replacements/cat-curious.jpg',
    alt: 'A curious cat',
    objectPosition: '50% 0%',
  },
  {
    path: '/replacements/cat-trachtenhut.jpg',
    alt: 'A cheerful cat wearing a Bavarian Trachtenhut',
    objectPosition: '50% 35%',
  },
  {
    path: '/replacements/cat-buff.jpg',
    alt: 'A buff orange cat sitting at a counter',
    objectPosition: '50% 35%',
  },
  {
    path: '/replacements/isar.jpg',
    alt: 'The Isar river in Munich',
    objectPosition: '50% 70%',
  },
  {
    path: '/replacements/neuschwanstein.jpg',
    alt: 'Neuschwanstein Castle in Bavaria',
    objectPosition: '75% 0%',
  },
  {
    path: '/replacements/brandenburg-gate.jpg',
    alt: 'The Brandenburg Gate in Berlin',
    objectPosition: '50% 10%',
  },
] as const;

export interface ReplacementImage {
  src: string;
  alt: string;
  objectPosition?: string;
}
