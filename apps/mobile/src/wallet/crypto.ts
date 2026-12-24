/**
 * Wallet encryption at rest.
 * - KDF: PBKDF2-HMAC-SHA256, 210k iterations, 16-byte random salt (@noble/hashes, audited pure JS).
 *   (OWASP's 600k target measured >10s/unlock with pure-JS PBKDF2 on low-end
 *   hardware; 210k + 6-digit minimum الرمز السري + persisted exponential lockout +
 *   SecureStore is the chosen tradeoff for this testnet wallet. Raise
 *   ITERATIONS if a native KDF becomes available — blobs carry their own
 *   iteration count, so old backups keep working.)
 * - Cipher: AES-256-GCM, 12-byte random nonce per encryption (@noble/ciphers).
 *   Salt AND nonce are freshly drawn from the expo-crypto CSPRNG on every
 *   encrypt (create / import / الرمز السري change), so nonce reuse under one derived
 *   key cannot occur in practice.
 * - Plaintext secret exists only in memory while unlocked. Only the encrypted
 *   blob is stored (SecureStore) / exported as backup.
 */
import { gcm } from '@noble/ciphers/aes';
import { pbkdf2 } from '@noble/hashes/pbkdf2';
import { sha256 } from '@noble/hashes/sha256';
import { getRandomBytesAsync } from 'expo-crypto';
import { normalizePasswordText, passwordVariants } from './passwordText';

export interface EncryptedBlob {
  v: 1; kdf: 'pbkdf2-sha256'; iterations: number;
  salt: string; nonce: string; ciphertext: string; // base64
}
const ITERATIONS = 210_000;
/** Bounds for blobs arriving from an imported backup (untrusted): a crafted
 *  blob must not hang the app with 10^9 KDF iterations or a giant payload,
 *  and a weakened blob (few iterations) is refused outright. */
export const MIN_BLOB_ITERATIONS = 100_000;
export const MAX_BLOB_ITERATIONS = 2_000_000;
const b64 = (bytes: Uint8Array): string => {
  let s = ''; bytes.forEach((b) => { s += String.fromCharCode(b); });
  return globalThis.btoa(s);
};
const unb64 = (s: string): Uint8Array => {
  if (typeof s !== 'string' || s.length > 8192 || !/^[A-Za-z0-9+/]+={0,2}$/.test(s)) {
    throw new Error('INVALID_BLOB');
  }
  const bin = globalThis.atob(s); const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};
const utf8 = (s: string) => new TextEncoder().encode(s);
const fromUtf8 = (b: Uint8Array) => new TextDecoder().decode(b);
const derive = (pin: string, salt: Uint8Array, iterations: number) =>
  pbkdf2(sha256, utf8(pin), salt, { c: iterations, dkLen: 32 });

export async function encryptSecret(plaintext: string, pin: string): Promise<EncryptedBlob> {
  const salt = await getRandomBytesAsync(16);
  const nonce = await getRandomBytesAsync(12);
  // Normalized form (Arabic digits -> ASCII, trimmed): the same PIN
  // typed on either keyboard opens it on web and mobile alike.
  const key = derive(normalizePasswordText(pin), salt, ITERATIONS);
  const ciphertext = gcm(key, nonce).encrypt(utf8(plaintext));
  return { v: 1, kdf: 'pbkdf2-sha256', iterations: ITERATIONS, salt: b64(salt), nonce: b64(nonce), ciphertext: b64(ciphertext) };
}
export function decryptSecret(blob: EncryptedBlob, pin: string): string {
  if (!blob || blob.v !== 1 || blob.kdf !== 'pbkdf2-sha256') throw new Error('UNSUPPORTED_BLOB');
  if (!Number.isInteger(blob.iterations)
    || blob.iterations < MIN_BLOB_ITERATIONS || blob.iterations > MAX_BLOB_ITERATIONS) {
    throw new Error('INVALID_BLOB');
  }
  const salt = unb64(blob.salt); const nonce = unb64(blob.nonce); const ct = unb64(blob.ciphertext);
  if (salt.length < 16 || salt.length > 32 || nonce.length !== 12 || ct.length < 17 || ct.length > 4096) {
    throw new Error('INVALID_BLOB');
  }
  // Try the normalized form first, then the raw forms, so a backup
  // encrypted before normalization (Arabic digits / stray space)
  // still opens with the same PIN the user set.
  let lastError: unknown = null;
  for (const variant of passwordVariants(pin)) {
    try {
      const key = derive(variant, salt, blob.iterations);
      return fromUtf8(gcm(key, nonce).decrypt(ct)); // throws on wrong الرمز السري (GCM tag)
    } catch (e) { lastError = e; }
  }
  throw lastError instanceof Error ? lastError : new Error('WRONG_PIN');
}

/* ---- Raw-key encryption for the local wallet ----
 * The wallet secret is AES-256-GCM encrypted under a random 32-byte device
 * key; both the key and the ciphertext live in SecureStore (Keychain /
 * Keystore, this-device-only, unlocked-device required). Opening the app
 * opens the saved wallet; anyone with the unlocked device can open the
 * app, so the recovery phrase remains the user's own backup
 * responsibility and lock/exit + device lock matter. */
export interface RawKeyBlob { v: 2; nonce: string; ciphertext: string; }
export async function encryptWithRawKey(plaintext: string, key: Uint8Array): Promise<RawKeyBlob> {
  if (key.length !== 32) throw new Error('INVALID_KEY');
  const nonce = await getRandomBytesAsync(12);
  const ciphertext = gcm(key, nonce).encrypt(utf8(plaintext));
  return { v: 2, nonce: b64(nonce), ciphertext: b64(ciphertext) };
}
export function decryptWithRawKey(blob: RawKeyBlob, key: Uint8Array): string {
  if (!blob || blob.v !== 2 || key.length !== 32) throw new Error('UNSUPPORTED_BLOB');
  return fromUtf8(gcm(key, unb64(blob.nonce)).decrypt(unb64(blob.ciphertext)));
}
export const bytesToB64 = b64;
export const b64ToBytes = unb64;
