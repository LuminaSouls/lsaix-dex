import * as SecureStore from 'expo-secure-store';
import { generateMnemonic, mnemonicToAccount, privateKeyToAccount, english } from 'viem/accounts';
import { isAddress, type Address, type Hex, type LocalAccount } from 'viem';
import { sha256 } from '@noble/hashes/sha256';
import { encryptSecret, decryptSecret, encryptWithRawKey, decryptWithRawKey, bytesToB64, b64ToBytes, type EncryptedBlob, type RawKeyBlob } from './crypto';
import { getRandomBytesAsync } from 'expo-crypto';

export type SecretKind = 'mnemonic' | 'privateKey';
export interface WalletMeta { address: Address; kind: SecretKind; createdAt: number; }
const BLOB_KEY = 'lsaix.wallet.blob.v1';
const META_KEY = 'lsaix.wallet.meta.v1';
const ATTEMPTS_KEY = 'lsaix.wallet.attempts.v1';
const BACKUP_ATTEMPTS_KEY = 'lsaix.wallet.backupAttempts.v1';

/** Keychain/Keystore entries stay on this device and require an unlocked
 *  device; they are excluded from cloud/device-migration backups. */
const STORE_OPTS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};
const setSecure = (k: string, v: string) => SecureStore.setItemAsync(k, v, STORE_OPTS);

/* ---------------- الرمز السري policy ---------------- */
/** New/changed الرمز السريs: 6–12 digits, not a repeated digit, not a straight
 *  sequence, not a well-known weak الرمز السري. (A 4-digit الرمز السري has only 10^4
 *  combinations — an exported backup could be brute-forced offline despite
 *  PBKDF2. Legacy 4-digit الرمز السريs still unlock/restore so nobody is locked out,
 *  but any الرمز السري change must meet this policy.) */
const WEAK_PINS = new Set([
  '123456', '654321', '111111', '000000', '123123', '112233', '121212',
  '123321', '666666', '777777', '888888', '999999', '1234567', '12345678',
  '87654321', '11111111', '00000000', '123456789', '987654321',
]);
export function pinPolicyError(pin: string): string | null {
  if (!/^\d{6,12}$/.test(pin)) return 'PIN_TOO_SHORT';
  if (WEAK_PINS.has(pin)) return 'PIN_TOO_WEAK';
  if (/^(\d)\1+$/.test(pin)) return 'PIN_TOO_WEAK';
  const asc = '0123456789'; const desc = '9876543210';
  if (asc.includes(pin) || desc.includes(pin)) return 'PIN_TOO_WEAK';
  return null;
}
export function assertStrongPin(pin: string): void {
  const err = pinPolicyError(pin);
  if (err) throw new Error(err);
}

/* ---------------- Brute-force throttling ----------------
 * Persisted in SecureStore so killing/restarting the app does not reset it.
 * First 4 failures are free (typos); then exponential backoff
 * 30s, 1m, 2m, 4m … capped at 30m. After 15 consecutive failures the local
 * encrypted wallet is wiped (restore from seed/backup) — same model as
 * mobile OS "erase after N failed passcodes". Success resets the counter.
 * Backup-import attempts use a separate counter with the same backoff but
 * no wipe (the blob is user-supplied; it must not destroy the live wallet). */
export const MAX_PIN_FAILURES = 15;
interface Attempts { fails: number; lockedUntil: number; }
async function loadAttempts(key: string): Promise<Attempts> {
  try {
    const raw = await SecureStore.getItemAsync(key);
    if (raw) {
      const p = JSON.parse(raw) as Attempts;
      if (Number.isInteger(p.fails) && p.fails >= 0 && Number.isFinite(p.lockedUntil)) return p;
    }
  } catch { /* treat as fresh */ }
  return { fails: 0, lockedUntil: 0 };
}
const backoffMs = (fails: number): number =>
  fails < 5 ? 0 : Math.min(30 * 60_000, 30_000 * 2 ** (fails - 5));
async function assertNotLocked(key: string): Promise<void> {
  const a = await loadAttempts(key);
  const wait = a.lockedUntil - Date.now();
  if (wait > 0) throw new Error(`PIN_LOCKED:${Math.ceil(wait / 1000)}`);
}
async function recordFailure(key: string, wipeWallet: boolean): Promise<never> {
  const a = await loadAttempts(key);
  const fails = a.fails + 1;
  if (wipeWallet && fails >= MAX_PIN_FAILURES) {
    await deleteWallet();
    await SecureStore.deleteItemAsync(key);
    throw new Error('PIN_WIPED');
  }
  await setSecure(key, JSON.stringify({ fails, lockedUntil: Date.now() + backoffMs(fails) }));
  const wait = Math.ceil(backoffMs(fails) / 1000);
  throw new Error(wait > 0 ? `PIN_LOCKED:${wait}` : 'WRONG_PIN');
}
const recordSuccess = (key: string) => SecureStore.deleteItemAsync(key).catch(() => undefined);

/* ---------------- Secret handling ---------------- */
export const newMnemonic = (): string => generateMnemonic(english, 128);

/** BIP39 checksum validation. viem's mnemonicToAccount silently derives a
 *  (different, empty) wallet from a typo'd phrase, so verify the checksum
 *  ourselves before accepting an imported/restored phrase. */
export function isValidMnemonic(phrase: string): boolean {
  const words = phrase.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (![12, 15, 18, 21, 24].includes(words.length)) return false;
  const idx = words.map((w) => english.indexOf(w));
  if (idx.some((i) => i < 0)) return false;
  const bits = idx.map((i) => i.toString(2).padStart(11, '0')).join('');
  const entropyBits = (bits.length / 33) * 32;
  const entropy = new Uint8Array(entropyBits / 8);
  for (let i = 0; i < entropy.length; i++) {
    entropy[i] = parseInt(bits.slice(i * 8, i * 8 + 8), 2);
  }
  const hashBits = Array.from(sha256(entropy))
    .map((b) => b.toString(2).padStart(8, '0')).join('');
  return bits.slice(entropyBits) === hashBits.slice(0, bits.length - entropyBits);
}

export function accountFromSecret(kind: SecretKind, secret: string): LocalAccount {
  if (kind === 'mnemonic') {
    const phrase = secret.trim().toLowerCase().replace(/\s+/g, ' ');
    if (!isValidMnemonic(phrase)) throw new Error('INVALID_MNEMONIC');
    return mnemonicToAccount(phrase);
  }
  const pk = (secret.trim().startsWith('0x') ? secret.trim() : `0x${secret.trim()}`) as Hex;
  if (!/^0x[0-9a-fA-F]{64}$/.test(pk) || /^0x0{64}$/.test(pk)) throw new Error('INVALID_KEY');
  return privateKeyToAccount(pk);
}

export async function saveWallet(
  kind: SecretKind, secret: string, pin: string,
  opts?: { allowLegacyPin?: boolean },
): Promise<WalletMeta> {
  if (!opts?.allowLegacyPin) assertStrongPin(pin);
  const account = accountFromSecret(kind, secret);
  const blob = await encryptSecret(JSON.stringify({ kind, secret }), pin);
  const meta: WalletMeta = { address: account.address, kind, createdAt: Date.now() };
  await setSecure(BLOB_KEY, JSON.stringify(blob));
  await setSecure(META_KEY, JSON.stringify(meta));
  return meta;
}
export async function loadMeta(): Promise<WalletMeta | null> {
  try {
    const raw = await SecureStore.getItemAsync(META_KEY);
    if (!raw) return null;
    const m = JSON.parse(raw) as WalletMeta;
    if (!isAddress(m.address) || (m.kind !== 'mnemonic' && m.kind !== 'privateKey')) return null;
    return m;
  } catch { return null; }
}
function parseSecretPayload(plain: string): { kind: SecretKind; secret: string } {
  const p = JSON.parse(plain) as { kind: SecretKind; secret: string };
  if ((p.kind !== 'mnemonic' && p.kind !== 'privateKey') || typeof p.secret !== 'string'
    || p.secret.length > 512) throw new Error('INVALID_BLOB');
  return p;
}
export async function unlockWallet(pin: string): Promise<{ kind: SecretKind; secret: string; account: LocalAccount }> {
  const raw = await SecureStore.getItemAsync(BLOB_KEY);
  if (!raw) throw new Error('NO_WALLET');
  await assertNotLocked(ATTEMPTS_KEY);
  try {
    const { kind, secret } = parseSecretPayload(decryptSecret(JSON.parse(raw) as EncryptedBlob, pin));
    const account = accountFromSecret(kind, secret);
    await recordSuccess(ATTEMPTS_KEY);
    return { kind, secret, account };
  } catch (e) {
    // A malformed local blob is not a الرمز السري guess; don't count it toward wipe.
    if (e instanceof Error && (e.message === 'INVALID_BLOB' || e.message === 'UNSUPPORTED_BLOB')) throw e;
    return recordFailure(ATTEMPTS_KEY, true);
  }
}
/** Verify a الرمز السري without handing the secret to the caller (export/delete gates). */
export async function verifyPin(pin: string): Promise<void> {
  await unlockWallet(pin);
}
export async function exportBackup(): Promise<string> {
  const [blob, meta] = await Promise.all([SecureStore.getItemAsync(BLOB_KEY), loadMeta()]);
  if (!blob || !meta) throw new Error('NO_WALLET');
  return JSON.stringify({ app: 'luminasouls-dex', type: 'encrypted-wallet-backup', meta, blob: JSON.parse(blob) }, null, 2);
}
export async function importBackup(json: string, pin: string): Promise<WalletMeta> {
  if (typeof json !== 'string' || json.length > 16_384) throw new Error('INVALID_BACKUP');
  await assertNotLocked(BACKUP_ATTEMPTS_KEY);
  let parsed: { blob: EncryptedBlob; meta: WalletMeta };
  try {
    parsed = JSON.parse(json) as { blob: EncryptedBlob; meta: WalletMeta };
  } catch { throw new Error('INVALID_BACKUP'); }
  if (!parsed.blob || !parsed.meta || !isAddress(parsed.meta.address)) throw new Error('INVALID_BACKUP');
  try {
    const { kind, secret } = parseSecretPayload(decryptSecret(parsed.blob, pin));
    // The meta block is plaintext and spoofable: the address the secret
    // actually controls must match it, or the UI would show a wrong address.
    if (accountFromSecret(kind, secret).address.toLowerCase() !== parsed.meta.address.toLowerCase()) {
      throw new Error('INVALID_BACKUP');
    }
    await recordSuccess(BACKUP_ATTEMPTS_KEY);
    // Re-encrypt with fresh salt/nonce. Legacy (4-digit) backup الرمز السريs are
    // accepted here so old backups restore; changing the الرمز السري afterwards
    // enforces the current policy.
    return await saveWallet(kind, secret, pin, { allowLegacyPin: true });
  } catch (e) {
    if (e instanceof Error && ['INVALID_BLOB', 'UNSUPPORTED_BLOB', 'INVALID_BACKUP'].includes(e.message)) throw e;
    return recordFailure(BACKUP_ATTEMPTS_KEY, false);
  }
}
export async function changePin(oldPin: string, newPin: string): Promise<void> {
  assertStrongPin(newPin);
  const { kind, secret } = await unlockWallet(oldPin); // throttled
  await saveWallet(kind, secret, newPin);
}
export async function deleteWallet(): Promise<void> {
  await SecureStore.deleteItemAsync(BLOB_KEY);
  await SecureStore.deleteItemAsync(META_KEY);
  await SecureStore.deleteItemAsync(ATTEMPTS_KEY);
}

/* ---------------- Google-provisioned wallet (no الرمز السري) ----------------
 * Sign-in is Google-only. The canonical wallet is decided by the Drive
 * vault sync (auth/walletVault.ts) and only then stored here, encrypted
 * under a random device key in SecureStore keyed by a hash of the Google
 * `sub` id, together with its synced marker. Nothing in this module
 * creates a wallet on its own: a local wallet without a matching synced
 * marker is never opened. Sign-out only drops the session from memory —
 * the encrypted wallet stays for the next sign-in. */
const googleKeys = (sub: string) => {
  const h = Array.from(sha256(new TextEncoder().encode(sub)))
    .map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
  return {
    blob: `lsaix.wallet.google.${h}.blob.v2`,
    meta: `lsaix.wallet.google.${h}.meta.v2`,
    key: `lsaix.wallet.google.${h}.key.v2`,
    synced: `lsaix.wallet.google.${h}.synced.v1`,
    backups: `lsaix.wallet.google.${h}.backups.v1`,
    backup: (address: string) => `lsaix.wallet.google.${h}.backup.${address.toLowerCase()}.v1`,
  };
};
export interface ProvisionedWallet {
  meta: WalletMeta; account: LocalAccount; secret: string; created: boolean;
}
export async function readGoogleWallet(sub: string): Promise<ProvisionedWallet | null> {
  if (!sub) throw new Error('GOOGLE_NO_SUB');
  const keys = googleKeys(sub);
  const [blobRaw, metaRaw, keyRaw] = await Promise.all([
    SecureStore.getItemAsync(keys.blob),
    SecureStore.getItemAsync(keys.meta),
    SecureStore.getItemAsync(keys.key),
  ]);
  if (!blobRaw && !metaRaw && !keyRaw) return null;
  // A partial/corrupt local wallet must surface as an error, never be
  // silently treated as "no wallet" and overwritten with a new address.
  if (!blobRaw || !metaRaw || !keyRaw) throw new Error('INVALID_BLOB');
  const meta = JSON.parse(metaRaw) as WalletMeta;
  const { kind, secret } = parseSecretPayload(
    decryptWithRawKey(JSON.parse(blobRaw) as RawKeyBlob, b64ToBytes(keyRaw)));
  const account = accountFromSecret(kind, secret);
  if (!isAddress(meta.address) || meta.kind !== kind
    || account.address.toLowerCase() !== meta.address.toLowerCase()) {
    throw new Error('INVALID_BLOB');
  }
  return { meta, account, secret, created: false };
}

/* ---- Synced marker + divergent-wallet preservation ----
 * The marker is written ONLY after the Drive vault sync confirms this
 * exact address is the account's canonical wallet (see
 * auth/walletVault.ts). A restored session may open the local wallet
 * only when the marker matches it; an unmarked local wallet is never
 * opened on its own, so a Drive failure can no longer fork the account
 * into a second address. The marker holds no secret. */
export interface SyncedMarker { address: string; syncedAt: number; }
export async function readSyncedMarker(sub: string): Promise<SyncedMarker | null> {
  try {
    const raw = await SecureStore.getItemAsync(googleKeys(sub).synced);
    if (!raw) return null;
    const m = JSON.parse(raw) as SyncedMarker;
    return isAddress(m.address) && Number.isFinite(m.syncedAt) ? m : null;
  } catch { return null; }
}
export async function markGoogleWalletSynced(sub: string, address: string): Promise<void> {
  await setSecure(googleKeys(sub).synced, JSON.stringify({ address, syncedAt: Date.now() }));
}

/** Preserve a divergent local wallet before the canonical vault wallet
 *  replaces it, encrypted under a fresh random device key in
 *  SecureStore. Never overwrites an earlier preserved wallet. */
async function preserveGoogleWalletBackup(
  sub: string, existing: ProvisionedWallet,
): Promise<void> {
  const keys = googleKeys(sub);
  const address = existing.account.address.toLowerCase();
  if (await SecureStore.getItemAsync(keys.backup(address))) return;
  const deviceKey = await getRandomBytesAsync(32);
  const blob = await encryptWithRawKey(
    JSON.stringify({ kind: existing.meta.kind, secret: existing.secret }), deviceKey);
  await setSecure(keys.backup(address), JSON.stringify({
    key: bytesToB64(deviceKey), blob, meta: existing.meta,
  }));
  let index: string[] = [];
  try {
    const raw = await SecureStore.getItemAsync(keys.backups);
    const parsed = raw ? JSON.parse(raw) as unknown : [];
    if (Array.isArray(parsed)) index = parsed.filter((a): a is string => isAddress(a as string));
  } catch { index = []; }
  if (!index.includes(address)) {
    await setSecure(keys.backups, JSON.stringify([...index, address]));
  }
}

/** Store a secret (e.g. adopted from the unified Drive vault) as this
 *  account's local wallet, replacing any divergent local-only wallet. */
export async function saveGoogleWalletSecret(
  sub: string, kind: SecretKind, secret: string,
  opts?: { synced?: boolean; createdAt?: number },
): Promise<ProvisionedWallet> {
  if (!sub) throw new Error('GOOGLE_NO_SUB');
  const keys = googleKeys(sub);
  const account = accountFromSecret(kind, secret);
  // Preserve a divergent existing wallet instead of destroying it when
  // the canonical vault wallet replaces it. An unreadable existing
  // wallet cannot be preserved; the vault sync has already confirmed
  // the canonical secret in Drive before calling this.
  const existing = await readGoogleWallet(sub).catch(() => null);
  if (existing
    && existing.account.address.toLowerCase() !== account.address.toLowerCase()) {
    await preserveGoogleWalletBackup(sub, existing);
  }
  const deviceKey = await getRandomBytesAsync(32);
  const blob = await encryptWithRawKey(JSON.stringify({ kind, secret }), deviceKey);
  const meta: WalletMeta = {
    address: account.address, kind,
    createdAt: opts?.createdAt && Number.isFinite(opts.createdAt) ? opts.createdAt : Date.now(),
  };
  await setSecure(keys.key, bytesToB64(deviceKey));
  await setSecure(keys.blob, JSON.stringify(blob));
  await setSecure(keys.meta, JSON.stringify(meta));
  // The marker may only claim sync for the wallet just confirmed by
  // Drive; saving anything else clears a stale marker for another
  // address so a restored session cannot open it unsynced.
  if (opts?.synced) await markGoogleWalletSynced(sub, account.address);
  else {
    const marker = await readSyncedMarker(sub);
    if (marker && marker.address.toLowerCase() !== account.address.toLowerCase()) {
      await SecureStore.deleteItemAsync(keys.synced);
    }
  }
  return { meta, account, secret, created: false };
}

export async function deleteGoogleWallet(sub: string): Promise<void> {
  const keys = googleKeys(sub);
  let index: string[] = [];
  try {
    const raw = await SecureStore.getItemAsync(keys.backups);
    const parsed = raw ? JSON.parse(raw) as unknown : [];
    if (Array.isArray(parsed)) index = parsed.filter((a): a is string => isAddress(a as string));
  } catch { index = []; }
  for (const address of index) await SecureStore.deleteItemAsync(keys.backup(address));
  await SecureStore.deleteItemAsync(keys.backups);
  await SecureStore.deleteItemAsync(keys.synced);
  await SecureStore.deleteItemAsync(keys.blob);
  await SecureStore.deleteItemAsync(keys.meta);
  await SecureStore.deleteItemAsync(keys.key);
}
