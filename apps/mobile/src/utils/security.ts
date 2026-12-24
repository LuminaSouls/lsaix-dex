/** Shared input-validation helpers (security audit hardening).
 *  Anything arriving from the chain, a QR/deep link, local storage, or a
 *  metadata URI is untrusted: sanitize before rendering or persisting. */
import * as Clipboard from 'expo-clipboard';

/** Only https URLs may be loaded as images / metadata. Rejects
 *  javascript:, data:, file:, http: (tracking / MITM), and credentialed URLs. */
export function safeHttpsUrl(v: unknown, maxLen = 512): string {
  if (typeof v !== 'string') return '';
  const s = v.trim();
  if (!s || s.length > maxLen) return '';
  try {
    const u = new URL(s);
    if (u.protocol !== 'https:' || u.username || u.password) return '';
    return u.toString();
  } catch { return ''; }
}

/** Strip control chars + bidi overrides (spoofing: e.g. a token named
 *  "SOUL\u202E..." rendering reversed) and cap length. */
export function sanitizeText(v: unknown, maxLen = 64): string {
  if (typeof v !== 'string') return '';
  return v
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export const sanitizeSymbol = (v: unknown): string =>
  sanitizeText(v, 16).replace(/\s/g, '');

/** Strict bounded integer from user text; NaN when malformed/out of range.
 *  Rejects scientific notation, signs, decimals, huge values. */
export function boundedInt(v: string, min: number, max: number): number {
  const s = v.trim();
  if (!/^\d{1,10}$/.test(s)) return NaN;
  const n = Number(s);
  return n >= min && n <= max ? n : NaN;
}

export const isTxHash = (v: unknown): v is string =>
  typeof v === 'string' && /^0x[0-9a-fA-F]{64}$/.test(v);

/** Promo codes: generated LS-XXXX-XXXX-XXXX; accept legacy short codes too,
 *  but bound length/charset so a pasted blob can't reach the contract. */
export const normalizePromoCode = (v: string): string => v.trim().toUpperCase();
export const isPlausiblePromoCode = (v: string): boolean =>
  /^[A-Z0-9-]{4,64}$/.test(normalizePromoCode(v));

export const isPlausibleHandle = (v: string): boolean =>
  /^@?[A-Za-z0-9_]{1,15}$/.test(v.trim());

/** Discord username (2-32 chars: letters/digits/_/.), legacy name#1234,
 *  or numeric user ID (snowflake). Optional leading @. */
export const isPlausibleDiscordId = (v: string): boolean =>
  /^@?[A-Za-z0-9_.]{2,32}(#[0-9]{4})?$/.test(v.trim());

/** Copy sensitive text and auto-clear the clipboard after `clearMs`
 *  (only if it still holds our value, so we don't clobber a later copy). */
export async function copySensitive(text: string, clearMs = 60_000): Promise<void> {
  await Clipboard.setStringAsync(text);
  setTimeout(() => {
    void Clipboard.getStringAsync()
      .then((cur) => { if (cur === text) return Clipboard.setStringAsync(''); return undefined; })
      .catch(() => undefined);
  }, clearMs);
}
