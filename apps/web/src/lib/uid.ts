/**
 * LuminaSouls UID — a small numeric ID (10 digits, Binance-style) for
 * every wallet/account, shown in the profile and the wallet.
 *
 * It is derived deterministically from the wallet address (same wallet
 * = same UID on web and mobile, different wallet = different UID), so
 * no server or registry account is needed. Because a short numeric ID
 * cannot encode the address, "send by UID" resolves it against the
 * platform's on-chain participants (SOUL / fUSDT transfer senders and
 * recipients + points holders — see resolveUidOnchain), exactly like
 * the short referral code. A brand-new wallet with no on-chain
 * activity yet activates its UID once with the same 0-SOUL registry
 * transfer used for referral codes. The old long LS-… UID still
 * resolves offline for backward compatibility.
 */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

function legacyChecksum(bytes: Uint8Array): string {
  let h = 0x811c9dc5;
  for (const b of bytes) { h ^= b; h = Math.imul(h, 0x01000193) >>> 0; }
  let out = '';
  for (let i = 0; i < 4; i++) { out += ALPHABET[h & 31]; h >>>= 5; }
  return out;
}

const addrBytes = (address: string): Uint8Array | null => {
  if (!/^0x[0-9a-fA-F]{40}$/.test(address)) return null;
  const bytes = new Uint8Array(20);
  for (let i = 0; i < 20; i++) bytes[i] = parseInt(address.slice(2 + i * 2, 4 + i * 2), 16);
  return bytes;
};

/** 10-digit numeric UID for a wallet address (digits only). */
export function uidForAddress(address: string | null | undefined): string | null {
  if (!address) return null;
  const bytes = addrBytes(address);
  if (!bytes) return null;
  // FNV-1a 64-bit over the address bytes, folded into 1,000,000,000..
  // 9,999,999,999 so the UID is always exactly 10 digits.
  let h = 0xcbf29ce484222325n;
  for (const b of bytes) { h ^= BigInt(b); h = (h * 0x100000001b3n) & 0xffffffffffffffffn; }
  h ^= h >> 33n; h = (h * 0xff51afd7ed558ccdn) & 0xffffffffffffffffn; h ^= h >> 33n;
  return String(1000000000n + (h % 9000000000n));
}

/** True for a small numeric UID (10 digits). */
export const isNumericUid = (v: string): boolean => /^\d{10}$/.test(v.trim());

/**
 * Resolve a UID to its wallet address.
 * - Numeric UID: matched against candidate platform addresses
 *   (on-chain participants fetched by resolveUidOnchain).
 * - Legacy long LS-… UID: decoded offline (self-contained).
 */
export function addressFromUid(
  uid: string, candidates: Iterable<string> = [],
): string | null {
  const v = uid.trim();
  if (isNumericUid(v)) {
    for (const c of candidates) {
      if (uidForAddress(c) === v) return c.toLowerCase();
    }
    return null;
  }
  const raw = v.toUpperCase().replace(/^LS-?/, '').replace(/[\s-]/g, '')
    .replace(/O/g, '0').replace(/[IL]/g, '1');
  if (!/^[0-9A-HJKMNP-TV-Z]{36}$/.test(raw)) return null;
  const bytes = new Uint8Array(20);
  let bits = 0; let value = 0; let at = 0;
  for (const ch of raw.slice(0, 32)) {
    value = (value << 5) | ALPHABET.indexOf(ch); bits += 5;
    if (bits >= 8) { bits -= 8; bytes[at++] = (value >>> bits) & 0xff; }
    value &= (1 << bits) - 1;
  }
  if (at !== 20 || legacyChecksum(bytes) !== raw.slice(32)) return null;
  return `0x${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

export const isUidLike = (v: string): boolean =>
  isNumericUid(v) || addressFromUid(v) !== null;
