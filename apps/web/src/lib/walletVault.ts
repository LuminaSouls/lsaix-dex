/**
 * Unified Google wallet vault (web + mobile share this exact format).
 *
 * Same Google account = same wallet on the website and in the app. The
 * canonical wallet secret lives in the account's Drive appDataFolder
 * (app-private, only reachable with that account's OAuth token), encrypted
 * AES-256-GCM under a PBKDF2 key derived from the account `sub`. Honest
 * limit: the `sub` is not a user secret, so the real gate is access to
 * the Google account itself — whoever controls the Google account controls
 * this testnet wallet. That is the requested sign-in model (Google only,
 * no PIN, seconds to enter); mainnet stays hard-locked and this wallet
 * must never hold mainnet funds. See docs/SECURITY-AUDIT.md.
 *
 * Unification rules (root fix for divergent addresses):
 * - Drive is the only source of truth. A local wallet is opened only
 *   after a sync confirms it is canonical, or from a restored session
 *   whose synced marker matches the local wallet. There is NO local
 *   fallback: a Drive failure throws a clear WALLET_SYNC_FAILED error
 *   and opens/creates nothing, so the account can never fork.
 * - Sync is single-flight per account (and serialized across tabs with
 *   Web Locks when available); concurrent sign-ins share one sync.
 * - Duplicate vault files (created by past races) are ALL listed,
 *   downloaded and validated; the canonical one is chosen by a
 *   deterministic rank (web origin first — the established precedence —
 *   then earliest createdAt, then address, then file id), never by
 *   whichever file Drive happens to return first. Divergent duplicates
 *   are then healed by rewriting every file with the canonical vault.
 * - A pre-sync (legacy) web wallet still wins over a mobile-origin
 *   vault, but only by uploading it and verifying Drive now holds it
 *   before it is opened; the divergent secret it replaces is preserved
 *   encrypted on-device, never silently destroyed.
 */
import {
  generatePrivateKey, privateKeyToAccount, mnemonicToAccount, type PrivateKeyAccount,
} from 'viem/accounts';
import {
  readAutoWallet, saveAutoWalletPk, readSyncedMarker, markAutoWalletSynced,
  preserveAutoWalletBackup, type AutoWallet,
} from './autowallet';

const FILE_NAME = 'lsaix-wallet-vault-v1.json';
const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const ITERATIONS = 210_000;
const MAX_VAULT_FILES = 20;
const SYNC_ATTEMPTS = 3;

export type VaultSecretKind = 'mnemonic' | 'privateKey';
export interface WalletVault {
  address: string; kind: VaultSecretKind; secret: string;
  origin: 'web' | 'mobile'; createdAt: number;
}
interface VaultFile { id: string; }
interface DownloadedVault extends WalletVault { fileId: string; }

export const WALLET_SYNC_FAILED = 'WALLET_SYNC_FAILED';
export const WALLET_SYNC_SIGNIN_REQUIRED = 'WALLET_SYNC_SIGNIN_REQUIRED';
const syncError = (cause: unknown): Error => {
  const code = cause instanceof Error ? cause.message : String(cause);
  return new Error(code.startsWith(WALLET_SYNC_FAILED) ? code : `${WALLET_SYNC_FAILED}:${code}`);
};

const vaultPassword = (sub: string) => `luminasouls-dex-wallet-vault-v1:${sub}`;
const b64 = (b: Uint8Array): string => btoa(String.fromCharCode(...b));
const unb64 = (s: string): Uint8Array => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const sameAddress = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

async function deriveKey(password: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export function accountFromVaultSecret(kind: VaultSecretKind, secret: string): PrivateKeyAccount {
  if (kind === 'privateKey') {
    const pk = (secret.startsWith('0x') ? secret : `0x${secret}`) as `0x${string}`;
    if (!/^0x[0-9a-fA-F]{64}$/.test(pk) || /^0x0{64}$/.test(pk)) throw new Error('INVALID_VAULT');
    return privateKeyToAccount(pk);
  }
  const pk = mnemonicToAccount(secret.trim().toLowerCase().replace(/\s+/g, ' ')).getHdKey().privateKey;
  if (!pk) throw new Error('INVALID_VAULT');
  return privateKeyToAccount(
    `0x${Array.from(pk).map((b) => b.toString(16).padStart(2, '0')).join('')}` as `0x${string}`);
}
const privateKeyOf = (vault: WalletVault): string => (vault.kind === 'privateKey'
  ? (vault.secret.startsWith('0x') ? vault.secret : `0x${vault.secret}`)
  : `0x${Array.from(mnemonicToAccount(vault.secret.trim().toLowerCase().replace(/\s+/g, ' ')).getHdKey().privateKey ?? [])
    .map((b) => b.toString(16).padStart(2, '0')).join('')}`);

async function encryptVault(sub: string, vault: WalletVault): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(vaultPassword(sub), salt, ITERATIONS);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce as BufferSource }, key,
    new TextEncoder().encode(JSON.stringify({ kind: vault.kind, secret: vault.secret })));
  return JSON.stringify({
    app: 'luminasouls-dex', type: 'wallet-vault', version: 1,
    address: vault.address, origin: vault.origin, createdAt: vault.createdAt,
    blob: { v: 1, kdf: 'pbkdf2-sha256', iterations: ITERATIONS, salt: b64(salt), nonce: b64(nonce), ciphertext: b64(new Uint8Array(ct)) },
  });
}

async function decryptVault(sub: string, json: string): Promise<WalletVault> {
  if (json.length > 16_384) throw new Error('INVALID_VAULT');
  const p = JSON.parse(json) as {
    app?: string; type?: string; version?: number; address?: string; origin?: string;
    createdAt?: number;
    blob?: { iterations: number; salt: string; nonce: string; ciphertext: string };
  };
  // Strict shape: an unrecognized/newer vault must stop the sync with a
  // clear error, never be ignored in favour of a divergent local wallet.
  if (p.app !== 'luminasouls-dex' || p.type !== 'wallet-vault' || p.version !== 1 || !p.blob
    || !/^0x[0-9a-fA-F]{40}$/.test(p.address ?? '')
    || (p.origin !== 'web' && p.origin !== 'mobile')
    || !Number.isFinite(p.createdAt) || (p.createdAt as number) <= 0) {
    throw new Error('INVALID_VAULT');
  }
  const it = p.blob.iterations;
  if (!Number.isInteger(it) || it < 100_000 || it > 2_000_000) throw new Error('INVALID_VAULT');
  const key = await deriveKey(vaultPassword(sub), unb64(p.blob.salt), it);
  const pt = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: unb64(p.blob.nonce) as BufferSource }, key, unb64(p.blob.ciphertext) as BufferSource);
  const { kind, secret } = JSON.parse(new TextDecoder().decode(pt)) as { kind: VaultSecretKind; secret: string };
  if ((kind !== 'mnemonic' && kind !== 'privateKey') || typeof secret !== 'string' || secret.length > 512) {
    throw new Error('INVALID_VAULT');
  }
  const account = accountFromVaultSecret(kind, secret);
  if (!sameAddress(account.address, p.address as string)) throw new Error('INVALID_VAULT');
  return {
    address: account.address, kind, secret,
    origin: p.origin, createdAt: p.createdAt as number,
  };
}

/* ---- Drive transport: bounded retry on transient failures only ---- */
const sleep = (ms: number): Promise<void> => new Promise((r) => { setTimeout(r, ms); });
async function driveFetch(label: string, url: string, init: RequestInit): Promise<Response> {
  let lastError: Error = new Error(`DRIVE_${label}_FAILED`);
  for (let attempt = 0; attempt < SYNC_ATTEMPTS; attempt++) {
    if (attempt > 0) await sleep(400 * 2 ** (attempt - 1));
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 15_000);
    try {
      const r = await fetch(url, { ...init, signal: ctrl.signal });
      if (r.ok) return r;
      lastError = new Error(`DRIVE_${label}_${r.status}`);
      // Auth/scope and other 4xx will not heal by retrying.
      if (r.status !== 429 && r.status < 500) throw lastError;
    } catch (e) {
      if (e === lastError) throw e;
      lastError = new Error(`DRIVE_${label}_NETWORK`);
    } finally { clearTimeout(timer); }
  }
  throw lastError;
}
const authInit = (token: string): RequestInit => ({ headers: { Authorization: `Bearer ${token}` } });

/** List EVERY vault file (paginated, deduped) — never just the first. */
async function listVaultFiles(token: string): Promise<VaultFile[]> {
  const files = new Map<string, VaultFile>();
  let pageToken = '';
  for (let page = 0; page < 10; page++) {
    const q = encodeURIComponent(`name='${FILE_NAME}' and trashed=false`);
    const url = `${API}/files?spaces=appDataFolder&q=${q}&pageSize=100`
      + `&fields=${encodeURIComponent('files(id),nextPageToken')}`
      + (pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '');
    const r = await driveFetch('LIST', url, authInit(token));
    const j = await r.json() as { files?: { id?: unknown }[]; nextPageToken?: string };
    for (const f of j.files ?? []) {
      if (typeof f.id === 'string' && f.id) files.set(f.id, { id: f.id });
    }
    if (files.size > MAX_VAULT_FILES) throw new Error('INVALID_VAULT_TOO_MANY_FILES');
    pageToken = typeof j.nextPageToken === 'string' ? j.nextPageToken : '';
    if (!pageToken) return [...files.values()];
  }
  throw new Error('INVALID_VAULT_TOO_MANY_FILES');
}

/** Download + validate every vault file. Any failure aborts the sync:
 *  choosing among a partial set could pick a non-canonical wallet. */
async function downloadAllVaults(token: string, sub: string): Promise<DownloadedVault[]> {
  const files = await listVaultFiles(token);
  return Promise.all(files.map(async (f) => {
    const r = await driveFetch('DOWNLOAD', `${API}/files/${encodeURIComponent(f.id)}?alt=media`, authInit(token));
    return { ...await decryptVault(sub, await r.text()), fileId: f.id };
  }));
}

/** Deterministic canonical rank, identical on web and mobile for the
 *  same file set regardless of Drive's return order. */
const canonicalRank = (a: DownloadedVault, b: DownloadedVault): number => {
  const origin = (v: DownloadedVault): number => (v.origin === 'web' ? 0 : 1);
  return origin(a) - origin(b)
    || a.createdAt - b.createdAt
    || a.address.toLowerCase().localeCompare(b.address.toLowerCase())
    || a.fileId.localeCompare(b.fileId);
};
const canonicalOf = (vaults: DownloadedVault[]): DownloadedVault =>
  [...vaults].sort(canonicalRank)[0] as DownloadedVault;

/** Write the vault to every existing file (healing duplicates), or
 *  create the single file when none exists yet. Fresh encryption per
 *  file. Throws on any failure — the caller must not open the wallet
 *  until Drive confirms it. */
async function writeVaultToDrive(
  token: string, sub: string, vault: WalletVault, files: VaultFile[],
): Promise<void> {
  const boundary = 'lsaix-vault-boundary';
  const writeOne = async (file: VaultFile | null): Promise<void> => {
    const payload = await encryptVault(sub, vault);
    const metadata = file ? { name: FILE_NAME } : { name: FILE_NAME, parents: ['appDataFolder'] };
    const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}`
      + `\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n${payload}\r\n--${boundary}--`;
    await driveFetch('UPLOAD', file
      ? `${UPLOAD}/files/${encodeURIComponent(file.id)}?uploadType=multipart`
      : `${UPLOAD}/files?uploadType=multipart`, {
      method: file ? 'PATCH' : 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': `multipart/related; boundary=${boundary}` },
      body,
    });
  };
  if (files.length === 0) { await writeOne(null); return; }
  for (const f of files) await writeOne(f);
}

interface LocalState { wallet: AutoWallet | null; error: Error | null; }
async function readLocal(sub: string): Promise<LocalState> {
  try { return { wallet: await readAutoWallet(sub), error: null }; }
  catch (e) { return { wallet: null, error: e instanceof Error ? e : new Error('INVALID_LOCAL_WALLET') }; }
}

/** Persist the confirmed canonical wallet locally + synced marker,
 *  preserving any divergent local secret first. */
async function saveSyncedLocal(
  sub: string, vault: WalletVault, local: AutoWallet | null,
): Promise<PrivateKeyAccount> {
  const account = accountFromVaultSecret(vault.kind, vault.secret);
  if (local && !sameAddress(local.account.address, vault.address)) {
    await preserveAutoWalletBackup(sub, local);
  }
  if (!local || !sameAddress(local.account.address, vault.address)) {
    await saveAutoWalletPk(sub, privateKeyOf(vault));
  }
  markAutoWalletSynced(sub, account.address);
  return account;
}

async function syncUnifiedWallet(sub: string, token: string): Promise<PrivateKeyAccount> {
  if (!sub) throw syncError(new Error('GOOGLE_NO_SUB'));
  if (!token) throw syncError(new Error('GOOGLE_DRIVE_SCOPE_DENIED'));
  // A brand-new wallet is created in memory only and persisted solely
  // after Drive confirms it, so a failed first upload leaves nothing
  // behind that a later session could mistake for the real wallet.
  let created: WalletVault | null = null;
  for (let round = 0; round < SYNC_ATTEMPTS; round++) {
    const [vaults, local] = await Promise.all([downloadAllVaults(token, sub), readLocal(sub)]);
    if (vaults.length === 0) {
      if (local.error) throw syncError(local.error);
      const candidate: WalletVault = local.wallet
        ? {
          address: local.wallet.account.address, kind: 'privateKey',
          secret: local.wallet.privateKey, origin: 'web', createdAt: Date.now(),
        }
        : (created ??= (() => {
          const pk = generatePrivateKey();
          return {
            address: privateKeyToAccount(pk).address, kind: 'privateKey' as const,
            secret: pk, origin: 'web' as const, createdAt: Date.now(),
          };
        })());
      await writeVaultToDrive(token, sub, candidate, []);
      continue; // verify from a fresh listing before opening anything
    }
    const canonical = canonicalOf(vaults);
    // Established precedence, now convergence-safe: a pre-sync web
    // wallet wins over mobile-origin vaults only by replacing every
    // vault file and re-verifying; it is never opened unsynced.
    const localWins = !!local.wallet
      && !sameAddress(local.wallet.account.address, canonical.address)
      && vaults.every((v) => v.origin === 'mobile');
    if (localWins && local.wallet) {
      if (round === SYNC_ATTEMPTS - 1) throw syncError(new Error('VAULT_RACE'));
      await writeVaultToDrive(token, sub, {
        address: local.wallet.account.address, kind: 'privateKey',
        secret: local.wallet.privateKey, origin: 'web', createdAt: Date.now(),
      }, vaults.map((v) => ({ id: v.fileId })));
      continue;
    }
    if (vaults.some((v) => !sameAddress(v.address, canonical.address))) {
      // Heal divergent duplicates so every client (including old
      // first-file readers) converges on the canonical wallet. The
      // canonical wallet itself is already synced, so a heal failure
      // after retries does not block opening it; the deterministic
      // rank picks the same wallet again on the next sync.
      await writeVaultToDrive(token, sub, canonical, vaults.map((v) => ({ id: v.fileId })))
        .catch(() => undefined);
    }
    return saveSyncedLocal(sub, canonical, local.wallet);
  }
  throw syncError(new Error('VAULT_RACE'));
}

/* ---- Single-flight (per account) + cross-tab serialization ---- */
const flights = new Map<string, Promise<PrivateKeyAccount>>();
export function openUnifiedWallet(sub: string, token: string): Promise<PrivateKeyAccount> {
  const existing = flights.get(sub);
  if (existing) return existing;
  const run = async (): Promise<PrivateKeyAccount> => {
    try {
      const locks = (navigator as Navigator & {
        locks?: { request: (name: string, cb: () => Promise<PrivateKeyAccount>) => Promise<PrivateKeyAccount> };
      }).locks;
      return locks
        ? await locks.request(`lsaix-wallet-sync:${sub}`, () => syncUnifiedWallet(sub, token))
        : await syncUnifiedWallet(sub, token);
    } catch (e) { throw syncError(e); }
  };
  const flight = run().finally(() => {
    if (flights.get(sub) === flight) flights.delete(sub);
  });
  flights.set(sub, flight);
  return flight;
}

/**
 * Restored session (no fresh Google sign-in, no Drive token): open the
 * local wallet ONLY if a previous sync marked this exact address as
 * canonical. Otherwise throw WALLET_SYNC_SIGNIN_REQUIRED so the user
 * signs in again and a real sync decides the wallet — an unsynced
 * local wallet is never opened.
 */
export async function openSyncedWallet(sub: string): Promise<PrivateKeyAccount> {
  const flight = flights.get(sub);
  if (flight) {
    try { return await flight; } catch { /* fall through to the marker */ }
  }
  const [local, marker] = [await readLocal(sub), readSyncedMarker(sub)];
  if (local.wallet && marker && sameAddress(marker.address, local.wallet.account.address)) {
    return local.wallet.account;
  }
  throw new Error(WALLET_SYNC_SIGNIN_REQUIRED);
}
