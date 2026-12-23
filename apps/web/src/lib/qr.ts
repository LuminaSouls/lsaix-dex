/** Minimal QR encoder for the wallet receive address (no QR dependency in
 *  the bundle). Fixed profile, chosen because an EVM address is exactly
 *  42 chars: Version 3, error-correction level M, byte mode, single block
 *  (44 data + 26 EC codewords, capacity 42 bytes), mask pattern 0.
 *  Returns the module matrix (true = dark), or null when the text does not
 *  fit — callers then simply omit the QR and keep address + copy. */

// GF(256) with primitive polynomial x^8+x^4+x^3+x^2+1 (0x11D), generator 2.
const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) {
  EXP[i] = x; LOG[x] = i;
  x <<= 1; if (x & 0x100) x ^= 0x11d;
}
for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255]!;
const gfMul = (a: number, b: number): number =>
  (a === 0 || b === 0 ? 0 : EXP[LOG[a]! + LOG[b]!]!);

/** Reed–Solomon error-correction codewords for one block. */
function reedSolomon(data: number[], ecLen: number): number[] {
  // Generator polynomial ∏(x − α^i), i = 0..ecLen−1 (coefficients, high→low).
  let gen = [1];
  for (let i = 0; i < ecLen; i++) {
    const next = new Array<number>(gen.length + 1).fill(0);
    for (let j = 0; j < gen.length; j++) {
      next[j] = next[j]! ^ gfMul(gen[j]!, EXP[i]!); // × α^i (constant term side)
      next[j + 1] = next[j + 1]! ^ gen[j]!;             // × x
    }
    gen = next;
  }
  // Polynomial long division of data·x^ecLen by the generator.
  const rem = new Array<number>(ecLen).fill(0);
  for (const byte of data) {
    const factor = byte ^ rem.shift()!;
    rem.push(0);
    // gen is stored low→high here (gen[ecLen] is the x^ecLen coefficient).
    for (let j = 0; j < ecLen; j++) rem[j] = rem[j]! ^ gfMul(gen[ecLen - 1 - j]!, factor);
  }
  return rem;
}

const SIZE = 29;          // Version 3
const DATA_CW = 44;       // V3-M data codewords (single block)
const EC_CW = 26;         // V3-M error-correction codewords
const MAX_BYTES = 42;     // V3-M byte-mode capacity

export function qrMatrix(text: string): boolean[][] | null {
  const bytes = [...new TextEncoder().encode(text)];
  if (bytes.length === 0 || bytes.length > MAX_BYTES) return null;

  // Bitstream: byte mode (0100) + 8-bit length + payload, terminator, pads.
  const bits: number[] = [];
  const push = (value: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((value >>> i) & 1);
  };
  push(0b0100, 4); push(bytes.length, 8);
  for (const b of bytes) push(b, 8);
  push(0, Math.min(4, DATA_CW * 8 - bits.length));
  while (bits.length % 8 !== 0) bits.push(0);
  const data: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    data.push(bits.slice(i, i + 8).reduce((a, bit) => (a << 1) | bit, 0));
  }
  for (let pad = 0xec; data.length < DATA_CW; pad ^= 0xec ^ 0x11) data.push(pad);
  const codewords = [...data, ...reedSolomon(data, EC_CW)];

  const modules: boolean[][] = Array.from({ length: SIZE }, () => new Array<boolean>(SIZE).fill(false));
  const isFunction: boolean[][] = Array.from({ length: SIZE }, () => new Array<boolean>(SIZE).fill(false));
  const setFn = (x: number, y: number, dark: boolean) => {
    if (x >= 0 && x < SIZE && y >= 0 && y < SIZE) { modules[y]![x] = dark; isFunction[y]![x] = true; }
  };

  // Timing patterns.
  for (let i = 0; i < SIZE; i++) {
    setFn(6, i, i % 2 === 0);
    setFn(i, 6, i % 2 === 0);
  }
  // Finder patterns (with separators) at three corners.
  const finder = (cx: number, cy: number) => {
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const dist = Math.max(Math.abs(dx), Math.abs(dy));
      setFn(cx + dx, cy + dy, dist !== 2 && dist !== 4);
    }
  };
  finder(3, 3); finder(SIZE - 4, 3); finder(3, SIZE - 4);
  // Alignment pattern: V3 centers are [6, 22]; only (22, 22) avoids finders.
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
    setFn(22 + dx, 22 + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }

  const drawFormatBits = (mask: number) => {
    // EC level M indicator = 00; BCH(15,5) with generator 0x537, mask 0x5412.
    const d = (0b00 << 3) | mask;
    let rem = d;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ (((rem >>> 9) & 1) * 0x537);
    const bits15 = ((d << 10) | rem) ^ 0x5412;
    const bit = (i: number) => ((bits15 >>> i) & 1) !== 0;
    for (let i = 0; i <= 5; i++) setFn(8, i, bit(i));
    setFn(8, 7, bit(6)); setFn(8, 8, bit(7)); setFn(7, 8, bit(8));
    for (let i = 9; i < 15; i++) setFn(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) setFn(SIZE - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) setFn(8, SIZE - 15 + i, bit(i));
    setFn(8, SIZE - 8, true); // dark module
  };
  drawFormatBits(0); // reserve format modules before placing data

  // Place codeword bits in the standard zigzag (7 remainder bits stay 0).
  let bitIndex = 0;
  const totalBits = codewords.length * 8;
  let upward = true;
  for (let right = SIZE - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < SIZE; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const y = upward ? SIZE - 1 - vert : vert;
        if (!isFunction[y]![x]) {
          const byte = bitIndex < totalBits ? codewords[bitIndex >>> 3]! : 0;
          modules[y]![x] = ((byte >>> (7 - (bitIndex & 7))) & 1) !== 0;
          bitIndex++;
        }
      }
    }
    upward = !upward;
  }
  // Mask pattern 0: flip data modules where (row + col) is even.
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    if (!isFunction[y]![x] && (x + y) % 2 === 0) modules[y]![x] = !modules[y]![x];
  }
  drawFormatBits(0);
  return modules;
}
