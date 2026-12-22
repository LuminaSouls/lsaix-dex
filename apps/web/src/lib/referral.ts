import { keccak256, hexToBytes, bytesToHex, isAddress, type Address } from 'viem';

/** Referral codes encode the referrer address (20 bytes) + 1 checksum byte
 *  in Crockford base32, so any client can resolve a code without a backend.
 *  Live registration uses a 0-SOUL ERC20 transfer invitee -> referrer: the
 *  deployed points contract has no referral entrypoint, so the Transfer
 *  event is the on-chain claim record and the owner awards both sides via
 *  the existing awardPoints() after review in Admin. */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const REFERRAL_DEFAULTS = { referrerPoints: 100, inviteePoints: 50 } as const;
export interface ReferralRecord {
  invitee: string; referrer: string; blockNumber?: string; hash?: string; at?: number;
  status: 'pending' | 'approved'; referrerPoints: number; inviteePoints: number;
}
export function referralCodeFor(address: string): string {
  if (!isAddress(address)) return '';
  const body = hexToBytes(address as Address);
  const check = hexToBytes(keccak256(body))[0] ?? 0;
  const bytes = new Uint8Array([...body, check]);
  let bits = 0; let value = 0; let out = '';
  for (const b of bytes) {
    value = (value << 8) | b; bits += 8;
    while (bits >= 5) { bits -= 5; out += ALPHABET[(value >>> bits) & 31]; }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return `LSREF-${out.replace(/(.{4})/g, '$1-').replace(/-$/, '')}`;
}
export function referrerFromCode(input: string): Address | null {
  const raw = (input ?? '').trim().toUpperCase().replace(/^LSREF-?/, '').replace(/[^0-9A-Z]/g, '')
    .replace(/O/g, '0').replace(/[IL]/g, '1');
  if (raw.length !== 34) return null;
  let bits = 0; let value = 0; const bytes: number[] = [];
  for (const ch of raw) {
    const v = ALPHABET.indexOf(ch); if (v < 0) return null;
    value = (value << 5) | v; bits += 5;
    if (bits >= 8) { bits -= 8; bytes.push((value >>> bits) & 255); }
  }
  if (bytes.length !== 21) return null;
  const body = new Uint8Array(bytes.slice(0, 20));
  if ((hexToBytes(keccak256(body))[0] ?? 0) !== bytes[20]) return null;
  const address = bytesToHex(body);
  return isAddress(address) ? address : null;
}
export const referralLinkFor = (address: string): string =>
  `https://luminasouls.github.io/lsaix-dex/web-preview/#/rewards?section=referral&ref=${encodeURIComponent(referralCodeFor(address))}`;
export const referralReason = (invitee: string, side: 'referrer' | 'invitee'): string =>
  `referral:${side}:${invitee.toLowerCase()}`;
