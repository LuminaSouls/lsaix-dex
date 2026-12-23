/**
 * Automatic Google wallet for the web app (no Connect Wallet anywhere).
 * On Google sign-in a wallet is created/opened automatically for that
 * Google account (`sub`) and signs Sepolia transactions in-app.
 *
 * Storage: the private key is AES-256-GCM encrypted with a
 * NON-EXTRACTABLE WebCrypto key kept in IndexedDB; only ciphertext sits
 * in localStorage. Honest limits: this is a testnet wallet — any XSS on
 * the page could still ask the key to sign while the page is open, and
 * clearing site data loses the wallet. It must never hold mainnet funds;
 * mainnet trading stays hard-locked in the app and contracts.
 */
import { privateKeyToAccount, type PrivateKeyAccount } from 'viem/accounts';

const DB_NAME = 'lsaix-autowallet';
const STORE = 'keys';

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
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  await idbPut('device-key', key);
  return key;
}
const b64 = (buf: ArrayBuffer | Uint8Array): string =>
  btoa(String.fromCharCode(...new Uint8Array(buf as ArrayBuffer)));
const unb64 = (s: string): Uint8Array =>
  Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

const storageKey = (sub: string) => `lsaix.autowallet.${sub}`;

export interface AutoWallet { account: PrivateKeyAccount; privateKey: string; }

/** Read this browser's stored wallet for the account, or null. */
export async function readAutoWallet(sub: string): Promise<AutoWallet | null> {
  const raw = localStorage.getItem(storageKey(sub));
  if (!raw) return null;
  const key = await deviceKey();
  const { iv, ct } = JSON.parse(raw) as { iv: string; ct: string };
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: unb64(iv) as BufferSource }, key, unb64(ct) as BufferSource);
  const pk = new TextDecoder().decode(plain) as `0x${string}`;
  return { account: privateKeyToAccount(pk), privateKey: pk };
}

/** Store an account (e.g. adopted from the unified Drive vault) locally. */
export async function saveAutoWalletPk(sub: string, pk: string): Promise<void> {
  if (!/^0x[0-9a-fA-F]{64}$/.test(pk)) throw new Error('NO_WALLET');
  const key = await deviceKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource }, key, new TextEncoder().encode(pk));
  localStorage.setItem(storageKey(sub), JSON.stringify({ iv: b64(iv), ct: b64(ct) }));
}

/* ---- Synced marker + divergent-wallet preservation ----
 * The marker is written ONLY after the Drive vault sync confirms this
 * exact address is the account's canonical wallet (see walletVault.ts).
 * A restored session may open the local wallet only when the marker
 * matches it; an unmarked local wallet is never opened on its own, so a
 * Drive failure can no longer fork the account into a second address.
 * The marker holds no secret (address + time only). */
const syncedKey = (sub: string) => `lsaix.autowallet.${sub}.synced.v1`;
export interface SyncedMarker { address: string; syncedAt: number; }
export function readSyncedMarker(sub: string): SyncedMarker | null {
  try {
    const raw = localStorage.getItem(syncedKey(sub));
    if (!raw) return null;
    const m = JSON.parse(raw) as SyncedMarker;
    return /^0x[0-9a-fA-F]{40}$/.test(m.address ?? '') && Number.isFinite(m.syncedAt) ? m : null;
  } catch { return null; }
}
export function markAutoWalletSynced(sub: string, address: string): void {
  localStorage.setItem(syncedKey(sub), JSON.stringify({ address, syncedAt: Date.now() }));
}

/** Preserve a divergent local wallet before the canonical vault wallet
 *  replaces it, encrypted under the same non-extractable device key.
 *  Never overwrites an earlier preserved wallet for the same address. */
export async function preserveAutoWalletBackup(sub: string, wallet: AutoWallet): Promise<void> {
  const key = `lsaix.autowallet.${sub}.backup.${wallet.account.address.toLowerCase()}`;
  if (localStorage.getItem(key)) return;
  const device = await deviceKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource }, device, new TextEncoder().encode(wallet.privateKey));
  localStorage.setItem(key, JSON.stringify({ iv: b64(iv), ct: b64(ct) }));
}

/**
 * Export the private key for the signed-in Google account's wallet.
 * Decrypted in memory only, on explicit user request from Settings
 * (behind a warning + typed confirmation). The plaintext is never
 * stored, logged, or transmitted — see docs/SECURITY-AUDIT.md.
 */
export async function exportAutoWalletPrivateKey(sub: string): Promise<string> {
  const raw = localStorage.getItem(storageKey(sub));
  if (!raw) throw new Error('NO_WALLET');
  const key = await deviceKey();
  const { iv, ct } = JSON.parse(raw) as { iv: string; ct: string };
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: unb64(iv) as BufferSource }, key, unb64(ct) as BufferSource);
  return new TextDecoder().decode(plain);
}
