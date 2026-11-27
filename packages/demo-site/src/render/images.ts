/**
 * Illustrations and icons. Everything is inline (SVG markup or `data:` URIs),
 * so a browser showing the page makes no request for an image.
 */
import type { Scene } from '../content/articles';
import { dataSvg } from '../html';
import { createRng } from '../rng';

const NS = 'http://www.w3.org/2000/svg';

function sky(top: string, bottom: string): string {
  return (
    `<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${top}"/>` +
    `<stop offset="1" stop-color="${bottom}"/></linearGradient></defs><rect width="1200" height="675" fill="url(#sky)"/>`
  );
}

function water(colour: string, y = 470): string {
  let ripples = '';
  for (let i = 0; i < 6; i++) {
    const yy = y + 30 + i * 28;
    ripples += `<path d="M0 ${yy} Q150 ${yy - 8} 300 ${yy} T600 ${yy} T900 ${yy} T1200 ${yy}" stroke="#ffffff" stroke-opacity="0.12" stroke-width="3" fill="none"/>`;
  }
  return `<rect y="${y}" width="1200" height="${675 - y}" fill="${colour}"/>${ripples}`;
}

const SCENES: Readonly<Record<Scene, () => string>> = {
  bridge: () =>
    sky('#9cc3dc', '#e9e1cf') +
    '<path d="M0 420 L260 380 L420 400 L420 470 L0 470Z" fill="#6f7d63"/><path d="M780 400 L1200 360 L1200 470 L780 470Z" fill="#6f7d63"/>' +
    water('#4c7189') +
    '<rect x="400" y="388" width="400" height="22" fill="#2f4a3a"/>' +
    '<path d="M420 388 L470 330 L730 330 L780 388" fill="none" stroke="#2f4a3a" stroke-width="12"/>' +
    '<path d="M470 330 L500 388 M530 330 L560 388 M590 330 L620 388 M650 330 L680 388 M710 330 L740 388" stroke="#2f4a3a" stroke-width="7"/>' +
    '<rect x="575" y="410" width="50" height="80" fill="#5b5047"/>',
  council: () =>
    sky('#cfd8e3', '#f3efe6') +
    '<rect y="520" width="1200" height="155" fill="#8a7a66"/>' +
    '<path d="M300 260 L600 160 L900 260Z" fill="#d8cdbb"/><rect x="320" y="260" width="560" height="260" fill="#e7dfd1"/>' +
    '<rect x="350" y="290" width="30" height="230" fill="#cbbfa9"/><rect x="450" y="290" width="30" height="230" fill="#cbbfa9"/>' +
    '<rect x="550" y="290" width="30" height="230" fill="#cbbfa9"/><rect x="650" y="290" width="30" height="230" fill="#cbbfa9"/>' +
    '<rect x="750" y="290" width="30" height="230" fill="#cbbfa9"/><rect x="820" y="290" width="30" height="230" fill="#cbbfa9"/>' +
    '<rect x="560" y="420" width="80" height="100" fill="#5d4b3a"/>',
  rowing: () =>
    sky('#f2c79b', '#f7e7cf') +
    '<path d="M0 430 Q300 400 600 430 T1200 420 V470 H0Z" fill="#7b6a58"/>' +
    water('#5a7f95') +
    '<rect x="260" y="520" width="660" height="12" rx="6" fill="#20303b"/>' +
    '<path d="M320 526 L280 600 M390 526 L350 600 M460 526 L420 600 M530 526 L490 600 M600 526 L560 600 M670 526 L630 600 M740 526 L700 600 M810 526 L770 600" stroke="#20303b" stroke-width="5"/>',
  football: () =>
    sky('#8aa6b8', '#c9d3d9') +
    '<rect y="300" width="1200" height="375" fill="#4f8a4b"/>' +
    '<rect x="100" y="360" width="1000" height="280" fill="none" stroke="#e8f0e6" stroke-width="5"/>' +
    '<circle cx="600" cy="500" r="70" fill="none" stroke="#e8f0e6" stroke-width="5"/><path d="M600 360 V640" stroke="#e8f0e6" stroke-width="5"/>' +
    '<path d="M0 300 L1200 300 L1200 240 L700 210 L0 240Z" fill="#3b3f46"/>',
  library: () =>
    '<rect width="1200" height="675" fill="#efe4cf"/>' +
    '<path d="M160 520 V200 Q160 120 240 120 Q320 120 320 200 V520Z" fill="#c9dbe6"/>' +
    '<path d="M440 520 V200 Q440 120 520 120 Q600 120 600 200 V520Z" fill="#c9dbe6"/>' +
    '<path d="M720 520 V200 Q720 120 800 120 Q880 120 880 200 V520Z" fill="#c9dbe6"/>' +
    '<rect x="0" y="520" width="1200" height="155" fill="#8b6b4a"/>' +
    '<rect x="120" y="560" width="400" height="24" fill="#6b4f35"/><rect x="680" y="560" width="400" height="24" fill="#6b4f35"/>',
  lanterns: () => {
    const rng = createRng('scene:lanterns');
    let lights = '';
    for (let i = 0; i < 26; i++) {
      const x = 40 + i * 44 + rng.int(-10, 10);
      const y = 380 + Math.round(Math.sin(i / 3) * 30) + rng.int(-15, 15);
      lights += `<circle cx="${x}" cy="${y}" r="${rng.int(10, 18)}" fill="#ffcf73" fill-opacity="0.9"/>`;
    }
    return (
      sky('#1b2340', '#4a3a5c') +
      '<rect x="1020" y="150" width="50" height="300" fill="#e9e4da"/><path d="M1010 150 L1080 150 L1060 110 L1030 110Z" fill="#b8402f"/>' +
      '<circle cx="1045" cy="128" r="10" fill="#fff2b3"/>' +
      water('#1e2b44', 460) +
      '<rect y="440" width="1200" height="24" fill="#3a3d4a"/>' +
      lights
    );
  },
  letters: () =>
    '<rect width="1200" height="675" fill="#8b6847"/>' +
    '<rect x="260" y="160" width="520" height="340" fill="#f3ecdf" transform="rotate(-6 520 330)"/>' +
    '<rect x="420" y="200" width="520" height="340" fill="#fbf7ef" transform="rotate(4 680 370)"/>' +
    '<path d="M470 260 H880 M470 300 H880 M470 340 H840 M470 380 H880 M470 420 H760" stroke="#9a9184" stroke-width="6" transform="rotate(4 680 370)"/>',
  pier: () =>
    sky('#8d8d8d', '#cfcfcf') +
    water('#5e5e5e', 420) +
    '<rect x="0" y="380" width="620" height="18" fill="#2c2c2c"/>' +
    '<path d="M40 398 V520 M120 398 V520 M200 398 V520 M280 398 V520 M360 398 V520 M440 398 V520 M520 398 V520 M600 398 V520" stroke="#2c2c2c" stroke-width="10"/>' +
    '<path d="M620 380 L700 440 L740 520" stroke="#2c2c2c" stroke-width="8" fill="none"/>' +
    '<path d="M640 398 L690 470 M660 392 L760 470" stroke="#3a3a3a" stroke-width="5"/>',
};

/** Hero image of an article, as a `data:` URI. */
export function sceneImage(scene: Scene): string {
  return dataSvg(
    `<svg xmlns="${NS}" viewBox="0 0 1200 675" width="1200" height="675">${SCENES[scene]()}</svg>`,
  );
}

/** The masthead lantern, inline. */
export const LOGO_SVG =
  '<svg class="logo" viewBox="0 0 32 32" width="40" height="40" aria-hidden="true" focusable="false">' +
  '<path d="M12 3h8v3h-8z" fill="currentColor"></path>' +
  '<path d="M9 7h14l-2 18H11z" fill="currentColor" fill-opacity="0.85"></path>' +
  '<path d="M10 26h12v3H10z" fill="currentColor"></path>' +
  '<circle cx="16" cy="16" r="4.5" fill="#e8a33d"></circle></svg>';

/** Icons the pages actually draw. Simple stroked shapes on a 24-unit grid. */
const DRAWN_ICONS: Readonly<Record<string, string>> = {
  search: '<circle cx="11" cy="11" r="7"></circle><path d="M16.5 16.5 21 21"></path>',
  menu: '<path d="M3 6h18M3 12h18M3 18h18"></path>',
  close: '<path d="M5 5l14 14M19 5 5 19"></path>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"></rect><path d="m3 7 9 6 9-6"></path>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"></path>',
  print: '<path d="M6 9V3h12v6M6 18H4v-7h16v7h-2M8 14h8v7H8z"></path>',
  comment: '<path d="M4 4h16v12H8l-4 4z"></path>',
  clock: '<circle cx="12" cy="12" r="9"></circle><path d="M12 7v5l3 3"></path>',
  bookmark: '<path d="M6 3h12v18l-6-4-6 4z"></path>',
  chevron: '<path d="m9 6 6 6-6 6"></path>',
  cloud: '<path d="M7 18h10a4 4 0 0 0 0-8 6 6 0 0 0-11.5 2A3 3 0 0 0 7 18z"></path>',
};

/** Icons the design system ships but these pages never draw. Generated path data. */
const SPARE_ICONS = [
  'arrow-up', 'arrow-down', 'arrow-left', 'arrow-right', 'play', 'pause', 'camera', 'video',
  'podcast', 'star', 'heart', 'lock', 'unlock', 'bell', 'info', 'warning', 'check', 'plus',
  'minus', 'download', 'upload', 'calendar', 'location', 'phone', 'user', 'settings', 'grid',
  'list', 'filter', 'refresh', 'external', 'sun', 'rain', 'wind', 'tide', 'anchor', 'ticket',
  'gallery', 'quote', 'live',
];

function sparePath(name: string): string {
  const rng = createRng(`icon:${name}`);
  const n = (): string => (rng.int(150, 2250) / 100).toFixed(2);
  let d = `M${n()} ${n()}`;
  const segments = rng.int(9, 15);
  for (let i = 0; i < segments; i++) {
    d += rng.chance(0.7) ? `C${n()} ${n()} ${n()} ${n()} ${n()} ${n()}` : `L${n()} ${n()}`;
  }
  return `<path d="${d}Z"></path>`;
}

function symbol(id: string, body: string): string {
  return `<symbol id="i-${id}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</symbol>`;
}

let fullSprite: string | undefined;
let lightSprite: string | undefined;

/** The icon sprite at the top of `<body>`. The light version carries only drawn icons. */
export function sprite(full: boolean): string {
  if (full && fullSprite !== undefined) return fullSprite;
  if (!full && lightSprite !== undefined) return lightSprite;
  let symbols = '';
  for (const [id, body] of Object.entries(DRAWN_ICONS)) symbols += symbol(id, body);
  if (full) for (const id of SPARE_ICONS) symbols += symbol(id, sparePath(id));
  const out =
    '<svg class="sprite" aria-hidden="true" focusable="false" style="position:absolute;width:0;height:0;overflow:hidden">' +
    symbols +
    '</svg>';
  if (full) fullSprite = out;
  else lightSprite = out;
  return out;
}

export function icon(name: keyof typeof DRAWN_ICONS | string): string {
  return `<svg class="icon" width="18" height="18" aria-hidden="true" focusable="false"><use href="#i-${name}"></use></svg>`;
}
