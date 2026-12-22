import { formatUnits, parseUnits } from 'viem';
export const fmt = (v: bigint, decimals: number, max = 6): string => {
  const s = formatUnits(v, decimals);
  const [a, b = ''] = s.split('.');
  const frac = b.slice(0, max).replace(/0+$/, '');
  return frac ? `${a}.${frac}` : (a ?? '0');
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
