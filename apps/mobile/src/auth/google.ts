/**
 * Sign in with Google (mobile) — profile/session convenience ONLY.
 * Trading/staking/presale always require a wallet signature; Google never
 * holds keys.
 *
 * Why this flow (verified live against Google on 2026-12-23):
 * - The Android OAuth clients previously configured in app.json
 *   (…-f8nk6k9l… and …-avr6l7p8…) DO NOT EXIST in Google Cloud: Google
 *   answers `401 invalid_client: The OAuth client was not found`.
 * - The web OAuth client (…-pnilf9qk…) exists and works on the website,
 *   but Google rejects custom-scheme redirect URIs for WEB clients:
 *   `400 invalid_request: Custom scheme URIs are not allowed for 'WEB'
 *   client type`.
 * So mobile uses the web client with an HTTPS redirect on the project
 * domain: https://dex.luminasouls.xyz/oauth2redirect.html
 * (static bridge page at the repo root, `oauth2redirect.html`). Google
 * redirects there, and the page immediately forwards the result into the
 * app via a package-qualified Android intent
 * (scheme xyz.luminasouls.dex, package xyz.luminasouls.dex), which
 * expo-web-browser's Android auth-session polyfill captures through the
 * Linking 'url' event. A visible fallback button covers browsers that
 * block automatic intent navigation.
 *
 * REQUIRED Google Cloud setup (one-time): in project luminasouls-dex,
 * open the WEB OAuth client and add exactly this Authorized redirect URI:
 *   https://dex.luminasouls.xyz/oauth2redirect.html
 * Until then Google answers `redirect_uri_mismatch` (verified live).
 *
 * Response types: basic sign-in requests `id_token` only (no code
 * exchange, so no client secret is ever needed or embedded — a web
 * client's code exchange would require its secret, which must never ship
 * in a public app/repo). The incremental Drive-backup consent requests
 * `token id_token` so it also receives a short-lived access token.
 * Every response is checked: `state` must match the request, and the ID
 * token's `iss`, `aud`, `exp` and `nonce` are validated before use.
 *
 * Tokens: the access token lives in memory only and is never persisted.
 * Only the non-secret profile (sub/name/email/picture) and wallet-link
 * records (address + signature) are stored locally.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import * as WebBrowser from 'expo-web-browser';
import Constants from 'expo-constants';
import type { Address } from 'viem';

WebBrowser.maybeCompleteAuthSession();

const extra = (Constants.expoConfig?.extra ?? {}) as Record<string, string | undefined>;
const clean = (v?: string): string => (v && !v.startsWith('REPLACE') ? v : '');
const GOOGLE_WEB_CLIENT_ID_FALLBACK =
  '940494595333-pnilf9qk3jnd5dj0163dko12morvsv6i.apps.googleusercontent.com';
export const GOOGLE_CLIENT_ID =
  process.env.EXPO_PUBLIC_GOOGLE_CLIENT_ID
  || clean(extra.googleWebClientId)
  || GOOGLE_WEB_CLIENT_ID_FALLBACK;
export const googleConfigured = (): boolean => !!GOOGLE_CLIENT_ID;
export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.appdata';

/** HTTPS redirect registered on the web OAuth client (see header). */
export const GOOGLE_REDIRECT_URI = 'https://dex.luminasouls.xyz/oauth2redirect.html';
/** Deep link the bridge page forwards to; captured by the auth session. */
export const GOOGLE_APP_RETURN_URL = 'xyz.luminasouls.dex://oauthredirect';
export const googleRedirectUri = (): string => GOOGLE_REDIRECT_URI;

const AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const REVOKE_ENDPOINT = 'https://oauth2.googleapis.com/revoke';

export interface GoogleProfile {
  sub: string; name: string; email: string; picture: string; expiresAt: number;
}
export interface WalletLink {
  sub: string; email: string; address: Address;
  message: string; signature: string; linkedAt: number;
}
const PROFILE_KEY = 'lsaix.googleProfile.v1';
const LINKS_KEY = 'lsaix.googleLinks.v1';

/** Memory-only access token (never persisted). */
let accessToken: string | null = null;
let accessTokenScopes: string[] = [];
let accessTokenExpiresAt = 0;
/** Sub the cached token was issued for (same authorize round-trip as the
 *  ID token). A token for another account must never open the vault. */
let accessTokenSub: string | null = null;
export const getAccessToken = (scope?: string, sub?: string): string | null =>
  // 30s safety margin: a token expiring mid-sync must not fail the sync.
  accessToken && Date.now() < accessTokenExpiresAt - 30_000
  && (!scope || accessTokenScopes.includes(scope))
  && (!sub || accessTokenSub === sub) ? accessToken : null;

const decodeJwtPayload = (jwt: string): Record<string, unknown> => {
  const part = jwt.split('.')[1] ?? '';
  const b64 = part.replace(/-/g, '+').replace(/_/g, '/');
  const json = decodeURIComponent(
    atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, '='))
      .split('').map((c) => `%${c.charCodeAt(0).toString(16).padStart(2, '0')}`).join(''),
  );
  return JSON.parse(json) as Record<string, unknown>;
};

/** Parse query + fragment params from the deep link returned to the app. */
const parseReturnParams = (url: string): Record<string, string> => {
  const params: Record<string, string> = {};
  const collect = (s: string) => {
    new URLSearchParams(s.replace(/^[?#]/, '')).forEach((v, k) => { params[k] = v; });
  };
  const hashAt = url.indexOf('#');
  const queryAt = url.indexOf('?');
  if (queryAt >= 0) collect(url.slice(queryAt + 1, hashAt > queryAt ? hashAt : undefined));
  if (hashAt >= 0) collect(url.slice(hashAt + 1));
  return params;
};

export async function loadGoogleProfile(): Promise<GoogleProfile | null> {
  try {
    const raw = await AsyncStorage.getItem(PROFILE_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as GoogleProfile;
    if (!p.sub || typeof p.email !== 'string') return null;
    return p;
  } catch { return null; }
}
export async function loadWalletLinks(): Promise<WalletLink[]> {
  try {
    const raw = await AsyncStorage.getItem(LINKS_KEY);
    const arr = raw ? JSON.parse(raw) as WalletLink[] : [];
    return Array.isArray(arr) ? arr.filter((l) => l && l.sub && /^0x[0-9a-fA-F]{40}$/.test(l.address)) : [];
  } catch { return []; }
}
export async function saveWalletLinks(links: WalletLink[]): Promise<void> {
  await AsyncStorage.setItem(LINKS_KEY, JSON.stringify(links));
}
export const linkMessage = (profile: GoogleProfile, address: Address): string =>
  `LuminaSouls DEX: link wallet ${address} to Google account ${profile.email} (sub ${profile.sub}). `
  + 'This signature only proves wallet ownership for profile linking; it moves no funds.';
export const unlinkMessage = (profile: GoogleProfile, address: Address): string =>
  `LuminaSouls DEX: unlink wallet ${address} from Google account ${profile.email} (sub ${profile.sub}).`;

/**
 * One Google authorization round-trip through the system browser.
 * `drive` adds the incremental Drive appData scope (access token).
 */
let authorizeFlight: Promise<GoogleProfile> | null = null;
/** Single-flight: concurrent sign-in/Drive-consent calls share one
 *  browser round-trip instead of racing profiles/tokens. */
function authorize(drive: boolean): Promise<GoogleProfile> {
  authorizeFlight ??= authorizeOnce(drive).finally(() => { authorizeFlight = null; });
  return authorizeFlight;
}
async function authorizeOnce(drive: boolean): Promise<GoogleProfile> {
  if (!googleConfigured()) throw new Error('GOOGLE_SETUP_NEEDED');
  const state = Crypto.randomUUID();
  const nonce = Crypto.randomUUID();
  const scopes = drive
    ? ['openid', 'profile', 'email', DRIVE_SCOPE]
    : ['openid', 'profile', 'email'];
  const url = `${AUTH_ENDPOINT}?${new URLSearchParams({
    client_id: GOOGLE_CLIENT_ID,
    redirect_uri: GOOGLE_REDIRECT_URI,
    response_type: drive ? 'token id_token' : 'id_token',
    scope: scopes.join(' '),
    state,
    nonce,
    prompt: 'select_account',
  }).toString()}`;
  const result = await WebBrowser.openAuthSessionAsync(url, GOOGLE_APP_RETURN_URL);
  if (result.type !== 'success' || !result.url) throw new Error('GOOGLE_CANCELLED');
  const params = parseReturnParams(result.url);
  if (params.error) throw new Error('GOOGLE_CANCELLED');
  if (params.state !== state) throw new Error('GOOGLE_STATE_MISMATCH');
  if (!params.id_token) throw new Error('GOOGLE_NO_SUB');
  const c = decodeJwtPayload(params.id_token);
  const iss = String(c.iss ?? '');
  if (iss !== 'https://accounts.google.com' && iss !== 'accounts.google.com') {
    throw new Error('GOOGLE_BAD_ISSUER');
  }
  if (String(c.aud ?? '') !== GOOGLE_CLIENT_ID) throw new Error('GOOGLE_BAD_AUDIENCE');
  if (String(c.nonce ?? '') !== nonce) throw new Error('GOOGLE_BAD_NONCE');
  const expiresAt = Number(c.exp ?? 0) * 1000;
  if (!expiresAt || expiresAt <= Date.now()) throw new Error('GOOGLE_TOKEN_EXPIRED');
  const prof: GoogleProfile = {
    sub: String(c.sub ?? ''), name: String(c.name ?? ''), email: String(c.email ?? ''),
    picture: String(c.picture ?? ''), expiresAt,
  };
  if (!prof.sub || !prof.email) throw new Error('GOOGLE_NO_SUB');
  const grantedScopes = (params.scope ?? '').split(' ').filter(Boolean);
  if (drive && (!params.access_token
    || (grantedScopes.length > 0 && !grantedScopes.includes(DRIVE_SCOPE)))) {
    // The unified wallet vault is unusable without Drive access; fail
    // the sign-in clearly instead of persisting a profile whose wallet
    // would have to fall back to an unsynced local one.
    throw new Error('GOOGLE_DRIVE_SCOPE_DENIED');
  }
  if (params.access_token) {
    accessToken = params.access_token;
    accessTokenSub = prof.sub;
    accessTokenScopes = grantedScopes.length > 0 ? grantedScopes : scopes;
    accessTokenExpiresAt = Date.now() + (Number(params.expires_in ?? 3600) || 3600) * 1000;
  }
  await AsyncStorage.setItem(PROFILE_KEY, JSON.stringify(prof));
  return prof;
}

/**
 * Hook used once by AppProvider. Basic sign-in (openid/profile/email)
 * and incremental Drive backup scope. Never a fake login: failures
 * throw and the UI shows a localized error.
 */
export function useGoogleAuth() {
  const [profile, setProfile] = useState<GoogleProfile | null>(null);
  // Incremented on every FRESH authorization (sign-in or Drive consent),
  // never for a restored profile. AppContext keys its wallet sync on
  // this, so signing in again with the SAME account re-syncs the vault
  // instead of being swallowed by a same-sub check.
  const [freshAuthNonce, setFreshAuthNonce] = useState(0);
  const authGenRef = useRef(0);

  useEffect(() => { void loadGoogleProfile().then(setProfile); }, []);

  const freshAuthorize = useCallback(async (): Promise<GoogleProfile> => {
    const gen = authGenRef.current;
    let prof = await authorize(true);
    // A sign-out that raced this authorization clears the token; if a
    // new sign-in shared that flight, run one fresh round-trip rather
    // than returning a profile with no Drive token.
    if (gen === authGenRef.current && !getAccessToken(DRIVE_SCOPE)) {
      prof = await authorize(true);
    }
    if (gen !== authGenRef.current) {
      // Signed out while the browser round-trip was in flight: do not
      // resurrect the session/profile/token.
      accessToken = null; accessTokenScopes = []; accessTokenExpiresAt = 0; accessTokenSub = null;
      await AsyncStorage.removeItem(PROFILE_KEY);
      throw new Error('GOOGLE_CANCELLED');
    }
    setProfile(prof);
    setFreshAuthNonce((n) => n + 1);
    return prof;
  }, []);
  const signIn = useCallback(async (): Promise<GoogleProfile> => {
    // Drive appData scope rides along: it carries the unified wallet
    // vault so the same Google account opens the same wallet as web.
    return freshAuthorize();
  }, [freshAuthorize]);
  /** Incremental consent: only called when enabling cloud backup/restore. */
  const ensureDriveAccess = useCallback(async (): Promise<string> => {
    const existing = getAccessToken(DRIVE_SCOPE);
    if (existing) return existing;
    await freshAuthorize();
    const tok = getAccessToken(DRIVE_SCOPE);
    if (!tok) throw new Error('GOOGLE_DRIVE_SCOPE_DENIED');
    return tok;
  }, [freshAuthorize]);
  const signOut = useCallback(async () => {
    authGenRef.current += 1;
    const tok = accessToken;
    accessToken = null; accessTokenScopes = []; accessTokenExpiresAt = 0; accessTokenSub = null;
    setProfile(null);
    await AsyncStorage.removeItem(PROFILE_KEY);
    if (tok) {
      await fetch(REVOKE_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token: tok }).toString(),
      }).catch(() => undefined);
    }
  }, []);
  return { profile, freshAuthNonce, signIn, signOut, ensureDriveAccess, configured: googleConfigured() };
}
