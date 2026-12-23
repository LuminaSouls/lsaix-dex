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
import { generatePrivateKey, privateKeyToAccount, type PrivateKeyAccount } from 'viem/accounts';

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

export async function createAutoWallet(sub: string): Promise<AutoWallet> {
  const pk = generatePrivateKey();
  const account = privateKeyToAccount(pk);
  await saveAutoWalletPk(sub, pk);
  return { account, privateKey: pk };
}

/** Open (or create) the automatic wallet bound to a Google account. */
export async function openAutoWallet(sub: string): Promise<PrivateKeyAccount> {
  const existing = await readAutoWallet(sub);
  if (existing) return existing.account;
  return (await createAutoWallet(sub)).account;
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
