/**
 * LuminaSouls UID — a permanent, unique ID for every wallet/account.
 *
 * It is a checksummed Crockford-base32 encoding of the wallet address
 * itself (LS-XXXX-…), so it needs no server or registry, is identical
 * on web and mobile for the same wallet, and resolves back to exactly
 * one address for "send by UID" — distinct from sending to a raw
 * 0x address. The 4-char checksum rejects typos before any transfer.
 */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

function checksum(bytes: Uint8Array): string {
  // FNV-1a 32-bit over the address bytes, folded to 4 base32 chars.
  let h = 0x811c9dc5;
  for (const b of bytes) { h ^= b; h = Math.imul(h, 0x01000193) >>> 0; }
  let out = '';
  for (let i = 0; i < 4; i++) { out += ALPHABET[h & 31]; h >>>= 5; }
  return out;
}

export function uidForAddress(address: string | null | undefined): string | null {
  if (!address || !/^0x[0-9a-fA-F]{40}$/.test(address)) return null;
  const bytes = new Uint8Array(20);
  for (let i = 0; i < 20; i++) bytes[i] = parseInt(address.slice(2 + i * 2, 4 + i * 2), 16);
  let bits = 0; let value = 0; let body = '';
  for (const b of bytes) {
    value = (value << 8) | b; bits += 8;
    while (bits >= 5) { bits -= 5; body += ALPHABET[(value >>> bits) & 31]; }
    value &= (1 << bits) - 1;
  }
  const raw = body + checksum(bytes); // 32 + 4 chars
  return `LS-${raw.replace(/(.{4})(?=.)/g, '$1-')}`;
}

/** Resolve a UID back to its wallet address, or null if invalid. */
export function addressFromUid(uid: string): string | null {
  const raw = uid.trim().toUpperCase().replace(/^LS-?/, '').replace(/[\s-]/g, '')
    .replace(/O/g, '0').replace(/[IL]/g, '1');
  if (!/^[0-9A-HJKMNP-TV-Z]{36}$/.test(raw)) return null;
  const bytes = new Uint8Array(20);
  let bits = 0; let value = 0; let at = 0;
  for (const ch of raw.slice(0, 32)) {
    value = (value << 5) | ALPHABET.indexOf(ch); bits += 5;
    if (bits >= 8) { bits -= 8; bytes[at++] = (value >>> bits) & 0xff; }
    value &= (1 << bits) - 1;
  }
  if (at !== 20 || checksum(bytes) !== raw.slice(32)) return null;
  return `0x${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

export const isUidLike = (v: string): boolean => addressFromUid(v) !== null;
