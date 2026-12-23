/**
 * Optional encrypted cloud backup to the user's Google Drive appDataFolder.
 * The wallet secret is encrypted ON-DEVICE with the user's الرمز السري/password
 * (PBKDF2-HMAC-SHA256 >=210k + AES-256-GCM, same blob format as the local
 * wallet / exported backup). Only ciphertext + KDF params + public meta are
 * uploaded. Google CANNOT decrypt it; a wrong PIN means no restore. Keep a
 * paper seed backup too. Scope: drive.appdata (app-private folder only).
 */
import { exportBackup, importBackup, type WalletMeta } from '../wallet/storage';

const FILE_NAME = 'lsaix-wallet-backup.json';
const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';

interface DriveFile { id: string; name: string; modifiedTime?: string; }
const headers = (token: string) => ({ Authorization: `Bearer ${token}` });

export async function findCloudBackup(token: string): Promise<DriveFile | null> {
  const q = encodeURIComponent(`name='${FILE_NAME}' and trashed=false`);
  const r = await fetch(`${API}/files?spaces=appDataFolder&q=${q}&fields=files(id,name,modifiedTime)`,
    { headers: headers(token) });
  if (!r.ok) throw new Error(`DRIVE_LIST_${r.status}`);
  const j = await r.json() as { files?: DriveFile[] };
  return j.files?.[0] ?? null;
}

/** Upload the existing الرمز السري-encrypted backup blob (never plaintext). */
export async function uploadCloudBackup(token: string): Promise<{ updated: boolean }> {
  const payload = await exportBackup(); // ciphertext + KDF params + public meta only
  const existing = await findCloudBackup(token);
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
  return { updated: !!existing };
}

export async function downloadCloudBackup(token: string): Promise<string | null> {
  const f = await findCloudBackup(token);
  if (!f) return null;
  const r = await fetch(`${API}/files/${f.id}?alt=media`, { headers: headers(token) });
  if (!r.ok) throw new Error(`DRIVE_DOWNLOAD_${r.status}`);
  const text = await r.text();
  if (text.length > 16_384) throw new Error('INVALID_BACKUP');
  return text;
}

/** Restore = download ciphertext, decrypt locally with الرمز السري (throttled). */
export async function restoreCloudBackup(token: string, pin: string): Promise<WalletMeta> {
  const json = await downloadCloudBackup(token);
  if (!json) throw new Error('NO_CLOUD_BACKUP');
  return importBackup(json, pin); // wrong الرمز السري -> WRONG_PIN, nothing restored
}

export async function deleteCloudBackup(token: string): Promise<boolean> {
  const f = await findCloudBackup(token);
  if (!f) return false;
  const r = await fetch(`${API}/files/${f.id}`, { method: 'DELETE', headers: headers(token) });
  if (!r.ok && r.status !== 404) throw new Error(`DRIVE_DELETE_${r.status}`);
  return true;
}
