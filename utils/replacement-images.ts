// Small, bundled photographs: no image service or browsing-time downloads.
// Sources and credits are in README.md.
export const replacementImages = [
  {
    path: '/replacements/cat-portrait.jpg',
    alt: 'A cat resting in the sunshine',
  },
  {
    path: '/replacements/cat-white.jpg',
    alt: 'A white cat relaxing on a bench',
  },
  { path: '/replacements/cat-curious.jpg', alt: 'A curious cat' },
  { path: '/replacements/isar.jpg', alt: 'The Isar river in Munich' },
  {
    path: '/replacements/neuschwanstein.jpg',
    alt: 'Neuschwanstein Castle in Bavaria',
  },
  {
    path: '/replacements/brandenburg-gate.jpg',
    alt: 'The Brandenburg Gate in Berlin',
  },
] as const;

export interface ReplacementImage {
  src: string;
  alt: string;
}
