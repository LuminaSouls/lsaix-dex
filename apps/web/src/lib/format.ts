import { formatUnits, parseUnits } from 'viem';
import { tokenBySymbol, type TokenSymbol } from '../config';

/** Strict amount parsing: plain decimal only (no sign/scientific notation),
 *  bounded length, fractional digits must fit token decimals (parseUnits
 *  would otherwise silently round the amount the user signs). */
export const parseAmount = (v: string, sym: TokenSymbol): bigint => {
  if (typeof v !== 'string' || v.length > 42) return 0n;
  const s = v.trim().replace(',', '.');
  const decimals = tokenBySymbol(sym).decimals;
  const m = /^(\d{1,21})(?:\.(\d+))?$/.exec(s) ?? /^\.(\d+)$/.exec(s);
  if (!m) return 0n;
  const frac = m[2] ?? (s.startsWith('.') ? m[1] : '');
  if (frac && frac.length > decimals) return 0n;
  try { return parseUnits(s as `${number}`, decimals); } catch { return 0n; }
};
export const fmtRaw = (raw: bigint | string, sym: TokenSymbol, maxFrac = 6): string => {
  const v = typeof raw === 'string' ? BigInt(raw || '0') : raw;
  const n = Number(formatUnits(v, tokenBySymbol(sym).decimals));
  return fmtNum(n, maxFrac);
};
export const fmtNum = (n: number, maxFrac = 6): string => {
  if (!Number.isFinite(n)) return '0';
  if (n !== 0 && Math.abs(n) < 0.000001) return n.toExponential(2);
  return n.toLocaleString('en-US', { maximumFractionDigits: maxFrac, minimumFractionDigits: 0 });
};
export const fmtUsd = (n: number): string =>
  '$' + n.toLocaleString('en-US', { maximumFractionDigits: n >= 1000 ? 0 : 2 });
export const shortAddr = (a?: string | null): string =>
  a && a.length > 12 ? `${a.slice(0, 6)}…${a.slice(-4)}` : (a ?? '');
const LOCALES: Record<string, string> = {
  en: 'en-GB', ar: 'ar-EG', es: 'es-ES', fr: 'fr-FR', de: 'de-DE', pt: 'pt-PT',
  ru: 'ru-RU', tr: 'tr-TR', zh: 'zh-CN', ja: 'ja-JP', ko: 'ko-KR', hi: 'hi-IN',
};
export const fmtDate = (ms: number, lang: string): string =>
  new Date(ms).toLocaleString(LOCALES[lang] ?? 'en-GB', { dateStyle: 'medium', timeStyle: 'short' });
export const timeAgo = (ms: number, lang: string): string => {
  const s = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (s < 60) return lang === 'ar' ? 'الآن' : 'now';
  const m = Math.floor(s / 60); if (m < 60) return lang === 'ar' ? `قبل ${m} د` : `${m}m ago`;
  const h = Math.floor(m / 60); if (h < 24) return lang === 'ar' ? `قبل ${h} س` : `${h}h ago`;
  const d = Math.floor(h / 24); return lang === 'ar' ? `قبل ${d} يوم` : `${d}d ago`;
};

export const fmtCompact = (n: number): string => {
  if (!Number.isFinite(n)) return '—';
  const abs = Math.abs(n);
  const trim = (v: number) => v.toFixed(v >= 100 ? 0 : v >= 10 ? 1 : 2).replace(/\.0+$|(\.\d)0$/, '$1');
  if (abs >= 1e9) return `${trim(n / 1e9)}B`;
  if (abs >= 1e6) return `${trim(n / 1e6)}M`;
  if (abs >= 1e3) return `${trim(n / 1e3)}K`;
  return trim(n);
};
export const fmtUsdCompact = (n: number): string => (n > 0 ? `$${fmtCompact(n)}` : '—');
/** Like fmtUsdCompact but a real scanned zero shows "$0", not "—"
 *  (unknown values are rendered "—" by the caller passing null). */
export const fmtUsdCompact0 = (n: number): string => (n >= 0 ? `$${fmtCompact(n)}` : '—');
