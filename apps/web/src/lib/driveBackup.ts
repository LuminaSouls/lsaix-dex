/**
 * OPTIONAL encrypted wallet backup on Google Drive.
 *
 * This is NOT sign-in and never gates the app: the wallet is created /
 * recovered locally with its recovery phrase (see localWallet.ts), and
 * Drive is only an extra place to keep a password-encrypted copy of
 * the secret. The secret is encrypted in the browser (PBKDF2-HMAC-
 * SHA256 210k + AES-256-GCM) BEFORE upload to the app-private Drive
 * appDataFolder, so Google only ever stores ciphertext and cannot
 * decrypt it. Restoring downloads that ciphertext, decrypts it with
 * the user's backup password locally, and re-opens the same address.
 *
 * Only a Drive access token is requested (drive.appdata scope, memory
 * only, never persisted); no profile/identity is read or stored.
 */
import {
  accountFromSecret, type SecretKind, type WalletSecret,
} from './localWallet';
import {
  backupPasswordUploadError, normalizePasswordText, passwordVariants,
} from './passwordText';

const GOOGLE_CLIENT_ID = (import.meta.env?.VITE_GOOGLE_CLIENT_ID as string | undefined)
  || '940494595333-pnilf9qk3jnd5dj0163dko12morvsv6i.apps.googleusercontent.com'; // public ID, project luminasouls-dex
const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
// Canonical name shared with the mobile app. Older mobile builds wrote
// the legacy name, so read both (newest first) and always write v2.
const FILE_NAME = 'lsaix-wallet-backup-v2.json';
const LEGACY_FILE_NAME = 'lsaix-wallet-backup.json';
const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const ITERATIONS = 210_000;

export interface DriveBackupPayload extends WalletSecret {
  address: string;
  createdAt: number;
}

const b64 = (b: Uint8Array): string => btoa(String.fromCharCode(...b));
const unb64 = (s: string): Uint8Array => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function deriveKey(password: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

/** Encrypt a wallet secret for Drive. Plaintext never leaves the page. */
export async function encryptDriveBackup(
  payload: DriveBackupPayload, password: string,
): Promise<string> {
  // Setting a backup password at upload: English letters/digits only.
  // An Arabic-script password is refused here (not silently normalized)
  // so the user retypes it in English and can enter the exact same
  // bytes on web and mobile at restore time.
  const uploadError = backupPasswordUploadError(password);
  if (uploadError) throw new Error(uploadError);
  // Validate before encrypting so a corrupt secret is never backed up.
  const account = accountFromSecret(payload.kind, payload.secret);
  if (account.address.toLowerCase() !== payload.address.toLowerCase()) {
    throw new Error('INVALID_BACKUP');
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(normalizePasswordText(password), salt, ITERATIONS);
  const ct = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: nonce as BufferSource }, key,
    new TextEncoder().encode(JSON.stringify(payload)));
  return JSON.stringify({
    app: 'luminasouls-dex', type: 'encrypted-wallet-backup', version: 2,
    address: payload.address, createdAt: payload.createdAt,
    // meta mirrors the mobile envelope so either client restores the
    // other's backup; readers accept either location for the address.
    meta: { address: payload.address, kind: payload.kind, createdAt: payload.createdAt },
    blob: {
      v: 1, kdf: 'pbkdf2-sha256', iterations: ITERATIONS,
      salt: b64(salt), nonce: b64(nonce), ciphertext: b64(new Uint8Array(ct)),
    },
  });
}

/** Public address stored beside the ciphertext, so the UI can show
 *  which wallet was found BEFORE asking for the registered password.
 *  The secret itself stays encrypted; decrypt re-validates it. */
export function peekDriveBackupAddress(json: string): string | null {
  try {
    const p = JSON.parse(json) as { address?: string; meta?: { address?: string } };
    const a = p.address ?? p.meta?.address ?? '';
    return /^0x[0-9a-fA-F]{40}$/.test(a) ? a : null;
  } catch { return null; }
}

/** Decrypt a downloaded backup. Wrong password => BACKUP_DECRYPT_FAILED;
 *  the recovered secret is re-validated and must derive the stored
 *  address, so a tampered backup cannot open a different wallet. */
export async function decryptDriveBackup(
  json: string, password: string,
): Promise<DriveBackupPayload> {
  if (json.length > 16_384) throw new Error('INVALID_BACKUP');
  let parsed: {
    app?: string; type?: string; version?: number; address?: string;
    meta?: { address?: string; createdAt?: number };
    blob?: { iterations: number; salt: string; nonce: string; ciphertext: string };
  };
  try { parsed = JSON.parse(json) as typeof parsed; } catch { throw new Error('INVALID_BACKUP'); }
  const blob = parsed.blob;
  // Older mobile backups carry the address only inside meta; web
  // backups carry it top-level. Accept either (new uploads write both).
  const expectedAddress = parsed.address ?? parsed.meta?.address ?? '';
  if (parsed.app !== 'luminasouls-dex' || parsed.type !== 'encrypted-wallet-backup'
    || parsed.version !== 2 || !blob
    || !/^0x[0-9a-fA-F]{40}$/.test(expectedAddress)
    || !Number.isInteger(blob.iterations)
    || blob.iterations < 100_000 || blob.iterations > 2_000_000) {
    throw new Error('INVALID_BACKUP');
  }
  let plain: ArrayBuffer | null = null;
  // Normalized first, then raw forms: a backup encrypted before
  // normalization (Arabic digits / stray space) still opens with
  // the same PIN typed on either keyboard.
  for (const variant of passwordVariants(password)) {
    try {
      const key = await deriveKey(variant, unb64(blob.salt), blob.iterations);
      plain = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: unb64(blob.nonce) as BufferSource }, key,
        unb64(blob.ciphertext) as BufferSource);
      break;
    } catch { /* try next form */ }
  }
  if (!plain) throw new Error('BACKUP_DECRYPT_FAILED');
  const payload = JSON.parse(new TextDecoder().decode(plain)) as DriveBackupPayload;
  if ((payload.kind !== 'mnemonic' && payload.kind !== 'privateKey')
    || typeof payload.secret !== 'string' || payload.secret.length > 512) {
    throw new Error('INVALID_BACKUP');
  }
  const account = accountFromSecret(payload.kind as SecretKind, payload.secret);
  // Older mobile payloads have no address inside the ciphertext; when
  // one is present it must match, and the envelope address always must.
  if (account.address.toLowerCase() !== expectedAddress.toLowerCase()
    || (payload.address !== undefined
      && account.address.toLowerCase() !== String(payload.address).toLowerCase())) {
    throw new Error('INVALID_BACKUP');
  }
  return {
    ...payload,
    address: account.address,
    createdAt: payload.createdAt ?? parsed.meta?.createdAt ?? Date.now(),
  };
}

/** Try EVERY Drive copy of the found wallet, newest first.
 *  Drive can hold several copies for one wallet (the old mobile file
 *  name, the web file name, duplicates from re-uploads), each possibly
 *  encrypted with a different backup password. Trying only the newest
 *  copy told the user his correct English password was wrong when it
 *  opened another copy of the same wallet. Copies of a DIFFERENT
 *  wallet are never tried, so restore cannot silently open another
 *  address than the one shown. */
export async function decryptAnyDriveBackup(
  jsons: string[], password: string,
): Promise<DriveBackupPayload> {
  const candidates = jsons.filter((j) => typeof j === 'string' && j.length <= 16_384);
  if (!candidates.length) throw new Error('INVALID_BACKUP');
  const expectedAddress = candidates
    .map(peekDriveBackupAddress).find((a) => a !== null) ?? null;
  const sameWallet = expectedAddress
    ? candidates.filter((j) => {
      const a = peekDriveBackupAddress(j);
      return a !== null && a.toLowerCase() === expectedAddress.toLowerCase();
    })
    : candidates;
  let lastError: unknown = null;
  for (const json of sameWallet) {
    try { return await decryptDriveBackup(json, password); }
    catch (e) { lastError = e; }
  }
  throw lastError instanceof Error ? lastError : new Error('BACKUP_DECRYPT_FAILED');
}

/* ---- Drive access token (GIS token client, memory only) ---- */
interface GisOauth2 {
  initTokenClient: (cfg: Record<string, unknown>) => { requestAccessToken: (o?: object) => void };
}
declare global {
  interface Window { google?: { accounts: { oauth2: GisOauth2 } }; }
}
let gisPromise: Promise<void> | null = null;
function loadGis(): Promise<void> {
  if (window.google?.accounts) return Promise.resolve();
  gisPromise ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true; s.defer = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('DRIVE_SCRIPT_FAILED'));
    document.head.appendChild(s);
  });
  return gisPromise;
}
let cachedToken: string | null = null;
let cachedTokenExpiresAt = 0;
let tokenFlight: Promise<string> | null = null;
/** Ask for Drive appData access. This only authorizes the optional
 *  backup file; it does not sign the user into the DEX. */
export function ensureDriveToken(): Promise<string> {
  // Never reuse a cached token: every explicit Drive action asks
  // Google to show the account picker, so picking the wrong Gmail
  // ("no backup found") can always be corrected by choosing another
  // account, and a locked wallet never silently reuses a previous
  // Google session to find/restore a backup on its own.
  cachedToken = null; cachedTokenExpiresAt = 0;
  tokenFlight ??= (async (): Promise<string> => {
    await loadGis();
    return new Promise<string>((resolve, reject) => {
      const client = window.google!.accounts.oauth2.initTokenClient({
        client_id: GOOGLE_CLIENT_ID,
        scope: DRIVE_SCOPE,
        callback: (resp: { access_token?: string; expires_in?: number; error?: string; scope?: string }) => {
          if (!resp.access_token) {
            reject(new Error(resp.error ?? 'DRIVE_ACCESS_DENIED'));
            return;
          }
          if (resp.scope && !resp.scope.split(' ').includes(DRIVE_SCOPE)) {
            reject(new Error('DRIVE_ACCESS_DENIED'));
            return;
          }
          cachedToken = resp.access_token;
          cachedTokenExpiresAt = Date.now() + (resp.expires_in ?? 3600) * 1000;
          resolve(resp.access_token);
        },
        error_callback: () => reject(new Error('DRIVE_CANCELLED')),
      });
      client.requestAccessToken({ prompt: 'select_account' });
    });
  })().finally(() => { tokenFlight = null; });
  return tokenFlight;
}

/* ---- Drive transport (appDataFolder, one backup file) ---- */
interface DriveFile { id: string; name: string; modifiedTime?: string; createdTime?: string; }
async function listBackupFiles(token: string): Promise<DriveFile[]> {
  const q = encodeURIComponent(
    `(name='${FILE_NAME}' or name='${LEGACY_FILE_NAME}') and trashed=false`);
  const r = await fetch(
    `${API}/files?spaces=appDataFolder&q=${q}&pageSize=20`
    + '&fields=files(id,name,modifiedTime,createdTime)',
    { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) throw new Error(`DRIVE_LIST_${r.status}`);
  const j = await r.json() as { files?: DriveFile[] };
  return (j.files ?? []).sort((a, b) =>
    String(b.modifiedTime ?? b.createdTime ?? '')
      .localeCompare(String(a.modifiedTime ?? a.createdTime ?? '')));
}
export async function uploadDriveBackup(payload: string): Promise<void> {
  const token = await ensureDriveToken();
  const files = await listBackupFiles(token);
  const existing = files.find((f) => f.name === FILE_NAME) ?? null;
  const boundary = 'lsaix-wallet-backup-boundary';
  const metadata = existing
    ? { name: FILE_NAME } : { name: FILE_NAME, parents: ['appDataFolder'] };
  const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}`
    + `\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n${payload}\r\n--${boundary}--`;
  const r = await fetch(existing
    ? `${UPLOAD}/files/${encodeURIComponent(existing.id)}?uploadType=multipart`
    : `${UPLOAD}/files?uploadType=multipart`, {
    method: existing ? 'PATCH' : 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body,
  });
  if (!r.ok) throw new Error(`DRIVE_UPLOAD_${r.status}`);
  // Cleanup: drop every other copy (legacy name AND duplicate
  // canonical files) once the canonical file holds the new backup, so
  // no stale backup encrypted with an older password can shadow it.
  // Best effort only — restore tries every remaining copy anyway.
  await Promise.all(files
    .filter((f) => !existing || f.id !== existing.id)
    .map((f) => fetch(`${API}/files/${encodeURIComponent(f.id)}`, {
      method: 'DELETE', headers: { Authorization: `Bearer ${token}` },
    }).catch(() => undefined)));
}
/** Download EVERY backup copy, newest first. Drive may hold several
 *  copies of one wallet (old mobile name, web name, duplicates), each
 *  possibly encrypted with a different password; restore must try
 *  them all instead of declaring the correct password wrong because
 *  it does not open the newest copy. */
export async function downloadDriveBackups(): Promise<string[]> {
  const token = await ensureDriveToken();
  const files = await listBackupFiles(token);
  const jsons: string[] = [];
  for (const file of files) {
    const r = await fetch(`${API}/files/${encodeURIComponent(file.id)}?alt=media`,
      { headers: { Authorization: `Bearer ${token}` } });
    if (!r.ok) continue;
    const text = await r.text();
    if (text.length <= 16_384) jsons.push(text);
  }
  return jsons;
}

/** Download the newest encrypted backup JSON, or null when none. */
export async function downloadDriveBackup(): Promise<string | null> {
  return (await downloadDriveBackups())[0] ?? null;
}
export async function deleteDriveBackup(): Promise<boolean> {
  const token = await ensureDriveToken();
  const files = await listBackupFiles(token);
  if (!files.length) return false;
  // Delete every copy (canonical + legacy): a leftover legacy file
  // would resurrect a backup the user just deleted.
  for (const file of files) {
    const r = await fetch(`${API}/files/${encodeURIComponent(file.id)}`, {
      method: 'DELETE', headers: { Authorization: `Bearer ${token}` },
    });
    if (!r.ok && r.status !== 404) throw new Error(`DRIVE_DELETE_${r.status}`);
  }
  return true;
}
