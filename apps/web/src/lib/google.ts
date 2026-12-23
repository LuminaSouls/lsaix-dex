/**
 * Sign in with Google (web) — profile/session convenience ONLY.
 * Trading/staking/presale are signed by the automatic in-browser wallet;
 * this app never asks for a seed/private key. Google Identity Services
 * (accounts.google.com/gsi/client) issues an ID token decoded client-side
 * for profile display (name/email/picture). NOTE: client-side decode is
 * display-only — a future backend must verify the ID token signature/aud
 * server-side before trusting `sub` (event-ready design: store
 * (sub, email, address, message, signature, linkedAt), emit WalletLinked).
 * Access tokens (Drive scope, requested incrementally) are memory-only;
 * only the non-secret profile + wallet links persist in localStorage.
 */
import type { Address } from 'viem';

export const GOOGLE_CLIENT_ID = (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined)
  || '940494595333-pnilf9qk3jnd5dj0163dko12morvsv6i.apps.googleusercontent.com'; // public ID, project luminasouls-dex
export const googleConfigured = (): boolean => !!GOOGLE_CLIENT_ID;
export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.appdata';

export interface GoogleProfile {
  sub: string; name: string; email: string; picture: string; expiresAt: number;
}
export interface WalletLink {
  sub: string; email: string; address: Address;
  message: string; signature: string; linkedAt: number;
}
const PROFILE_KEY = 'lsaix.googleProfile.v1';
const LINKS_KEY = 'lsaix.googleLinks.v1';

let accessToken: string | null = null;
let accessTokenExpiresAt = 0;
/** Email the cached Drive token was verified to belong to. A token for a
 *  DIFFERENT Google account than the signed-in profile must never be
 *  used for the wallet vault: that forks one person into two wallets
 *  (web vault in account B's Drive, app vault in account A's). */
let accessTokenEmail: string | null = null;
let driveAttempted = false;
/** Bumped on sign-out so a late GIS callback cannot resurrect a token. */
let driveGeneration = 0;
/** Allow a fresh interactive Drive consent after a new sign-in. */
export const resetDriveAttempt = (): void => { driveAttempted = false; };
export const getDriveToken = (expectedEmail?: string): string | null => {
  // 30s safety margin: a token expiring mid-sync must not fail the sync.
  if (!accessToken || Date.now() >= accessTokenExpiresAt - 30_000) return null;
  if (expectedEmail && accessTokenEmail !== expectedEmail.trim().toLowerCase()) return null;
  return accessToken;
};
const clearDriveToken = (): void => {
  accessToken = null; accessTokenExpiresAt = 0; accessTokenEmail = null;
};

interface GisId {
  initialize: (cfg: Record<string, unknown>) => void;
  prompt: (cb?: (n: { isNotDisplayed: () => boolean; isSkippedMoment: () => boolean }) => void) => void;
  renderButton: (el: HTMLElement, cfg: Record<string, unknown>) => void;
  disableAutoSelect: () => void;
}
interface GisOauth2 {
  initTokenClient: (cfg: Record<string, unknown>) => { requestAccessToken: (o?: object) => void };
  revoke: (token: string, cb?: () => void) => void;
}
declare global {
  interface Window { google?: { accounts: { id: GisId; oauth2: GisOauth2 } }; }
}

let gisPromise: Promise<void> | null = null;
export function loadGis(): Promise<void> {
  if (window.google?.accounts) return Promise.resolve();
  gisPromise ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true; s.defer = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('GOOGLE_SCRIPT_FAILED'));
    document.head.appendChild(s);
  });
  return gisPromise;
}

const decodeJwtPayload = (jwt: string): Record<string, unknown> => {
  const part = jwt.split('.')[1] ?? '';
  const b64 = part.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, '='));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
};

export function loadGoogleProfile(): GoogleProfile | null {
  try {
    const raw = localStorage.getItem(PROFILE_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as GoogleProfile;
    return p.sub && typeof p.email === 'string' ? p : null;
  } catch { return null; }
}
export function loadWalletLinks(): WalletLink[] {
  try {
    const arr = JSON.parse(localStorage.getItem(LINKS_KEY) ?? '[]') as WalletLink[];
    return Array.isArray(arr) ? arr.filter((l) => l?.sub && /^0x[0-9a-fA-F]{40}$/.test(l.address)) : [];
  } catch { return []; }
}
export const saveWalletLinks = (links: WalletLink[]): void =>
  localStorage.setItem(LINKS_KEY, JSON.stringify(links));
export const linkMessage = (p: GoogleProfile, a: Address): string =>
  `LuminaSouls DEX: link wallet ${a} to Google account ${p.email} (sub ${p.sub}). `
  + 'This signature only proves wallet ownership for profile linking; it moves no funds.';
export const unlinkMessage = (p: GoogleProfile, a: Address): string =>
  `LuminaSouls DEX: unlink wallet ${a} from Google account ${p.email} (sub ${p.sub}).`;

/** Render the official GIS button into `el`; resolves via callback. */
const googleButtonRenderSeq = new WeakMap<HTMLElement, number>();
export async function renderGoogleButton(
  el: HTMLElement, onProfile: (p: GoogleProfile) => void, onError: (e: Error) => void, locale?: string,
): Promise<void> {
  if (!googleConfigured()) throw new Error('GOOGLE_SETUP_NEEDED');
  // A language switch can start a second render while GIS is still loading.
  // Only the newest render for this element may paint; otherwise a stale
  // Arabic button can land after the current-language one.
  const seq = (googleButtonRenderSeq.get(el) ?? 0) + 1;
  googleButtonRenderSeq.set(el, seq);
  el.replaceChildren();
  await loadGis();
  if (googleButtonRenderSeq.get(el) !== seq || !el.isConnected) return;
  window.google!.accounts.id.initialize({
    client_id: GOOGLE_CLIENT_ID,
    callback: (resp: { credential?: string }) => {
      try {
        if (!resp.credential) throw new Error('GOOGLE_NO_CREDENTIAL');
        const c = decodeJwtPayload(resp.credential);
        const prof: GoogleProfile = {
          sub: String(c.sub ?? ''), name: String(c.name ?? ''), email: String(c.email ?? ''),
          picture: String(c.picture ?? ''), expiresAt: Number(c.exp ?? 0) * 1000,
        };
        if (!prof.sub) throw new Error('GOOGLE_NO_SUB');
        localStorage.setItem(PROFILE_KEY, JSON.stringify(prof));
        onProfile(prof);
      } catch (e) { onError(e instanceof Error ? e : new Error('GOOGLE_FAILED')); }
    },
  });
  // Clear any previously rendered button first: re-rendering on a language
  // change otherwise stacks the old-language (e.g. Arabic) button next to
  // the new one. Outline theme keeps the official multicolor G logo.
  el.replaceChildren();
  // Always pass an explicit locale: omitting it lets GIS fall back to the
  // Google account / browser language, which flipped the button to Arabic
  // inside an English UI.
  const gisLocale = locale === 'zh' ? 'zh-CN' : locale === 'pt' ? 'pt-BR' : (locale || 'en');
  window.google!.accounts.id.renderButton(el, {
    theme: 'outline', size: 'large', shape: 'pill', text: 'continue_with',
    logo_alignment: 'left', width: Math.max(240, Math.min(400, el.clientWidth || 360)),
    locale: gisLocale,
  });
}

export function googleSignOut(): void {
  driveGeneration += 1;
  clearDriveToken();
  localStorage.removeItem(PROFILE_KEY);
  window.google?.accounts.id.disableAutoSelect();
}

/**
 * Drive consent for the unified wallet vault (and cloud backup).
 * Single-flight: concurrent callers share one GIS request instead of
 * racing popups/tokens. A silent attempt that fails does not block a
 * later interactive caller, which retries with consent UI.
 */
let driveFlight: { silent: boolean; promise: Promise<string> } | null = null;
export async function ensureDriveAccess(silent = false, expectedEmail?: string): Promise<string> {
  const hint = expectedEmail?.trim().toLowerCase() || undefined;
  const existing = getDriveToken(hint);
  if (existing) return existing;
  if (driveFlight) {
    try { return await driveFlight.promise; } catch (e) {
      if (silent || !driveFlight?.silent) throw e;
      // Silent attempt failed; fall through to an interactive request.
    }
  }
  // Restored sessions try once silently; never nag with popups on load.
  if (silent && driveAttempted) throw new Error('GOOGLE_DRIVE_SCOPE_DENIED');
  driveAttempted = true;
  if (!googleConfigured()) throw new Error('GOOGLE_SETUP_NEEDED');
  const generation = driveGeneration;
  const promise = (async (): Promise<string> => {
    await loadGis();
    return new Promise<string>((resolve, reject) => {
      const client = window.google!.accounts.oauth2.initTokenClient({
        client_id: GOOGLE_CLIENT_ID,
        scope: DRIVE_SCOPE,
        // Bind the Drive token to the SAME account as the ID-token
        // profile. Without a hint GIS may silently grant a token for
        // another signed-in Google account, putting the wallet vault
        // in that account's Drive and forking the user's address.
        ...(hint ? { hint } : {}),
        callback: (resp: { access_token?: string; expires_in?: number; error?: string; scope?: string }) => {
          if (generation !== driveGeneration) { reject(new Error('GOOGLE_CANCELLED')); return; }
          if (!resp.access_token) { reject(new Error(resp.error ?? 'GOOGLE_DRIVE_SCOPE_DENIED')); return; }
          // The vault is unusable without the Drive scope; never treat a
          // scopeless token as consent and fall back to a local wallet.
          if (resp.scope && !resp.scope.split(' ').includes(DRIVE_SCOPE)) {
            reject(new Error('GOOGLE_DRIVE_SCOPE_DENIED')); return;
          }
          const tok = resp.access_token;
          const verify = async (): Promise<string> => {
            if (!hint) { accessTokenEmail = null; return tok; }
            // Prove the token belongs to the signed-in account before
            // it touches the vault; a mismatch must fail loudly, never
            // create/open a wallet in another account's Drive.
            const r = await fetch(
              'https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)',
              { headers: { Authorization: `Bearer ${tok}` } });
            if (!r.ok) throw new Error('GOOGLE_ACCOUNT_MISMATCH');
            const j = await r.json() as { user?: { emailAddress?: string } };
            if ((j.user?.emailAddress ?? '').trim().toLowerCase() !== hint) {
              throw new Error('GOOGLE_ACCOUNT_MISMATCH');
            }
            accessTokenEmail = hint;
            return tok;
          };
          verify().then((t) => {
            accessToken = t;
            accessTokenExpiresAt = Date.now() + (resp.expires_in ?? 3600) * 1000;
            resolve(t);
          }).catch((e: Error) => { clearDriveToken(); reject(e); });
        },
        error_callback: () => reject(new Error('GOOGLE_CANCELLED')),
      });
      client.requestAccessToken(silent ? { prompt: '', ...(hint ? { hint } : {}) } : (hint ? { hint } : undefined));
    });
  })();
  driveFlight = { silent, promise };
  try { return await promise; } finally {
    if (driveFlight?.promise === promise) driveFlight = null;
  }
}

/* ---- Encrypted cloud backup (web): links/profile only, NEVER a seed ----
 * Web has no embedded wallet and must never ask for a recovery phrase.
 * The mobile app backs up the seed itself (encrypted on-device). Here the
 * same Drive appDataFolder holds a password-encrypted JSON of wallet-link
 * records (PBKDF2-HMAC-SHA256 210k + AES-256-GCM via WebCrypto), so links
 * can be restored on a new browser. Google cannot decrypt it. */
const FILE_NAME = 'lsaix-web-links-backup.json';
const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const b64 = (b: Uint8Array): string => btoa(String.fromCharCode(...b));
const unb64 = (s: string): Uint8Array => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function deriveKey(password: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
export async function encryptLinksBackup(links: WalletLink[], password: string): Promise<string> {
  if (password.length < 8) throw new Error('BACKUP_PASSWORD_TOO_SHORT');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt, 210_000);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce as BufferSource }, key,
    new TextEncoder().encode(JSON.stringify({ links })));
  return JSON.stringify({
    app: 'luminasouls-dex', type: 'encrypted-links-backup',
    blob: { v: 1, kdf: 'pbkdf2-sha256', iterations: 210_000, salt: b64(salt), nonce: b64(nonce), ciphertext: b64(new Uint8Array(ct)) },
  });
}
export async function decryptLinksBackup(json: string, password: string): Promise<WalletLink[]> {
  const parsed = JSON.parse(json) as { blob?: { iterations: number; salt: string; nonce: string; ciphertext: string } };
  const blob = parsed.blob;
  if (!blob || blob.iterations < 100_000 || blob.iterations > 2_000_000) throw new Error('INVALID_BACKUP');
  const key = await deriveKey(password, unb64(blob.salt), blob.iterations);
  const pt = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: unb64(blob.nonce) as BufferSource }, key, unb64(blob.ciphertext) as BufferSource);
  const out = JSON.parse(new TextDecoder().decode(pt)) as { links: WalletLink[] };
  return Array.isArray(out.links) ? out.links : [];
}
async function findFile(token: string): Promise<{ id: string } | null> {
  const q = encodeURIComponent(`name='${FILE_NAME}' and trashed=false`);
  const r = await fetch(`${API}/files?spaces=appDataFolder&q=${q}&fields=files(id)`,
    { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) throw new Error(`DRIVE_LIST_${r.status}`);
  const j = await r.json() as { files?: { id: string }[] };
  return j.files?.[0] ?? null;
}
export async function uploadLinksBackup(token: string, payload: string): Promise<void> {
  const existing = await findFile(token);
  const boundary = 'lsaix-links-boundary';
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
export async function downloadLinksBackup(token: string): Promise<string | null> {
  const f = await findFile(token);
  if (!f) return null;
  const r = await fetch(`${API}/files/${f.id}?alt=media`, { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) throw new Error(`DRIVE_DOWNLOAD_${r.status}`);
  return r.text();
}
export async function deleteLinksBackup(token: string): Promise<boolean> {
  const f = await findFile(token);
  if (!f) return false;
  const r = await fetch(`${API}/files/${f.id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok && r.status !== 404) throw new Error(`DRIVE_DELETE_${r.status}`);
  return true;
}
