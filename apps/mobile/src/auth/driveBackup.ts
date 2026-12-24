/**
 * OPTIONAL encrypted backup to the user's Google Drive appDataFolder.
 * Never a login and never required: the wallet lives locally from its
 * recovery phrase; Drive only stores a copy encrypted ON-DEVICE with a
 * user-chosen backup password (PBKDF2-HMAC-SHA256 + AES-256-GCM).
 * Google cannot decrypt it; a wrong password means no restore. Keep the
 * paper phrase backup too. Scope: drive.appdata (app-private folder).
 */
import {
  backupEnvelopeAddress, decryptAnyPasswordBackup, exportPasswordBackup,
  type SecretKind, type WalletMeta,
} from '../wallet/storage';

// Canonical name shared with the web app. Older mobile builds wrote
// the legacy name while web wrote the v2 name, so a backup uploaded
// from the site was invisible in the app (and vice versa). Read both
// names, newest first; always write the canonical v2 name.
const FILE_NAME = 'lsaix-wallet-backup-v2.json';
const LEGACY_FILE_NAME = 'lsaix-wallet-backup.json';
const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';

interface DriveFile { id: string; name: string; modifiedTime?: string; createdTime?: string; }
const headers = (token: string) => ({ Authorization: `Bearer ${token}` });

async function listCloudBackups(token: string): Promise<DriveFile[]> {
  const q = encodeURIComponent(
    `(name='${FILE_NAME}' or name='${LEGACY_FILE_NAME}') and trashed=false`);
  const r = await fetch(
    `${API}/files?spaces=appDataFolder&q=${q}&pageSize=20`
    + '&fields=files(id,name,modifiedTime,createdTime)',
    { headers: headers(token) });
  if (!r.ok) throw new Error(`DRIVE_LIST_${r.status}`);
  const j = await r.json() as { files?: DriveFile[] };
  return (j.files ?? []).sort((a, b) =>
    String(b.modifiedTime ?? b.createdTime ?? '')
      .localeCompare(String(a.modifiedTime ?? a.createdTime ?? '')));
}

export async function findCloudBackup(token: string): Promise<DriveFile | null> {
  return (await listCloudBackups(token))[0] ?? null;
}

/** Upload a fresh password-encrypted backup (ciphertext + public meta). */
export async function uploadCloudBackup(
  token: string, kind: SecretKind, secret: string, password: string,
): Promise<{ updated: boolean }> {
  const payload = await exportPasswordBackup(kind, secret, password);
  const files = await listCloudBackups(token);
  const existing = files.find((f) => f.name === FILE_NAME) ?? null;
  const boundary = 'lsaix-backup-boundary';
  const metadata = existing ? { name: FILE_NAME } : { name: FILE_NAME, parents: ['appDataFolder'] };
  const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n`
    + `${JSON.stringify(metadata)}\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n`
    + `${payload}\r\n--${boundary}--`;
  const url = existing
    ? `${UPLOAD}/files/${existing.id}?uploadType=multipart`
    : `${UPLOAD}/files?uploadType=multipart`;
  const r = await fetch(url, {
    method: existing ? 'PATCH' : 'POST',
    headers: { ...headers(token), 'Content-Type': `multipart/related; boundary=${boundary}` },
    body,
  });
  if (!r.ok) throw new Error(`DRIVE_UPLOAD_${r.status}`);
  // Cleanup: once the canonical file holds the new backup, drop every
  // other copy (legacy name AND duplicate canonical files) so no stale
  // backup encrypted with an older password can shadow the new one.
  // Best effort only — restore tries every remaining copy anyway.
  await Promise.all(files
    .filter((f) => !existing || f.id !== existing.id)
    .map((f) => fetch(`${API}/files/${f.id}`, {
      method: 'DELETE', headers: headers(token),
    }).catch(() => undefined)));
  return { updated: files.length > 0 };
}

/** Download EVERY backup copy, newest first. Drive may hold several
 *  copies of one wallet (old mobile name, web name, duplicates), each
 *  possibly encrypted with a different password; restore must try
 *  them all instead of declaring the correct password wrong because
 *  it does not open the newest copy. */
export async function downloadCloudBackups(token: string): Promise<string[]> {
  const files = await listCloudBackups(token);
  const jsons: string[] = [];
  for (const f of files) {
    const r = await fetch(`${API}/files/${f.id}?alt=media`, { headers: headers(token) });
    if (!r.ok) continue;
    const text = await r.text();
    if (text.length <= 16_384) jsons.push(text);
  }
  return jsons;
}

export async function downloadCloudBackup(token: string): Promise<string | null> {
  return (await downloadCloudBackups(token))[0] ?? null;
}

/** Public address beside the ciphertext, to show which wallet was
 *  found before asking for the registered password. */
export function parseCloudBackupAddress(json: string): string | null {
  return backupEnvelopeAddress(json);
}

/** Decrypt already-downloaded backup copies with the registered
 *  password, trying every copy of the found wallet. */
export async function restoreCloudBackupJsons(
  jsons: string[], password: string,
): Promise<{ kind: SecretKind; secret: string; meta: WalletMeta }> {
  const { kind, secret, account } = await decryptAnyPasswordBackup(jsons, password);
  return { kind, secret, meta: { address: account.address, kind, createdAt: Date.now() } };
}

export async function restoreCloudBackupJson(
  json: string, password: string,
): Promise<{ kind: SecretKind; secret: string; meta: WalletMeta }> {
  return restoreCloudBackupJsons([json], password);
}

/** Restore = download ciphertext copies, decrypt locally with the
 *  backup password (throttled). Returns the secret; the caller saves
 *  it as the local wallet. A wrong password restores nothing. */
export async function restoreCloudBackup(
  token: string, password: string,
): Promise<{ kind: SecretKind; secret: string; meta: WalletMeta }> {
  const jsons = await downloadCloudBackups(token);
  if (!jsons.length) throw new Error('NO_CLOUD_BACKUP');
  return restoreCloudBackupJsons(jsons, password);
}

export async function deleteCloudBackup(token: string): Promise<boolean> {
  const files = await listCloudBackups(token);
  if (!files.length) return false;
  // Delete every copy (canonical + legacy names): leaving a legacy
  // file behind would resurrect a backup the user just deleted.
  for (const f of files) {
    const r = await fetch(`${API}/files/${f.id}`, { method: 'DELETE', headers: headers(token) });
    if (!r.ok && r.status !== 404) throw new Error(`DRIVE_DELETE_${r.status}`);
  }
  return true;
}
