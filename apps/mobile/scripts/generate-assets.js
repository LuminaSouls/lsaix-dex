/* Pure-Node PNG generator: golden glowing orb + crown spikes on deep purple.
   No dependencies (zlib is built in). Run: npm run assets */
const fs = require('fs'); const path = require('path'); const zlib = require('zlib');
const crcTable = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function writePng(file, size, pixel) {
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const [r, g, b, a] = pixel(x / size, y / size);
      const o = y * (size * 4 + 1) + 1 + x * 4;
      raw[o] = r; raw[o + 1] = g; raw[o + 2] = b; raw[o + 3] = a;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; // 8-bit RGBA
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0)),
  ]);
  fs.writeFileSync(file, png);
  console.log(file, png.length, 'bytes');
}
const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
const BG_TOP = [29, 15, 61], BG_BOT = [14, 6, 32], GOLD = [245, 196, 81], GOLD_HI = [255, 236, 170], VIOLET = [124, 77, 255];
function art(orbScale) {
  return (u, v) => {
    let col = mix(BG_TOP, BG_BOT, v);
    // violet nebula glow, upper right
    const nd = Math.hypot(u - 0.78, v - 0.2);
    col = mix(col, VIOLET, Math.max(0, 0.35 - nd) * 0.9);
    // stars (deterministic hash)
    const h = Math.sin(Math.floor(u * 90) * 127.1 + Math.floor(v * 90) * 311.7) * 43758.5453;
    if (h - Math.floor(h) > 0.992) col = mix(col, [255, 240, 200], 0.8);
    // golden orb with radial glow
    const cx = 0.5, cy = 0.54, r = 0.21 * orbScale;
    const d = Math.hypot(u - cx, v - cy);
    if (d < r * 2.6) col = mix(col, GOLD, Math.max(0, 1 - d / (r * 2.6)) * 0.45);
    if (d < r) {
      const shade = Math.max(0, 1 - Math.hypot(u - (cx - r * 0.35), v - (cy - r * 0.4)) / (r * 1.5));
      col = mix(GOLD, GOLD_HI, shade);
    }
    // crown spikes above orb: three triangles
    const baseY = cy - r * 1.05, topY = cy - r * 1.75;
    for (const sx of [-0.62, 0, 0.62]) {
      const tipX = cx + sx * r, halfW = r * 0.34;
      if (v > topY && v < baseY) {
        const t = (v - topY) / (baseY - topY);
        if (Math.abs(u - tipX) < halfW * t) col = mix(GOLD, GOLD_HI, 0.35);
      }
      if (Math.hypot(u - tipX, v - (topY - r * 0.08)) < r * 0.13) col = GOLD_HI; // crown jewel dots
    }
    if (v > baseY && v < baseY + r * 0.22 && Math.abs(u - cx) < r * 0.95) col = GOLD; // crown band
    return [...col, 255];
  };
}
const dir = path.join(__dirname, '..', 'assets');
fs.mkdirSync(dir, { recursive: true });
writePng(path.join(dir, 'icon.png'), 1024, art(1));
writePng(path.join(dir, 'adaptive-icon.png'), 1024, art(0.82));
writePng(path.join(dir, 'splash.png'), 1024, art(0.9));
writePng(path.join(dir, 'favicon.png'), 64, art(1));

/* ---- TESTNET badge / banner (1200x630) with embedded 5x7 bitmap font ---- */
function writePngRect(file, w, h, pixel) {
  const raw = Buffer.alloc(h * (w * 4 + 1));
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    for (let x = 0; x < w; x++) {
      const [r, g, b, a] = pixel(x, y, w, h);
      const o = y * (w * 4 + 1) + 1 + x * 4;
      raw[o] = r; raw[o + 1] = g; raw[o + 2] = b; raw[o + 3] = a;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0)),
  ]);
  fs.writeFileSync(file, png);
  console.log(file, png.length, 'bytes');
}
// 5x7 glyphs, rows as bit strings (only chars used below).
const FONT = {
  A: ['01110','10001','10001','11111','10001','10001','10001'], B: ['11110','10001','10001','11110','10001','10001','11110'],
  C: ['01110','10001','10000','10000','10000','10001','01110'], D: ['11100','10010','10001','10001','10001','10010','11100'],
  E: ['11111','10000','10000','11110','10000','10000','11111'], F: ['11111','10000','10000','11110','10000','10000','10000'],
  G: ['01110','10001','10000','10111','10001','10001','01111'], H: ['10001','10001','10001','11111','10001','10001','10001'],
  I: ['01110','00100','00100','00100','00100','00100','01110'], L: ['10000','10000','10000','10000','10000','10000','11111'],
  M: ['10001','11011','10101','10101','10001','10001','10001'], N: ['10001','11001','10101','10011','10001','10001','10001'],
  O: ['01110','10001','10001','10001','10001','10001','01110'], P: ['11110','10001','10001','11110','10000','10000','10000'],
  R: ['11110','10001','10001','11110','10100','10010','10001'], S: ['01111','10000','10000','01110','00001','00001','11110'],
  T: ['11111','00100','00100','00100','00100','00100','00100'], U: ['10001','10001','10001','10001','10001','10001','01110'],
  V: ['10001','10001','10001','10001','10001','01010','00100'], X: ['10001','01010','00100','00100','00100','01010','10001'],
  Y: ['10001','01010','00100','00100','00100','00100','00100'], ' ': ['00000','00000','00000','00000','00000','00000','00000'],
  '-': ['00000','00000','00000','01110','00000','00000','00000'], '.': ['00000','00000','00000','00000','00000','01100','01100'],
  '/': ['00001','00010','00010','00100','01000','01000','10000'], '2': ['01110','10001','00001','00110','01000','10000','11111'],
  '5': ['11111','10000','11110','00001','00001','10001','01110'], '%': ['11001','11010','00010','00100','01000','01011','10011'],
};
function textMask(lines) {
  // lines: {text, x, y, scale}; returns predicate(x,y)
  const rects = [];
  for (const { text, x, y, scale } of lines) {
    let cx = x;
    for (const ch of text.toUpperCase()) {
      const glyph = FONT[ch] || FONT[' '];
      glyph.forEach((row, ry) => {
        [...row].forEach((bit, rx) => {
          if (bit === '1') rects.push([cx + rx * scale, y + ry * scale, scale, scale]);
        });
      });
      cx += 6 * scale;
    }
  }
  const grid = new Set();
  for (const [rx, ry, w, h] of rects) for (let yy = ry; yy < ry + h; yy++) for (let xx = rx; xx < rx + w; xx++) grid.add(yy * 4096 + xx);
  return (x, y) => grid.has(y * 4096 + x);
}
const textWidth = (text, scale) => text.length * 6 * scale - scale;
function bannerPixel(w, h) {
  const lines = [
    { text: 'LUMINASOULS DEX', x: 430, y: 110, scale: 7 },
    { text: 'TESTNET', x: 428, y: 210, scale: 14 },
    { text: 'ROBINHOOD CHAIN', x: 424, y: 370, scale: 5 },
    { text: 'TEST FUNDS ONLY', x: 424, y: 430, scale: 5 },
    { text: 'NO REAL VALUE', x: 424, y: 490, scale: 5 },
  ];
  const mask = textMask(lines);
  const glowMask = textMask(lines.map((l) => ({ ...l, x: l.x - 3, y: l.y - 3 })));
  return (x, y) => {
    const u = x / w, v = y / h;
    let col = mix(BG_TOP, BG_BOT, v);
    const nd = Math.hypot(u - 0.85, v - 0.15);
    col = mix(col, VIOLET, Math.max(0, 0.4 - nd) * 0.9);
    const hash = Math.sin(Math.floor(u * 160) * 127.1 + Math.floor(v * 90) * 311.7) * 43758.5453;
    if (hash - Math.floor(hash) > 0.993) col = mix(col, [255, 240, 200], 0.8);
    // gold double border
    const border = (m) => x < m || y < m || x >= w - m || y >= h - m;
    if (border(14)) col = GOLD;
    if (border(26) && !border(20)) col = mix(col, GOLD, 0.55);
    // crowned orb, left side (reuse square art, mapped into left panel)
    if (x > 40 && x < 400 && y > 135 && y < 495) {
      const au = (x - 40) / 360, av = (y - 135) / 360;
      col = art(1)(au, av).slice(0, 3);
    }
    if (glowMask(x, y)) col = mix(col, GOLD, 0.45);
    if (mask(x, y)) col = GOLD_HI;
    return [...col, 255];
  };
}
writePngRect(path.join(dir, 'testnet-badge.png'), 1200, 630, bannerPixel(1200, 630));
// Standalone shareable copy at repo assets/ (apps/mobile -> repo root)
const repoAssets = path.join(__dirname, '..', '..', '..', 'assets');
fs.mkdirSync(repoAssets, { recursive: true });
writePngRect(path.join(repoAssets, 'testnet-badge.png'), 1200, 630, bannerPixel(1200, 630));

/* Splash with TESTNET wordmark under the orb. */
(function splashWithTestnet() {
  const base = art(0.9);
  const scale = 14;
  const mask = textMask([{ text: 'TESTNET', x: Math.floor((1024 - textWidth('TESTNET', scale)) / 2), y: 830, scale }]);
  const sub = textMask([{ text: 'ROBINHOOD CHAIN', x: Math.floor((1024 - textWidth('ROBINHOOD CHAIN', 7)) / 2), y: 950, scale: 7 }]);
  writePngRect(path.join(dir, 'splash.png'), 1024, 1024, (x, y) => {
    let col = base(x / 1024, y / 1024).slice(0, 3);
    if (mask(x, y)) col = GOLD_HI;
    else if (sub(x, y)) col = GOLD;
    return [...col, 255];
  });
})();
