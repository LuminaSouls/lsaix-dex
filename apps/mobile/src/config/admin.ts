/**
 * Admin-by-email: the project owner's Google email is NEVER written in
 * plaintext in this public repo. Only its SHA-256 hash (of the trimmed,
 * lower-cased address) is stored; the signed-in Google profile's email is
 * hashed the same way and compared. This grants the Admin UI (and demo-mode
 * admin actions). On-chain admin writes still require the owner wallet's
 * signature — the contracts enforce onlyOwner regardless of this check.
 */
import { sha256 } from '@noble/hashes/sha256';

export const ADMIN_EMAIL_SHA256 =
  '24f5bb26776ddfdf9715384bba5f67cd5fc9f61cffc5775261439acfcdc07f35';

export function emailSha256(email: string): string {
  const bytes = sha256(new TextEncoder().encode(email.trim().toLowerCase()));
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('');
}
export const isAdminEmail = (email?: string | null): boolean =>
  !!email && emailSha256(email) === ADMIN_EMAIL_SHA256;
