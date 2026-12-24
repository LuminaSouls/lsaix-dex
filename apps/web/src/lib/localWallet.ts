/**
 * Local self-custody wallet for the web app (Robinhood Chain testnet only).
 *
 * No account sign-in of any kind: the user either creates a new wallet
 * (12-word BIP39 recovery phrase, shown once with a save confirmation
 * and a 3-word order check) or recovers an existing one with its
 * recovery phrase or private key. The same phrase always derives the
 * same address as the mobile app: viem `mnemonicToAccount` with its
 * default derivation path m/44'/60'/0'/0/0 and the English BIP39
 * wordlist (mobile: generateMnemonic(english, 128) + mnemonicToAccount).
 *
 * Storage: the secret (phrase or private key) is AES-256-GCM encrypted
 * with a NON-EXTRACTABLE WebCrypto key kept in IndexedDB; only
 * ciphertext (+ the public address/kind) sits in localStorage. Opening
 * the site re-opens the saved wallet automatically. Honest limits:
 * this is a testnet wallet — any XSS on the page could still ask the
 * key to sign while the page is open, and clearing site data removes
 * the local copy (the recovery phrase is the backup). It must never
 * hold mainnet funds; mainnet trading stays hard-locked in the app.
 */
import { sha256, type Address } from 'viem';
import {
  english, generateMnemonic, mnemonicToAccount, privateKeyToAccount,
  type PrivateKeyAccount,
} from 'viem/accounts';

export type SecretKind = 'mnemonic' | 'privateKey';
export interface WalletSecret { kind: SecretKind; secret: string; }
export interface SavedWalletMeta { address: Address; kind: SecretKind; createdAt: number; }

/** Derivation path used for every recovery phrase (viem default, same
 *  as the mobile app). Exported so UI/tests can state it exactly. */
export const DERIVATION_PATH = "m/44'/60'/0'/0/0";

export const normalizePhrase = (phrase: string): string =>
  phrase.trim().toLowerCase().replace(/\s+/g, ' ');

/** New 12-word recovery phrase (128-bit entropy, English BIP39 list) —
 *  identical generation to the mobile app. */
export const generatePhrase = (): string => generateMnemonic(english, 128);

/**
 * BIP39 checksum validation, identical to the mobile app. viem's
 * mnemonicToAccount silently derives a (different, empty) wallet from
 * a typo'd phrase, so the checksum is verified before any imported or
 * recovered phrase is accepted — a wrong phrase is rejected, never
 * opened as a different wallet.
 */
export function isValidMnemonic(phrase: string): boolean {
  const words = normalizePhrase(phrase).split(' ').filter(Boolean);
  if (![12, 15, 18, 21, 24].includes(words.length)) return false;
  const idx = words.map((w) => (english as readonly string[]).indexOf(w));
  if (idx.some((i) => i < 0)) return false;
  const bits = idx.map((i) => i.toString(2).padStart(11, '0')).join('');
  const entropyBits = (bits.length / 33) * 32;
  const entropy = new Uint8Array(entropyBits / 8);
  for (let i = 0; i < entropy.length; i++) {
    entropy[i] = parseInt(bits.slice(i * 8, i * 8 + 8), 2);
  }
  const hashBits = sha256(entropy).slice(2).split('')
    .map((c) => parseInt(c, 16).toString(2).padStart(4, '0')).join('');
  return bits.slice(entropyBits) === hashBits.slice(0, bits.length - entropyBits);
}

export const normalizePrivateKey = (key: string): string => {
  const k = key.trim();
  return k.startsWith('0x') || k.startsWith('0X') ? `0x${k.slice(2)}` : `0x${k}`;
};
export const isValidPrivateKey = (key: string): boolean => {
  const pk = normalizePrivateKey(key);
  return /^0x[0-9a-fA-F]{64}$/.test(pk) && !/^0x0{64}$/.test(pk);
};

/** Account for a secret. Throws INVALID_MNEMONIC / INVALID_KEY on a
 *  wrong phrase/key — callers must surface that, never fall back. */
export function accountFromSecret(kind: SecretKind, secret: string): PrivateKeyAccount {
  if (kind === 'mnemonic') {
    const phrase = normalizePhrase(secret);
    if (!isValidMnemonic(phrase)) throw new Error('INVALID_MNEMONIC');
    // viem default derivation path m/44'/60'/0'/0/0 (same as mobile);
    // converted to a private-key account for signing, same address.
    return privateKeyToAccount(
      privateKeyFromSecret('mnemonic', phrase) as `0x${string}`);
  }
  if (!isValidPrivateKey(secret)) throw new Error('INVALID_KEY');
  return privateKeyToAccount(normalizePrivateKey(secret) as `0x${string}`);
}

/** Private key (hex) of a secret's account — for export/backup only. */
export function privateKeyFromSecret(kind: SecretKind, secret: string): string {
  if (kind === 'privateKey') {
    if (!isValidPrivateKey(secret)) throw new Error('INVALID_KEY');
    return normalizePrivateKey(secret);
  }
  const phrase = normalizePhrase(secret);
  if (!isValidMnemonic(phrase)) throw new Error('INVALID_MNEMONIC');
  const pk = mnemonicToAccount(phrase).getHdKey().privateKey;
  if (!pk) throw new Error('INVALID_MNEMONIC');
  return `0x${Array.from(pk).map((b) => b.toString(16).padStart(2, '0')).join('')}`;
}

/* ---- 3-word order verification after creating a wallet ---- */
export interface PhraseCheck {
  /** 0-based positions in the phrase, in the order the user must tap. */
  positions: number[];
  /** Shuffled button labels: the 3 target words plus decoy words from
   *  the same phrase (unique texts), so order must actually be known. */
  options: string[];
}
const shuffled = <T,>(arr: T[], rand: () => number): T[] => {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j] as T, a[i] as T];
  }
  return a;
};
/** Pick 3 distinct random positions and build the shuffled buttons. */
export function makePhraseCheck(phrase: string, rand: () => number = Math.random): PhraseCheck {
  const words = normalizePhrase(phrase).split(' ');
  const positions = shuffled(words.map((_, i) => i), rand).slice(0, 3);
  const targets = positions.map((p) => words[p] as string);
  const decoys = shuffled(
    [...new Set(words.filter((w) => !targets.includes(w)))], rand).slice(0, 3);
  return { positions, options: shuffled([...targets, ...decoys], rand) };
}
/** True only when the tapped words are exactly the target words in the
 *  requested order. Anything else (wrong word, wrong order, partial)
 *  does not complete the check. */
export function checkPhraseSelection(
  phrase: string, check: PhraseCheck, selected: string[],
): boolean {
  const words = normalizePhrase(phrase).split(' ');
  return selected.length === check.positions.length
    && check.positions.every((p, i) => words[p] === selected[i]);
}

/* ---- Encrypted on-device storage (IndexedDB key + localStorage ct) ---- */
const DB_NAME = 'lsaix-autowallet'; // same DB/key as before: legacy
const STORE = 'keys';                // ciphertext stays decryptable.
const WALLET_KEY = 'lsaix.wallet.v2';
const META_KEY = 'lsaix.wallet.v2.meta';

function idb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => { req.result.createObjectStore(STORE); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function idbGet(key: string): Promise<CryptoKey | undefined> {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const req = db.transaction(STORE).objectStore(STORE).get(key);
    req.onsuccess = () => resolve(req.result as CryptoKey | undefined);
    req.onerror = () => reject(req.error);
  });
}
async function idbPut(key: string, value: CryptoKey): Promise<void> {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
async function deviceKey(): Promise<CryptoKey> {
  const existing = await idbGet('device-key');
  if (existing) return existing;
  const key = await crypto.subtle.generateKey(
    { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  await idbPut('device-key', key);
  return key;
}
const b64 = (buf: ArrayBuffer | Uint8Array): string =>
  btoa(String.fromCharCode(...new Uint8Array(buf as ArrayBuffer)));
const unb64 = (s: string): Uint8Array =>
  Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function encryptWithDeviceKey(plaintext: string): Promise<string> {
  const key = await deviceKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource }, key, new TextEncoder().encode(plaintext));
  return JSON.stringify({ iv: b64(iv), ct: b64(ct) });
}
async function decryptWithDeviceKey(raw: string): Promise<string> {
  const key = await deviceKey();
  const { iv, ct } = JSON.parse(raw) as { iv: string; ct: string };
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: unb64(iv) as BufferSource }, key, unb64(ct) as BufferSource);
  return new TextDecoder().decode(plain);
}

export function savedWalletMeta(): SavedWalletMeta | null {
  try {
    const raw = localStorage.getItem(META_KEY);
    if (!raw || !localStorage.getItem(WALLET_KEY)) return null;
    const m = JSON.parse(raw) as SavedWalletMeta;
    return /^0x[0-9a-fA-F]{40}$/.test(m.address ?? '')
      && (m.kind === 'mnemonic' || m.kind === 'privateKey')
      && Number.isFinite(m.createdAt) ? m : null;
  } catch { return null; }
}
export const hasSavedWallet = (): boolean => savedWalletMeta() !== null;

/** Validate + encrypt + store a wallet secret on this device. Returns
 *  the account. Overwrites any previously saved wallet (callers warn). */
export async function saveWalletSecret(
  kind: SecretKind, secret: string,
): Promise<PrivateKeyAccount> {
  const clean = kind === 'mnemonic' ? normalizePhrase(secret) : normalizePrivateKey(secret);
  const account = accountFromSecret(kind, clean); // throws on wrong secret
  const blob = await encryptWithDeviceKey(JSON.stringify({ kind, secret: clean }));
  localStorage.setItem(WALLET_KEY, blob);
  const meta: SavedWalletMeta = { address: account.address, kind, createdAt: Date.now() };
  localStorage.setItem(META_KEY, JSON.stringify(meta));
  return account;
}

/** Decrypt the saved secret (in memory only, on explicit need). */
export async function readSavedSecret(): Promise<WalletSecret | null> {
  const raw = localStorage.getItem(WALLET_KEY);
  if (!raw) return null;
  const parsed = JSON.parse(await decryptWithDeviceKey(raw)) as WalletSecret;
  if ((parsed.kind !== 'mnemonic' && parsed.kind !== 'privateKey')
    || typeof parsed.secret !== 'string' || parsed.secret.length > 512) {
    throw new Error('INVALID_LOCAL_WALLET');
  }
  return parsed;
}

/** Open the saved wallet, or null when none is saved. Throws when a
 *  saved wallet exists but cannot be decrypted/validated. */
export async function openSavedWallet(): Promise<PrivateKeyAccount | null> {
  const secret = await readSavedSecret();
  if (!secret) return null;
  const account = accountFromSecret(secret.kind, secret.secret);
  const meta = savedWalletMeta();
  if (meta && meta.address.toLowerCase() !== account.address.toLowerCase()) {
    throw new Error('INVALID_LOCAL_WALLET');
  }
  return account;
}

async function idbDelete(key: string): Promise<void> {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/** Delete the saved wallet from this device: ciphertext, meta, the
 *  wallet-password verifier, the IndexedDB device key that decrypts
 *  it, and any legacy Google-keyed copies / profile records. The
 *  Google Drive backup (if any) is NOT touched — it stays on Drive.
 *  Afterwards the recovery phrase/private key or that Drive backup
 *  is the only way back. Sign-out uses this: leaving the app leaves
 *  no wallet behind on the device. */
export function deleteSavedWallet(): void {
  try {
    localStorage.removeItem(WALLET_KEY);
    localStorage.removeItem(META_KEY);
    localStorage.removeItem('lsaix.walletLocked.v1');
    localStorage.removeItem('lsaix.googleProfile.v1');
    localStorage.removeItem('lsaix.googleLinks.v1');
    const doomed: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && (k.startsWith(PASSWORD_PREFIX) || k.startsWith('lsaix.autowallet.'))) {
        doomed.push(k);
      }
    }
    for (const k of doomed) localStorage.removeItem(k);
  } catch { /* ignore */ }
  // The device key is what makes the ciphertext readable; removing
  // the ciphertext above already orphans it, deleting it too leaves
  // nothing wallet-shaped on the device.
  void idbDelete('device-key').catch(() => undefined);
}

/* ---- Wallet password / PIN (set at creation, gates secret reveal) ----
 * The user MUST set a password or numeric PIN while creating a wallet
 * by recovery phrase. Only a PBKDF2-HMAC-SHA256 verifier (random salt,
 * 210k iterations) is stored, keyed by — and bound to — that wallet's
 * address, so each wallet has its own password and a verifier copied
 * to another address never verifies. Revealing the recovery phrase /
 * private key in Settings requires entering it. It is NOT the Drive
 * backup password (separate field) and cannot be reset by us; the
 * recovery phrase itself remains the way back. */
const PASSWORD_PREFIX = 'lsaix.walletPassword.v1.';
const passwordKey = (address: string): string =>
  PASSWORD_PREFIX + address.toLowerCase();
const PASSWORD_ITERATIONS = 210_000;
const WEAK_PINS = new Set(['123456', '654321', '111111', '000000', '123123',
  '112233', '121212', '123321', '666666', '777777', '888888', '999999',
  '1234567', '12345678', '87654321', '11111111', '00000000', '123456789',
  '987654321', 'password', 'password1', 'qwerty123']);
/** Password: 8+ chars. Numeric PIN: 6–12 digits, not weak/sequential. */
export function walletPasswordError(password: string): string | null {
  if (/^\d+$/.test(password)) {
    if (!/^\d{6,12}$/.test(password)) return 'WALLET_PASSWORD_TOO_SHORT';
    if (WEAK_PINS.has(password) || /^(\d)\1+$/.test(password)
      || '0123456789'.includes(password) || '9876543210'.includes(password)) {
      return 'WALLET_PASSWORD_TOO_WEAK';
    }
    return null;
  }
  if (password.length < 8) return 'WALLET_PASSWORD_TOO_SHORT';
  if (WEAK_PINS.has(password.toLowerCase())) return 'WALLET_PASSWORD_TOO_WEAK';
  return null;
}
async function passwordHash(
  password: string, address: string, salt: Uint8Array, iterations: number,
): Promise<Uint8Array> {
  const base = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(`${address.toLowerCase()}:${password}`),
    'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations },
    base, 256);
  return new Uint8Array(bits);
}
export async function setWalletPassword(
  address: string, password: string,
): Promise<void> {
  const err = walletPasswordError(password);
  if (err) throw new Error(err);
  if (!/^0x[0-9a-fA-F]{40}$/.test(address)) throw new Error('NO_WALLET');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await passwordHash(password, address, salt, PASSWORD_ITERATIONS);
  localStorage.setItem(passwordKey(address), JSON.stringify({
    v: 1, address: address.toLowerCase(), iterations: PASSWORD_ITERATIONS,
    salt: b64(salt), hash: b64(hash),
  }));
}
export function hasWalletPassword(address: string | null | undefined): boolean {
  if (!address) return false;
  try { return !!localStorage.getItem(passwordKey(address)); } catch { return false; }
}
/** True only for the exact password set for THIS wallet address. */
export async function verifyWalletPassword(
  address: string, password: string,
): Promise<boolean> {
  try {
    const raw = localStorage.getItem(passwordKey(address));
    if (!raw || !password) return false;
    const rec = JSON.parse(raw) as {
      v?: number; address?: string; iterations?: number; salt?: string; hash?: string;
    };
    if (rec.v !== 1 || rec.address !== address.toLowerCase()
      || !Number.isInteger(rec.iterations)
      || (rec.iterations as number) < 100_000
      || (rec.iterations as number) > 2_000_000 || !rec.salt || !rec.hash) return false;
    const hash = await passwordHash(
      password, address, unb64(rec.salt), rec.iterations as number);
    const expected = unb64(rec.hash);
    if (hash.length !== expected.length) return false;
    let diff = 0;
    for (let i = 0; i < hash.length; i++) diff |= (hash[i] as number) ^ (expected[i] as number);
    return diff === 0;
  } catch { return false; }
}

/**
 * One-time migration of the pre-existing on-device wallet (created by
 * the old sign-in flow) so removing that flow does not orphan the
 * user's address/assets. Only a wallet that a previous sync had marked
 * canonical for the last signed-in account is adopted; anything else is
 * left untouched and the user recovers with phrase/private key. The
 * old profile/link records are always purged — no account identity is
 * kept or used anymore.
 */
export async function migrateLegacyWallet(): Promise<PrivateKeyAccount | null> {
  try {
    if (hasSavedWallet()) return null;
    const profileRaw = localStorage.getItem('lsaix.googleProfile.v1');
    const sub = profileRaw
      ? (JSON.parse(profileRaw) as { sub?: string }).sub : undefined;
    let migrated: PrivateKeyAccount | null = null;
    if (sub) {
      const markerRaw = localStorage.getItem(`lsaix.autowallet.${sub}.synced.v1`);
      const marker = markerRaw
        ? JSON.parse(markerRaw) as { address?: string } : null;
      const legacyRaw = localStorage.getItem(`lsaix.autowallet.${sub}`);
      if (marker?.address && legacyRaw) {
        const pk = await decryptWithDeviceKey(legacyRaw);
        if (isValidPrivateKey(pk)) {
          const account = privateKeyToAccount(normalizePrivateKey(pk) as `0x${string}`);
          if (account.address.toLowerCase() === marker.address.toLowerCase()) {
            migrated = await saveWalletSecret('privateKey', pk);
            localStorage.removeItem(`lsaix.autowallet.${sub}`);
            localStorage.removeItem(`lsaix.autowallet.${sub}.synced.v1`);
          }
        }
      }
    }
    localStorage.removeItem('lsaix.googleProfile.v1');
    localStorage.removeItem('lsaix.googleLinks.v1');
    return migrated;
  } catch {
    return null; // migration must never block the create/recover screen
  }
}

/** Change the wallet password/PIN: the CURRENT one must verify for
 *  this exact address first, then the new one replaces its verifier.
 *  There is no reset: we store only a one-way verifier, never the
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
