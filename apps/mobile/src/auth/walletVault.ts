/**
 * Unified Google wallet vault (mobile side; web shares this exact format
 * in apps/web/src/lib/walletVault.ts).
 *
 * Same Google account = same wallet in the app and on the website. The
 * canonical secret lives in the account's Drive appDataFolder (only
 * reachable with that account's OAuth token), encrypted AES-256-GCM
 * under a PBKDF2 key derived from the account `sub`. Honest limit: the
 * `sub` is not a user secret, so the real gate is the Google account
 * itself — whoever controls it controls this testnet wallet. That is
 * the requested sign-in model (Google only, no PIN, seconds to enter);
 * mainnet stays hard-locked. See docs/SECURITY-AUDIT.md.
 *
 * Unification rules (root fix for divergent addresses):
 * - Drive is the only source of truth. A local wallet is opened only
 *   after a sync confirms it is canonical, or from a restored session
 *   whose synced marker matches the local wallet. There is NO local
 *   fallback: a Drive failure throws a clear WALLET_SYNC_FAILED error
 *   and opens/creates nothing, so the account can never fork.
 * - Sync is single-flight per account; concurrent sign-ins share one.
 * - Duplicate vault files (created by past races) are ALL listed,
 *   downloaded and validated; the canonical one is chosen by a
 *   deterministic rank (web origin first — the established precedence —
 *   then earliest createdAt, then address, then file id), never by
 *   whichever file Drive happens to return first. Divergent duplicates
 *   are then healed by rewriting every file with the canonical vault.
 * - A divergent local secret replaced by the canonical vault is
 *   preserved encrypted in SecureStore, never silently destroyed.
 */
import { encryptSecret, decryptSecret, type EncryptedBlob } from '../wallet/crypto';
import {
  readGoogleWallet, saveGoogleWalletSecret, readSyncedMarker,
  markGoogleWalletSynced, newMnemonic, accountFromSecret,
  type ProvisionedWallet, type SecretKind,
} from '../wallet/storage';

const FILE_NAME = 'lsaix-wallet-vault-v1.json';
const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const MAX_VAULT_FILES = 20;
const SYNC_ATTEMPTS = 3;

interface WalletVault {
  address: string; kind: SecretKind; secret: string;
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
const headers = (token: string) => ({ Authorization: `Bearer ${token}` });
const sameAddress = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

function parseVault(sub: string, text: string): WalletVault {
  if (text.length > 16_384) throw new Error('INVALID_VAULT');
  const p = JSON.parse(text) as {
    app?: string; type?: string; version?: number; address?: string;
    origin?: string; createdAt?: number; blob?: EncryptedBlob;
  };
  // Strict shape: an unrecognized/newer vault must stop the sync with a
  // clear error, never be ignored in favour of a divergent local wallet.
  if (p.app !== 'luminasouls-dex' || p.type !== 'wallet-vault' || p.version !== 1 || !p.blob
    || !/^0x[0-9a-fA-F]{40}$/.test(p.address ?? '')
    || (p.origin !== 'web' && p.origin !== 'mobile')
    || !Number.isFinite(p.createdAt) || (p.createdAt as number) <= 0) {
    throw new Error('INVALID_VAULT');
  }
  const { kind, secret } = JSON.parse(
    decryptSecret(p.blob, vaultPassword(sub))) as { kind: SecretKind; secret: string };
  if ((kind !== 'mnemonic' && kind !== 'privateKey')
    || typeof secret !== 'string' || secret.length > 512) {
    throw new Error('INVALID_VAULT');
  }
  const account = accountFromSecret(kind, secret);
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

/** List EVERY vault file (paginated, deduped) — never just the first. */
async function listVaultFiles(token: string): Promise<VaultFile[]> {
  const files = new Map<string, VaultFile>();
  let pageToken = '';
  for (let page = 0; page < 10; page++) {
    const q = encodeURIComponent(`name='${FILE_NAME}' and trashed=false`);
    const url = `${API}/files?spaces=appDataFolder&q=${q}&pageSize=100`
      + `&fields=${encodeURIComponent('files(id),nextPageToken')}`
      + (pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '');
    const r = await driveFetch('LIST', url, { headers: headers(token) });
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
    const r = await driveFetch(
      'DOWNLOAD', `${API}/files/${encodeURIComponent(f.id)}?alt=media`, { headers: headers(token) });
    return { ...parseVault(sub, await r.text()), fileId: f.id };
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
    const blob = await encryptSecret(
      JSON.stringify({ kind: vault.kind, secret: vault.secret }), vaultPassword(sub));
    const payload = JSON.stringify({
      app: 'luminasouls-dex', type: 'wallet-vault', version: 1,
      address: vault.address, origin: vault.origin, createdAt: vault.createdAt, blob,
    });
    const metadata = file ? { name: FILE_NAME } : { name: FILE_NAME, parents: ['appDataFolder'] };
    const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n`
      + `${JSON.stringify(metadata)}\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n`
      + `${payload}\r\n--${boundary}--`;
    await driveFetch('UPLOAD', file
      ? `${UPLOAD}/files/${encodeURIComponent(file.id)}?uploadType=multipart`
      : `${UPLOAD}/files?uploadType=multipart`, {
      method: file ? 'PATCH' : 'POST',
      headers: { ...headers(token), 'Content-Type': `multipart/related; boundary=${boundary}` },
      body,
    });
  };
  if (files.length === 0) { await writeOne(null); return; }
  for (const f of files) await writeOne(f);
}

interface LocalState { wallet: ProvisionedWallet | null; error: Error | null; }
async function readLocal(sub: string): Promise<LocalState> {
  try { return { wallet: await readGoogleWallet(sub), error: null }; }
  catch (e) { return { wallet: null, error: e instanceof Error ? e : new Error('INVALID_LOCAL_WALLET') }; }
}

/** Persist the confirmed canonical wallet locally + synced marker
 *  (saveGoogleWalletSecret preserves any divergent local secret). */
async function saveSyncedLocal(
  sub: string, vault: WalletVault, local: ProvisionedWallet | null,
): Promise<ProvisionedWallet> {
  if (local && sameAddress(local.account.address, vault.address)) {
    await markGoogleWalletSynced(sub, local.account.address);
    return local;
  }
  return saveGoogleWalletSecret(sub, vault.kind, vault.secret, {
    synced: true, createdAt: vault.createdAt,
  });
}

async function syncUnifiedWallet(sub: string, token: string): Promise<ProvisionedWallet> {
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
          address: local.wallet.account.address, kind: local.wallet.meta.kind,
          secret: local.wallet.secret, origin: 'mobile',
          createdAt: local.wallet.meta.createdAt || Date.now(),
        }
        : (created ??= (() => {
          const secret = newMnemonic();
          return {
            address: accountFromSecret('mnemonic', secret).address,
            kind: 'mnemonic' as const, secret,
            origin: 'mobile' as const, createdAt: Date.now(),
          };
        })());
      await writeVaultToDrive(token, sub, candidate, []);
      continue; // verify from a fresh listing before opening anything
    }
    const canonical = canonicalOf(vaults);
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

/* ---- Single-flight per account ---- */
const flights = new Map<string, Promise<ProvisionedWallet>>();
export function openUnifiedWallet(sub: string, token: string): Promise<ProvisionedWallet> {
  const existing = flights.get(sub);
  if (existing) return existing;
  const flight = syncUnifiedWallet(sub, token)
    .catch((e) => { throw syncError(e); })
    .finally(() => { if (flights.get(sub) === flight) flights.delete(sub); });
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
export async function openSyncedWallet(sub: string): Promise<ProvisionedWallet> {
  const flight = flights.get(sub);
  if (flight) {
    try { return await flight; } catch { /* fall through to the marker */ }
  }
  const [local, marker] = await Promise.all([readLocal(sub), readSyncedMarker(sub)]);
  if (local.wallet && marker && sameAddress(marker.address, local.wallet.account.address)) {
    return local.wallet;
  }
  throw new Error(WALLET_SYNC_SIGNIN_REQUIRED);
}
