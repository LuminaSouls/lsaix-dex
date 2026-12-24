/**
 * OPTIONAL encrypted backup to the user's Google Drive appDataFolder.
 * Never a login and never required: the wallet lives locally from its
 * recovery phrase; Drive only stores a copy encrypted ON-DEVICE with a
 * user-chosen backup password (PBKDF2-HMAC-SHA256 + AES-256-GCM).
 * Google cannot decrypt it; a wrong password means no restore. Keep the
 * paper phrase backup too. Scope: drive.appdata (app-private folder).
 */
import {
  decryptPasswordBackup, exportPasswordBackup,
  type SecretKind, type WalletMeta,
} from '../wallet/storage';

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

/** Upload a fresh password-encrypted backup (ciphertext + public meta). */
export async function uploadCloudBackup(
  token: string, kind: SecretKind, secret: string, password: string,
): Promise<{ updated: boolean }> {
  const payload = await exportPasswordBackup(kind, secret, password);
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

/** Public address beside the ciphertext, to show which wallet was
 *  found before asking for the registered password. */
export function parseCloudBackupAddress(json: string): string | null {
  try {
    const p = JSON.parse(json) as { meta?: { address?: string }; address?: string };
    const a = p.meta?.address ?? p.address ?? '';
    return /^0x[0-9a-fA-F]{40}$/.test(a) ? a : null;
  } catch { return null; }
}

/** Decrypt an already-downloaded backup with the registered password. */
export async function restoreCloudBackupJson(
  json: string, password: string,
): Promise<{ kind: SecretKind; secret: string; meta: WalletMeta }> {
  const { kind, secret, account } = await decryptPasswordBackup(json, password);
  return { kind, secret, meta: { address: account.address, kind, createdAt: Date.now() } };
}

/** Restore = download ciphertext, decrypt locally with the backup
 *  password (throttled). Returns the secret; the caller saves it as the
 *  local wallet. A wrong password restores nothing. */
export async function restoreCloudBackup(
  token: string, password: string,
): Promise<{ kind: SecretKind; secret: string; meta: WalletMeta }> {
  const json = await downloadCloudBackup(token);
  if (!json) throw new Error('NO_CLOUD_BACKUP');
  const { kind, secret, account } = await decryptPasswordBackup(json, password);
  return {
    kind, secret,
    meta: { address: account.address, kind, createdAt: Date.now() },
  };
}

export async function deleteCloudBackup(token: string): Promise<boolean> {
  const f = await findCloudBackup(token);
  if (!f) return false;
  const r = await fetch(`${API}/files/${f.id}`, { method: 'DELETE', headers: headers(token) });
  if (!r.ok && r.status !== 404) throw new Error(`DRIVE_DELETE_${r.status}`);
  return true;
}
