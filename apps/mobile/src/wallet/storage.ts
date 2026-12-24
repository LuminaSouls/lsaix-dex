import * as SecureStore from 'expo-secure-store';
import { generateMnemonic, mnemonicToAccount, privateKeyToAccount, english } from 'viem/accounts';
import { isAddress, type Address, type Hex, type LocalAccount } from 'viem';
import { sha256 } from '@noble/hashes/sha256';
import { encryptSecret, decryptSecret, encryptWithRawKey, decryptWithRawKey, bytesToB64, b64ToBytes, type EncryptedBlob, type RawKeyBlob } from './crypto';
import { getRandomBytesAsync } from 'expo-crypto';
import { backupPasswordUploadError } from './passwordText';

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
    // Explicit standard Ethereum derivation path: the same phrase always
    // restores the same address (m/44'/60'/0'/0/0), on any device.
    return mnemonicToAccount(phrase, { path: "m/44'/60'/0'/0/0" });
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


/* ---------------- Primary local wallet (no Google sign-in) ----------------
 * The wallet is created/restored from its recovery phrase (or private
 * key) on this device and stored encrypted in SecureStore: AES-256-GCM
 * under a random 32-byte device key, both entries this-device-only and
 * requiring an unlocked device. Opening the app reopens this saved
 * wallet. Google is never a login; Drive backup is optional and
 * separately encrypted with a user-chosen backup password. */
const LOCAL_KEYS = {
  blob: 'lsaix.wallet.local.blob.v2',
  meta: 'lsaix.wallet.local.meta.v2',
  key: 'lsaix.wallet.local.key.v2',
  backups: 'lsaix.wallet.local.backups.v1',
  backup: (address: string) => `lsaix.wallet.local.backup.${address.toLowerCase()}.v1`,
};
export interface WalletRecord {
  meta: WalletMeta; account: LocalAccount; secret: string; created: boolean;
}
/** @deprecated alias kept for older imports. */
export type ProvisionedWallet = WalletRecord;

async function readRawKeyWallet(
  blobKey: string, metaKey: string, keyKey: string,
): Promise<WalletRecord | null> {
  const [blobRaw, metaRaw, keyRaw] = await Promise.all([
    SecureStore.getItemAsync(blobKey),
    SecureStore.getItemAsync(metaKey),
    SecureStore.getItemAsync(keyKey),
  ]);
  if (!blobRaw && !metaRaw && !keyRaw) return null;
  // A partial/corrupt wallet must surface as an error, never be silently
  // treated as "no wallet" and overwritten with a new address.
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

export const readLocalWallet = (): Promise<WalletRecord | null> =>
  readRawKeyWallet(LOCAL_KEYS.blob, LOCAL_KEYS.meta, LOCAL_KEYS.key);

export async function loadLocalMeta(): Promise<WalletMeta | null> {
  try {
    const raw = await SecureStore.getItemAsync(LOCAL_KEYS.meta);
    if (!raw) return null;
    const m = JSON.parse(raw) as WalletMeta;
    if (!isAddress(m.address) || (m.kind !== 'mnemonic' && m.kind !== 'privateKey')) return null;
    return m;
  } catch { return null; }
}

/** Preserve a divergent wallet before another replaces it, encrypted
 *  under a fresh random device key. Never overwrites an earlier copy. */
async function preserveLocalBackup(existing: WalletRecord): Promise<void> {
  const address = existing.account.address.toLowerCase();
  if (await SecureStore.getItemAsync(LOCAL_KEYS.backup(address))) return;
  const deviceKey = await getRandomBytesAsync(32);
  const blob = await encryptWithRawKey(
    JSON.stringify({ kind: existing.meta.kind, secret: existing.secret }), deviceKey);
  await setSecure(LOCAL_KEYS.backup(address), JSON.stringify({
    key: bytesToB64(deviceKey), blob, meta: existing.meta,
  }));
  let index: string[] = [];
  try {
    const raw = await SecureStore.getItemAsync(LOCAL_KEYS.backups);
    const parsed = raw ? JSON.parse(raw) as unknown : [];
    if (Array.isArray(parsed)) index = parsed.filter((a): a is string => isAddress(a as string));
  } catch { index = []; }
  if (!index.includes(address)) {
    await setSecure(LOCAL_KEYS.backups, JSON.stringify([...index, address]));
  }
}

/** Save a created/restored secret as THE local wallet and return it open.
 *  A different existing wallet is preserved encrypted first, never
 *  silently destroyed. Invalid phrases/keys throw before anything is
 *  written (accountFromSecret validates the BIP39 checksum). */
export async function saveLocalWalletSecret(
  kind: SecretKind, secret: string, opts?: { createdAt?: number },
): Promise<WalletRecord> {
  const account = accountFromSecret(kind, secret);
  const normalized = kind === 'mnemonic'
    ? secret.trim().toLowerCase().replace(/\s+/g, ' ')
    : secret.trim();
  const existing = await readLocalWallet().catch(() => null);
  if (existing
    && existing.account.address.toLowerCase() !== account.address.toLowerCase()) {
    await preserveLocalBackup(existing);
  }
  const deviceKey = await getRandomBytesAsync(32);
  const blob = await encryptWithRawKey(
    JSON.stringify({ kind, secret: normalized }), deviceKey);
  const meta: WalletMeta = {
    address: account.address, kind,
    createdAt: opts?.createdAt && Number.isFinite(opts.createdAt) ? opts.createdAt : Date.now(),
  };
  await setSecure(LOCAL_KEYS.key, bytesToB64(deviceKey));
  await setSecure(LOCAL_KEYS.blob, JSON.stringify(blob));
  await setSecure(LOCAL_KEYS.meta, JSON.stringify(meta));
  // This wallet is the active one now: drop any preserved copy of the
  // same address so the wallet list never shows it twice.
  await removePreservedBackup(account.address).catch(() => undefined);
  return { meta, account, secret: normalized, created: !existing };
}


/* ---------------- Multiple separate wallets ----------------
 * The active wallet lives in the LOCAL_KEYS slot; every other saved
 * wallet is kept as its own encrypted preserved copy (per address,
 * own random device key). Adding/restoring a wallet never destroys
 * the previous one — it moves to the preserved list — and switching
 * swaps the two slots. Each wallet keeps its own password verifier,
 * profile, activity and UID (all keyed by address elsewhere). */
async function readBackupIndex(): Promise<string[]> {
  try {
    const raw = await SecureStore.getItemAsync(LOCAL_KEYS.backups);
    const parsed = raw ? JSON.parse(raw) as unknown : [];
    return Array.isArray(parsed)
      ? parsed.filter((a): a is string => isAddress(a as string)) : [];
  } catch { return []; }
}
async function removePreservedBackup(address: string): Promise<void> {
  const lower = address.toLowerCase();
  await SecureStore.deleteItemAsync(LOCAL_KEYS.backup(lower));
  const index = (await readBackupIndex()).filter((a) => a.toLowerCase() !== lower);
  if (index.length) await setSecure(LOCAL_KEYS.backups, JSON.stringify(index));
  else await SecureStore.deleteItemAsync(LOCAL_KEYS.backups);
}
async function readPreservedWallet(address: string): Promise<WalletRecord | null> {
  const raw = await SecureStore.getItemAsync(LOCAL_KEYS.backup(address.toLowerCase()));
  if (!raw) return null;
  const rec = JSON.parse(raw) as { key: string; blob: RawKeyBlob; meta: WalletMeta };
  const { kind, secret } = parseSecretPayload(
    decryptWithRawKey(rec.blob, b64ToBytes(rec.key)));
  const account = accountFromSecret(kind, secret);
  if (!isAddress(rec.meta?.address) || rec.meta.kind !== kind
    || account.address.toLowerCase() !== rec.meta.address.toLowerCase()
    || account.address.toLowerCase() !== address.toLowerCase()) {
    throw new Error('INVALID_BLOB');
  }
  return { meta: rec.meta, account, secret, created: false };
}

/** Every saved wallet on this device: active first, then the others. */
export async function listLocalWallets(): Promise<WalletMeta[]> {
  const out: WalletMeta[] = [];
  const seen = new Set<string>();
  const active = await loadLocalMeta();
  if (active) { out.push(active); seen.add(active.address.toLowerCase()); }
  for (const address of await readBackupIndex()) {
    if (seen.has(address.toLowerCase())) continue;
    try {
      const raw = await SecureStore.getItemAsync(LOCAL_KEYS.backup(address.toLowerCase()));
      if (!raw) continue;
      const meta = (JSON.parse(raw) as { meta: WalletMeta }).meta;
      if (isAddress(meta?.address)
        && (meta.kind === 'mnemonic' || meta.kind === 'privateKey')
        && meta.address.toLowerCase() === address.toLowerCase()) {
        out.push(meta); seen.add(address.toLowerCase());
      }
    } catch { /* skip unreadable entry; never invent a wallet */ }
  }
  return out;
}

/** Open a saved wallet by address, making it the active one. The
 *  previously active wallet is preserved encrypted, fully separate. */
export async function switchLocalWallet(address: string): Promise<WalletRecord> {
  if (!isAddress(address)) throw new Error('NO_WALLET');
  const active = await readLocalWallet().catch(() => null);
  if (active && active.account.address.toLowerCase() === address.toLowerCase()) {
    return active;
  }
  const target = await readPreservedWallet(address);
  if (!target) throw new Error('NO_WALLET');
  // saveLocalWalletSecret preserves the current active wallet first,
  // then removes the target's preserved copy (it is active now).
  return saveLocalWalletSecret(target.meta.kind, target.secret, {
    createdAt: target.meta.createdAt,
  });
}

/** Delete ONE saved wallet from this device. Deleting the active
 *  wallet promotes the next saved wallet (returned open); deleting
 *  any other wallet leaves the active one untouched. Returns the
 *  newly active wallet, or null when none remain. */
export async function deleteOneLocalWallet(
  address: string,
): Promise<WalletRecord | null> {
  if (!isAddress(address)) return readLocalWallet().catch(() => null);
  const activeMeta = await loadLocalMeta();
  if (!activeMeta || activeMeta.address.toLowerCase() !== address.toLowerCase()) {
    await removePreservedBackup(address);
    return readLocalWallet().catch(() => null);
  }
  await SecureStore.deleteItemAsync(LOCAL_KEYS.blob);
  await SecureStore.deleteItemAsync(LOCAL_KEYS.meta);
  await SecureStore.deleteItemAsync(LOCAL_KEYS.key);
  const next = (await readBackupIndex())[0];
  if (!next) return null;
  const promoted = await readPreservedWallet(next).catch(() => null);
  if (!promoted) return null;
  return saveLocalWalletSecret(promoted.meta.kind, promoted.secret, {
    createdAt: promoted.meta.createdAt,
  });
}

export async function deleteLocalWallet(): Promise<void> {
  let index: string[] = [];
  try {
    const raw = await SecureStore.getItemAsync(LOCAL_KEYS.backups);
    const parsed = raw ? JSON.parse(raw) as unknown : [];
    if (Array.isArray(parsed)) index = parsed.filter((a): a is string => isAddress(a as string));
  } catch { index = []; }
  for (const address of index) await SecureStore.deleteItemAsync(LOCAL_KEYS.backup(address));
  await SecureStore.deleteItemAsync(LOCAL_KEYS.backups);
  await SecureStore.deleteItemAsync(LOCAL_KEYS.blob);
  await SecureStore.deleteItemAsync(LOCAL_KEYS.meta);
  await SecureStore.deleteItemAsync(LOCAL_KEYS.key);
}

/* ---- Optional encrypted backup payload (Drive / export) ----
 * Encrypted ON-DEVICE with a user-chosen backup password (PBKDF2 +
 * AES-256-GCM). Only ciphertext + public meta leave the device; a wrong
 * password cannot restore. The plaintext meta address is verified
 * against the decrypted secret before anything is saved. */
export async function exportPasswordBackup(
  kind: SecretKind, secret: string, password: string,
): Promise<string> {
  // Setting a backup password at upload: English letters/digits only.
  // An Arabic-script password is refused here (not silently normalized)
  // so the user retypes it in English and can enter the exact same
  // bytes on web and mobile at restore time.
  const uploadError = backupPasswordUploadError(password ?? '');
  if (uploadError) throw new Error(uploadError);
  const account = accountFromSecret(kind, secret);
  const createdAt = Date.now();
  // One canonical envelope shared with the web app. Both the top-level
  // address/createdAt (web) and meta block (mobile) are written, and
  // the encrypted payload carries the address too, so either client
  // can restore a backup uploaded by the other.
  const blob = await encryptSecret(
    JSON.stringify({ kind, secret, address: account.address, createdAt }), password);
  const meta: WalletMeta = { address: account.address, kind, createdAt };
  return JSON.stringify(
    {
      app: 'luminasouls-dex', type: 'encrypted-wallet-backup', version: 2,
      address: account.address, createdAt, meta, blob,
    },
    null, 2);
}
type DecryptedBackup = { kind: SecretKind; secret: string; account: LocalAccount };

/** Public envelope address of a backup copy, or null when unreadable. */
export function backupEnvelopeAddress(json: string): string | null {
  try {
    const parsed = JSON.parse(json) as { meta?: { address?: string }; address?: string };
    const address = parsed.meta?.address ?? parsed.address ?? '';
    return isAddress(address) ? address : null;
  } catch { return null; }
}

function decryptPasswordBackupOnce(json: string, password: string): DecryptedBackup {
  if (typeof json !== 'string' || json.length > 16_384) throw new Error('INVALID_BACKUP');
  let parsed: {
    app?: string; type?: string; version?: number;
    blob: EncryptedBlob; meta?: WalletMeta; address?: string;
  };
  try { parsed = JSON.parse(json) as typeof parsed; }
  catch { throw new Error('INVALID_BACKUP'); }
  // Accept both historical envelopes: mobile wrote meta.address, web
  // wrote a top-level address. New uploads write both (see above).
  const expectedAddress = parsed.meta?.address ?? parsed.address;
  if ((parsed.app !== undefined && parsed.app !== 'luminasouls-dex')
    || (parsed.type !== undefined && parsed.type !== 'encrypted-wallet-backup')
    || (parsed.version !== undefined && parsed.version !== 2)
    || !parsed.blob || !expectedAddress || !isAddress(expectedAddress)) {
    throw new Error('INVALID_BACKUP');
  }
  const plain = JSON.parse(decryptSecret(parsed.blob, password)) as {
    kind: SecretKind; secret: string; address?: string;
  };
  const { kind, secret } = parseSecretPayload(JSON.stringify(plain));
  const account = accountFromSecret(kind, secret);
  if (account.address.toLowerCase() !== expectedAddress.toLowerCase()
    || (plain.address !== undefined
      && account.address.toLowerCase() !== String(plain.address).toLowerCase())) {
    throw new Error('INVALID_BACKUP');
  }
  return { kind, secret, account };
}

export async function decryptPasswordBackup(
  json: string, password: string,
): Promise<DecryptedBackup> {
  return decryptAnyPasswordBackup([json], password);
}

/** Try EVERY Drive copy of the found wallet, newest first.
 *  Drive can hold several copies for one wallet (the old mobile file
 *  name, the web file name, duplicates from re-uploads), each possibly
 *  encrypted with a different backup password. Trying only the newest
 *  copy told the user his correct English password was wrong when it
 *  opened another copy of the same wallet. Copies of a DIFFERENT
 *  wallet are never tried, so restore cannot silently open another
 *  address than the one shown. Throttling counts one failure total,
 *  not one per copy. */
export async function decryptAnyPasswordBackup(
  jsons: string[], password: string,
): Promise<DecryptedBackup> {
  const candidates = jsons.filter((j) => typeof j === 'string' && j.length <= 16_384);
  if (!candidates.length) throw new Error('INVALID_BACKUP');
  await assertNotLocked(BACKUP_ATTEMPTS_KEY);
  const expectedAddress = candidates
    .map(backupEnvelopeAddress).find((a) => a !== null) ?? null;
  const sameWallet = expectedAddress
    ? candidates.filter((j) => {
      const a = backupEnvelopeAddress(j);
      return a !== null && a.toLowerCase() === expectedAddress.toLowerCase();
    })
    : candidates;
  let lastError: unknown = null;
  for (const json of sameWallet) {
    try {
      const restored = decryptPasswordBackupOnce(json, password);
      await recordSuccess(BACKUP_ATTEMPTS_KEY);
      return restored;
    } catch (e) { lastError = e; }
  }
  if (lastError instanceof Error
    && ['INVALID_BLOB', 'UNSUPPORTED_BLOB', 'INVALID_BACKUP'].includes(lastError.message)
    && sameWallet.length === 1) {
    throw lastError;
  }
  return recordFailure(BACKUP_ATTEMPTS_KEY, false);
}

/* ---------------- Legacy Google-provisioned wallet (migration only) ----------------
 * Older builds signed in with Google and stored the wallet keyed by the
 * Google `sub`. That login is REMOVED. These readers exist only so an
 * already-stored, previously Drive-synced wallet can be migrated once
 * into the primary local wallet above (same address, no Google auth),
 * and so explicit wallet deletion can also remove the legacy copy. */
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

/* ---- Legacy synced marker (migration gate) ----
 * Older builds wrote this marker only after Drive confirmed the exact
 * address as canonical. Migration requires a matching marker so a
 * divergent unsynced legacy wallet is never adopted by mistake. */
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

/** Preserve a divergent legacy wallet, encrypted under a fresh random
 *  device key in SecureStore. Never overwrites an earlier copy. */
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

/** One-time migration: if a legacy Google-keyed wallet exists AND its
 *  synced marker matches it (it was the confirmed canonical wallet),
 *  copy it into the primary local wallet. No Google authentication is
 *  involved — this only reads what is already encrypted on the device.
 *  Returns null when there is nothing safe to migrate. */
export async function migrateLegacyGoogleWallet(
  sub: string,
): Promise<WalletRecord | null> {
  if (!sub) return null;
  const [legacy, marker] = await Promise.all([
    readGoogleWallet(sub).catch(() => null),
    readSyncedMarker(sub),
  ]);
  if (!legacy || !marker
    || marker.address.toLowerCase() !== legacy.account.address.toLowerCase()) {
    return null;
  }
  return saveLocalWalletSecret(legacy.meta.kind, legacy.secret, {
    createdAt: legacy.meta.createdAt,
  });
}
