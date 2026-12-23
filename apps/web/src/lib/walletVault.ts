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
 */
import { privateKeyToAccount, mnemonicToAccount, type PrivateKeyAccount } from 'viem/accounts';
import { readAutoWallet, saveAutoWalletPk, createAutoWallet } from './autowallet';

const FILE_NAME = 'lsaix-wallet-vault-v1.json';
const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const ITERATIONS = 210_000;

export type VaultSecretKind = 'mnemonic' | 'privateKey';
export interface WalletVault {
  address: string; kind: VaultSecretKind; secret: string;
  origin: 'web' | 'mobile'; createdAt: number;
}

const vaultPassword = (sub: string) => `luminasouls-dex-wallet-vault-v1:${sub}`;
const b64 = (b: Uint8Array): string => btoa(String.fromCharCode(...b));
const unb64 = (s: string): Uint8Array => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function deriveKey(password: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export function accountFromVaultSecret(kind: VaultSecretKind, secret: string): PrivateKeyAccount {
  if (kind === 'privateKey') {
    const pk = (secret.startsWith('0x') ? secret : `0x${secret}`) as `0x${string}`;
    if (!/^0x[0-9a-fA-F]{64}$/.test(pk)) throw new Error('INVALID_VAULT');
    return privateKeyToAccount(pk);
  }
  const pk = mnemonicToAccount(secret.trim().toLowerCase().replace(/\s+/g, ' ')).getHdKey().privateKey;
  if (!pk) throw new Error('INVALID_VAULT');
  return privateKeyToAccount(
    `0x${Array.from(pk).map((b) => b.toString(16).padStart(2, '0')).join('')}` as `0x${string}`);
}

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
    type?: string; address?: string; origin?: string; createdAt?: number;
    blob?: { iterations: number; salt: string; nonce: string; ciphertext: string };
  };
  if (p.type !== 'wallet-vault' || !p.blob || !/^0x[0-9a-fA-F]{40}$/.test(p.address ?? '')) {
    throw new Error('INVALID_VAULT');
  }
  const it = p.blob.iterations;
  if (!Number.isInteger(it) || it < 100_000 || it > 2_000_000) throw new Error('INVALID_VAULT');
  const key = await deriveKey(vaultPassword(sub), unb64(p.blob.salt), it);
  const pt = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: unb64(p.blob.nonce) as BufferSource }, key, unb64(p.blob.ciphertext) as BufferSource);
  const { kind, secret } = JSON.parse(new TextDecoder().decode(pt)) as { kind: VaultSecretKind; secret: string };
  if ((kind !== 'mnemonic' && kind !== 'privateKey') || typeof secret !== 'string') throw new Error('INVALID_VAULT');
  const account = accountFromVaultSecret(kind, secret);
  if (account.address.toLowerCase() !== (p.address as string).toLowerCase()) throw new Error('INVALID_VAULT');
  return {
    address: account.address, kind, secret,
    origin: p.origin === 'mobile' ? 'mobile' : 'web',
    createdAt: Number(p.createdAt) || Date.now(),
  };
}

async function findVaultFile(token: string): Promise<{ id: string } | null> {
  const q = encodeURIComponent(`name='${FILE_NAME}' and trashed=false`);
  const r = await fetch(`${API}/files?spaces=appDataFolder&q=${q}&fields=files(id)`,
    { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) throw new Error(`DRIVE_LIST_${r.status}`);
  const j = await r.json() as { files?: { id: string }[] };
  return j.files?.[0] ?? null;
}

export async function downloadWalletVault(token: string, sub: string): Promise<WalletVault | null> {
  const f = await findVaultFile(token);
  if (!f) return null;
  const r = await fetch(`${API}/files/${f.id}?alt=media`, { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) throw new Error(`DRIVE_DOWNLOAD_${r.status}`);
  return decryptVault(sub, await r.text());
}

export async function uploadWalletVault(token: string, sub: string, vault: WalletVault): Promise<void> {
  const payload = await encryptVault(sub, vault);
  const existing = await findVaultFile(token);
  const boundary = 'lsaix-vault-boundary';
  const metadata = existing ? { name: FILE_NAME } : { name: FILE_NAME, parents: ['appDataFolder'] };
  const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}`
    + `\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n${payload}\r\n--${boundary}--`;
  const r = await fetch(existing ? `${UPLOAD}/files/${existing.id}?uploadType=multipart`
    : `${UPLOAD}/files?uploadType=multipart`, {
    method: existing ? 'PATCH' : 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': `multipart/related; boundary=${boundary}` },
    body,
  });
  if (!r.ok) throw new Error(`DRIVE_UPLOAD_${r.status}`);
}

/**
 * Open the unified wallet for this Google account on web.
 * Canonical rules: an existing web-origin vault wins everywhere; a
 * mobile-origin vault is adopted unless this browser already has a
 * (pre-sync) web wallet, which then becomes canonical — the website
 * wallet the user already uses is never silently replaced by the app's.
 */
export async function openUnifiedWallet(sub: string, token: string): Promise<PrivateKeyAccount> {
  const [vault, local] = await Promise.all([downloadWalletVault(token, sub), readAutoWallet(sub)]);
  if (vault && !(vault.origin === 'mobile' && local
    && local.account.address.toLowerCase() !== vault.address.toLowerCase())) {
    const account = accountFromVaultSecret(vault.kind, vault.secret);
    const pk = vault.kind === 'privateKey'
      ? (vault.secret.startsWith('0x') ? vault.secret : `0x${vault.secret}`)
      : `0x${Array.from(mnemonicToAccount(vault.secret.trim().toLowerCase().replace(/\s+/g, ' ')).getHdKey().privateKey ?? [])
        .map((b) => b.toString(16).padStart(2, '0')).join('')}`;
    await saveAutoWalletPk(sub, pk);
    return account;
  }
  if (local) {
    await uploadWalletVault(token, sub, {
      address: local.account.address, kind: 'privateKey', secret: local.privateKey,
      origin: 'web', createdAt: Date.now(),
    });
    return local.account;
  }
  const created = await createAutoWallet(sub);
  await uploadWalletVault(token, sub, {
    address: created.account.address, kind: 'privateKey', secret: created.privateKey,
    origin: 'web', createdAt: Date.now(),
  });
  return created.account;
}
