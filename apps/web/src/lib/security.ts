/** Input-validation helpers (security audit hardening). Anything from the
 *  chain, localStorage, or user metadata is untrusted. */

/** Only https URLs may be loaded as images/links. Rejects javascript:,
 *  data:, http: (tracking/MITM), and credentialed URLs. */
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

/** Strip control chars + bidi overrides (spoofing) and cap length. */
export function sanitizeText(v: unknown, maxLen = 64): string {
  if (typeof v !== 'string') return '';
  return v
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export const sanitizeSymbol = (v: unknown): string => sanitizeText(v, 16).replace(/\s/g, '');

export function boundedInt(v: string, min: number, max: number): number {
  const s = v.trim();
  if (!/^\d{1,10}$/.test(s)) return NaN;
  const n = Number(s);
  return n >= min && n <= max ? n : NaN;
}

export const isTxHash = (v: unknown): v is string =>
  typeof v === 'string' && /^0x[0-9a-fA-F]{64}$/.test(v);
export const isAddressLike = (v: unknown): v is string =>
  typeof v === 'string' && /^0x[0-9a-fA-F]{40}$/.test(v);

export const normalizePromoCode = (v: string): string => v.trim().toUpperCase();
export const isPlausiblePromoCode = (v: string): boolean =>
  /^[A-Z0-9-]{4,64}$/.test(normalizePromoCode(v));
export const isPlausibleHandle = (v: string): boolean =>
  /^@?[A-Za-z0-9_]{1,15}$/.test(v.trim());

/** Discord username (2-32 chars: letters/digits/_/.), legacy name#1234,
 *  or numeric user ID (snowflake). Optional leading @. */
export const isPlausibleDiscordId = (v: string): boolean =>
  /^@?[A-Za-z0-9_.]{2,32}(#[0-9]{4})?$/.test(v.trim());

/** Promo code from the WebCrypto CSPRNG: 12 chars over a 32-symbol alphabet
 *  = 60 bits, modulo-unbiased (256 % 32 === 0). Format LS-XXXX-XXXX-XXXX. */
export function generatePromoCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  const chars = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
  return `LS-${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}`;
}

/** Download a text file (snapshot/winners export). */
export function downloadText(filename: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
