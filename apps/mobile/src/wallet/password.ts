/**
 * Wallet password / PIN — set while creating a wallet by recovery
 * phrase (with the phone fingerprint as a second confirmation when
 * available), and required in Settings before the recovery phrase or
 * private key is shown. Only a PBKDF2-HMAC-SHA256 verifier (random
 * salt, 210k iterations) is kept in SecureStore, keyed by — and bound
 * to — that wallet's address: every wallet has its own password, and
 * a verifier copied to another address never verifies. It is NOT the
 * Google Drive backup password (separate field in Settings) and we
 * cannot reset it; the recovery phrase remains the way back.
 */
import * as SecureStore from 'expo-secure-store';
import { getRandomBytesAsync } from 'expo-crypto';
import { pbkdf2 } from '@noble/hashes/pbkdf2';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToB64, b64ToBytes } from './crypto';
import { pinPolicyError } from './storage';
import { normalizePasswordText, passwordVariants } from './passwordText';

const STORE_OPTS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};
const ITERATIONS = 210_000;
const keyFor = (address: string): string =>
  `lsaix.walletPassword.v1.${address.toLowerCase()}`;
const WEAK_PASSWORDS = new Set(['password', 'password1', 'qwerty123',
  '12345678', '123456789', '87654321', '11111111', '00000000']);

/** Password: 8+ chars. Numeric PIN: the existing 6–12 digit PIN policy. */
export function walletPasswordError(rawPassword: string): string | null {
  const password = normalizePasswordText(rawPassword);
  if (/^\d+$/.test(password)) {
    const err = pinPolicyError(password);
    return err === 'PIN_TOO_WEAK' ? 'WALLET_PASSWORD_TOO_WEAK'
      : err ? 'WALLET_PASSWORD_TOO_SHORT' : null;
  }
  if (password.length < 8) return 'WALLET_PASSWORD_TOO_SHORT';
  if (WEAK_PASSWORDS.has(password.toLowerCase())) return 'WALLET_PASSWORD_TOO_WEAK';
  return null;
}

const hashOf = (password: string, address: string, salt: Uint8Array, iterations: number) =>
  pbkdf2(sha256, new TextEncoder().encode(`${address.toLowerCase()}:${password}`),
    salt, { c: iterations, dkLen: 32 });

export async function setWalletPassword(
  address: string, password: string,
): Promise<void> {
  const err = walletPasswordError(password);
  if (err) throw new Error(err);
  if (!/^0x[0-9a-fA-F]{40}$/.test(address)) throw new Error('NO_WALLET');
  const salt = await getRandomBytesAsync(16);
  await SecureStore.setItemAsync(keyFor(address), JSON.stringify({
    v: 1, address: address.toLowerCase(), iterations: ITERATIONS,
    salt: bytesToB64(salt),
    hash: bytesToB64(hashOf(normalizePasswordText(password), address, salt, ITERATIONS)),
  }), STORE_OPTS);
}

export async function hasWalletPassword(
  address: string | null | undefined,
): Promise<boolean> {
  if (!address) return false;
  try { return !!(await SecureStore.getItemAsync(keyFor(address))); }
  catch { return false; }
}

/** True only for the exact password set for THIS wallet address. */
export async function verifyWalletPassword(
  address: string, password: string,
): Promise<boolean> {
  try {
    const raw = await SecureStore.getItemAsync(keyFor(address));
    if (!raw || !password) return false;
    const rec = JSON.parse(raw) as {
      v?: number; address?: string; iterations?: number; salt?: string; hash?: string;
    };
    if (rec.v !== 1 || rec.address !== address.toLowerCase()
      || !Number.isInteger(rec.iterations)
      || (rec.iterations as number) < 100_000
      || (rec.iterations as number) > 2_000_000 || !rec.salt || !rec.hash) return false;
    const expected = b64ToBytes(rec.hash);
    // Normalized first, then raw forms (pre-normalization verifiers).
    for (const variant of passwordVariants(password)) {
      const hash = hashOf(variant, address, b64ToBytes(rec.salt), rec.iterations as number);
      if (hash.length !== expected.length) continue;
      let diff = 0;
      for (let i = 0; i < hash.length; i++) diff |= (hash[i] as number) ^ (expected[i] as number);
      if (diff === 0) return true;
    }
    return false;
  } catch { return false; }
}

export async function clearWalletPassword(address: string): Promise<void> {
  try { await SecureStore.deleteItemAsync(keyFor(address)); } catch { /* ignore */ }
}

/** Change the wallet password/PIN: the CURRENT one must verify for
 *  this exact address first, then the new one replaces its verifier.
 *  There is no reset: only a one-way verifier is stored, never the
 *  password itself, so a forgotten old password cannot be recovered
 *  by us — the recovery phrase is the way back. */
export async function changeWalletPassword(
  address: string, oldPassword: string, newPassword: string,
): Promise<void> {
  if (!(await verifyWalletPassword(address, oldPassword))) {
    throw new Error('WALLET_PASSWORD_WRONG');
  }
  await setWalletPassword(address, newPassword);
}
