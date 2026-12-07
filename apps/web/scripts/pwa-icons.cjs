/**
 * Renders the app icons for the home screen (PWA manifest + iOS) from the S7 mark.
 * Run once after changing the logo: `node apps/web/scripts/pwa-icons.cjs`.
 */
const path = require('path');
const sharp = require('sharp');

const out = path.join(__dirname, '..', 'public', 'icons');
const MARK = 'M34.5 12.14 A19 19 0 1 0 44.41 39.59 L55.59 20.41 A19 19 0 1 1 65.5 47.86';

/** The mark is 100×60; `scale` is its width as a share of the icon, `rx` the corner radius (0 = full bleed). */
const svg = (size, { scale, rx }) => {
  const w = size * scale;
  const k = w / 100;
  const x = (size - w) / 2;
  const y = (size - 60 * k) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <defs><linearGradient id="g" x1="0" y1="0" x2="${size}" y2="${size}" gradientUnits="userSpaceOnUse">
    <stop offset="0" stop-color="#1E9BE6"/><stop offset="1" stop-color="#0F64A0"/></linearGradient></defs>
  <rect width="${size}" height="${size}" rx="${rx * size}" fill="url(#g)"/>
  <g transform="translate(${x} ${y}) scale(${k})"><path d="${MARK}" stroke="#fff" stroke-width="13" fill="none"/></g>
</svg>`;
};

const icons = [
  ['icon-192.png', 192, { scale: 0.75, rx: 0.22 }],
  ['icon-512.png', 512, { scale: 0.75, rx: 0.22 }],
  // maskable: full bleed, the mark inside the central 80% safe zone
  ['maskable-512.png', 512, { scale: 0.6, rx: 0 }],
  // iOS rounds the corners itself
  ['apple-touch-icon.png', 180, { scale: 0.7, rx: 0 }],
];

(async () => {
  require('fs').mkdirSync(out, { recursive: true });
  for (const [name, size, opts] of icons) {
    await sharp(Buffer.from(svg(size, opts))).png().toFile(path.join(out, name));
    console.log('icons/' + name);
  }
})();
