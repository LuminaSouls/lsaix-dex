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
 */
import { encryptSecret, decryptSecret, type EncryptedBlob } from '../wallet/crypto';
import {
  readGoogleWallet, saveGoogleWalletSecret, provisionGoogleWallet,
  accountFromSecret, type ProvisionedWallet, type SecretKind,
} from '../wallet/storage';

const FILE_NAME = 'lsaix-wallet-vault-v1.json';
const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';

interface WalletVault {
  address: string; kind: SecretKind; secret: string;
  origin: 'web' | 'mobile'; createdAt: number;
}

const vaultPassword = (sub: string) => `luminasouls-dex-wallet-vault-v1:${sub}`;
const headers = (token: string) => ({ Authorization: `Bearer ${token}` });

async function findVaultFile(token: string): Promise<{ id: string } | null> {
  const q = encodeURIComponent(`name='${FILE_NAME}' and trashed=false`);
  const r = await fetch(`${API}/files?spaces=appDataFolder&q=${q}&fields=files(id)`,
    { headers: headers(token) });
  if (!r.ok) throw new Error(`DRIVE_LIST_${r.status}`);
  const j = await r.json() as { files?: { id: string }[] };
  return j.files?.[0] ?? null;
}

async function downloadWalletVault(token: string, sub: string): Promise<WalletVault | null> {
  const f = await findVaultFile(token);
  if (!f) return null;
  const r = await fetch(`${API}/files/${f.id}?alt=media`, { headers: headers(token) });
  if (!r.ok) throw new Error(`DRIVE_DOWNLOAD_${r.status}`);
  const text = await r.text();
  if (text.length > 16_384) throw new Error('INVALID_VAULT');
  const p = JSON.parse(text) as {
    type?: string; address?: string; origin?: string; createdAt?: number; blob?: EncryptedBlob;
  };
  if (p.type !== 'wallet-vault' || !p.blob || !/^0x[0-9a-fA-F]{40}$/.test(p.address ?? '')) {
    throw new Error('INVALID_VAULT');
  }
  const { kind, secret } = JSON.parse(
    decryptSecret(p.blob, vaultPassword(sub))) as { kind: SecretKind; secret: string };
  if ((kind !== 'mnemonic' && kind !== 'privateKey') || typeof secret !== 'string') {
    throw new Error('INVALID_VAULT');
  }
  const account = accountFromSecret(kind, secret);
  if (account.address.toLowerCase() !== (p.address as string).toLowerCase()) {
    throw new Error('INVALID_VAULT');
  }
  return {
    address: account.address, kind, secret,
    origin: p.origin === 'mobile' ? 'mobile' : 'web',
    createdAt: Number(p.createdAt) || Date.now(),
  };
}

async function uploadWalletVault(token: string, sub: string, vault: WalletVault): Promise<void> {
  const blob = await encryptSecret(
    JSON.stringify({ kind: vault.kind, secret: vault.secret }), vaultPassword(sub));
  const payload = JSON.stringify({
    app: 'luminasouls-dex', type: 'wallet-vault', version: 1,
    address: vault.address, origin: vault.origin, createdAt: vault.createdAt, blob,
  });
  const existing = await findVaultFile(token);
  const boundary = 'lsaix-vault-boundary';
  const metadata = existing ? { name: FILE_NAME } : { name: FILE_NAME, parents: ['appDataFolder'] };
  const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}`
    + `\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n${payload}\r\n--${boundary}--`;
  const r = await fetch(existing ? `${UPLOAD}/files/${existing.id}?uploadType=multipart`
    : `${UPLOAD}/files?uploadType=multipart`, {
    method: existing ? 'PATCH' : 'POST',
    headers: { ...headers(token), 'Content-Type': `multipart/related; boundary=${boundary}` },
    body,
  });
  if (!r.ok) throw new Error(`DRIVE_UPLOAD_${r.status}`);
}

/**
 * Open the unified wallet in the app. An existing vault (web or mobile
 * origin) is canonical and replaces any divergent local-only wallet, so
 * the app shows the website's address, streak and badges. With no vault
 * yet, this device's wallet (existing or freshly created) is uploaded.
 */
export async function openUnifiedWallet(sub: string, token: string): Promise<ProvisionedWallet> {
  const vault = await downloadWalletVault(token, sub);
  if (vault) {
    const local = await readGoogleWallet(sub);
    if (local && local.account.address.toLowerCase() === vault.address.toLowerCase()) return local;
    return saveGoogleWalletSecret(sub, vault.kind, vault.secret);
  }
  const local = await provisionGoogleWallet(sub);
  await uploadWalletVault(token, sub, {
    address: local.account.address, kind: local.meta.kind, secret: local.secret,
    origin: 'mobile', createdAt: local.meta.createdAt,
  });
  return local;
}
