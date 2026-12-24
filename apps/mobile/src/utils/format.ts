import { formatUnits, parseUnits } from 'viem';
export const fmt = (v: bigint, decimals: number, max = 6): string => {
  const s = formatUnits(v, decimals);
  const [a, b = ''] = s.split('.');
  // Tiny positions (e.g. 0.0000005 LP) must not render as 0: extend the
  // fraction until the first significant digits are visible.
  let width = max;
  if (v !== 0n && (a === '0' || a === '-0') && !/[1-9]/.test(b.slice(0, width))) {
    const first = b.search(/[1-9]/);
    if (first >= 0) width = Math.min(decimals, first + 3);
  }
  const frac = b.slice(0, width).replace(/0+$/, '');
  const grouped = (a ?? '0').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return frac ? `${grouped}.${frac}` : grouped;
};
/** Strict amount parsing: plain decimal only (no sign, no scientific
 *  notation, no thousands separators), bounded length, and fractional
 *  digits must fit the token's decimals — viem's parseUnits would otherwise
 *  silently round e.g. 1.1234567 tUSDC, changing the amount the user sees
 *  vs. the amount signed. Anything malformed parses to 0 (callers disable
 *  the action on 0). */
export const parseAmount = (s: string, decimals: number): bigint => {
  if (typeof s !== 'string' || s.length > 42) return 0n;
  const clean = s.trim().replace(',', '.');
  const m = /^(\d{1,21})(?:\.(\d+))?$/.exec(clean) ?? /^\.(\d+)$/.exec(clean);
  if (!m) return 0n;
  const frac = m[2] ?? (clean.startsWith('.') ? m[1] : '');
  if (frac && frac.length > decimals) return 0n;
  try { return parseUnits(clean as `${number}`, decimals); } catch { return 0n; }
};
/** Compact number for cards: 1.23K / 4.5M / 6.7B — never overflows 360px. */
export const fmtCompactNum = (n: number): string => {
  if (!Number.isFinite(n)) return '—';
  const abs = Math.abs(n);
  const trim = (v: number) => v.toFixed(v >= 100 ? 0 : v >= 10 ? 1 : 2).replace(/\.0+$|(\.\d)0$/, '$1');
  if (abs >= 1e9) return `${trim(n / 1e9)}B`;
  if (abs >= 1e6) return `${trim(n / 1e6)}M`;
  if (abs >= 1e3) return `${trim(n / 1e3)}K`;
  if (abs > 0 && abs < 0.01) {
    // 0.001 SOUL staking positions rendered as "0" with 2dp trimming.
    return n.toFixed(6).replace(/0+$/, '').replace(/\.$/, '');
  }
  return trim(n);
};
/** Compact token amount from bigint base units (reserves, balances in cards). */
export const fmtCompact = (v: bigint, decimals: number): string =>
  fmtCompactNum(Number(v) / 10 ** decimals);
/** Compact USD: $1.23M instead of $1,234,567. */
export const fmtUsdCompact = (n: number): string => (n > 0 ? `$${fmtCompactNum(n)}` : '—');
/** Like fmtUsdCompact but a real scanned zero shows "$0", not "—"
 *  (unknown values are rendered "—" by the caller passing null). */
export const fmtUsdCompact0 = (n: number): string => (n >= 0 ? `$${fmtCompactNum(n)}` : '—');
export const shortAddr = (a?: string | null) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : '—');
export const deadline = () => BigInt(Math.floor(Date.now() / 1000) + 20 * 60);
export const fmtCountdown = (ms: number): string => {
  if (ms <= 0) return '0m';
  const sec = Math.floor(ms / 1000);
  const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m ${s}s`;
};
export const fmtDate = (ms: number): string => (ms > 0 ? new Date(ms).toLocaleString() : '—');
