/**
 * Sign in with Google (mobile) — profile/session convenience ONLY.
 * Trading/staking/presale always require a wallet signature; Google never
 * holds keys. OAuth 2.0 authorization-code flow with PKCE via
 * expo-auth-session + expo-web-browser (system browser, no WebView).
 *
 * Tokens: the access token lives in memory only (module state below) and is
 * never persisted. Only the non-secret profile (sub/name/email/picture) and
 * wallet-link records (address + signature) are stored locally.
 * The Drive appData scope is requested incrementally, only when the user
 * enables encrypted cloud backup.
 *
 * Server/event-ready design: a future backend can verify the ID token
 * (aud = client ID, iss = accounts.google.com), then store
 * (sub, email, address, linkMessage, linkSignature, linkedAt) — the same
 * shape kept locally in `WalletLink` — and emit WalletLinked/Unlinked events.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as AuthSession from 'expo-auth-session';
import * as Google from 'expo-auth-session/providers/google';
import * as WebBrowser from 'expo-web-browser';
import Constants from 'expo-constants';
import type { Address } from 'viem';

WebBrowser.maybeCompleteAuthSession();

/* This is a browser OAuth flow (expo-auth-session + system browser), so it
 * must use the *web* OAuth client on EVERY platform. Passing the Android/iOS
 * native client IDs here makes Google reject the request with
 * `invalid_client: OAuth client not found` — those clients are not valid for
 * this browser flow/redirect. The android/ios client IDs from app.json
 * `extra` are therefore intentionally NOT read or used anywhere in this file.
 *
 * The web client ID comes from app.json `extra.googleWebClientId` (or an
 * EXPO_PUBLIC_GOOGLE_CLIENT_ID override), falling back to the known-good web
 * client below so a stripped `extra` can never silently break sign-in.
 * Client IDs are public identifiers, not secrets. */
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

const discovery: AuthSession.DiscoveryDocument = {
  authorizationEndpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
  tokenEndpoint: 'https://oauth2.googleapis.com/token',
  revocationEndpoint: 'https://oauth2.googleapis.com/revoke',
  userInfoEndpoint: 'https://openidconnect.googleapis.com/v1/userinfo',
};
export const googleRedirectUri = (): string =>
  AuthSession.makeRedirectUri({ scheme: 'xyz.luminasouls.dex', path: 'oauthredirect' });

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
export const getAccessToken = (scope?: string): string | null =>
  accessToken && Date.now() < accessTokenExpiresAt
  && (!scope || accessTokenScopes.includes(scope)) ? accessToken : null;

const decodeJwtPayload = (jwt: string): Record<string, unknown> => {
  const part = jwt.split('.')[1] ?? '';
  const b64 = part.replace(/-/g, '+').replace(/_/g, '/');
  const json = decodeURIComponent(
    atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, '='))
      .split('').map((c) => `%${c.charCodeAt(0).toString(16).padStart(2, '0')}`).join(''),
  );
  return JSON.parse(json) as Record<string, unknown>;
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

interface Pending { resolve: (p: GoogleProfile) => void; reject: (e: Error) => void; }

/**
 * Hook used once by AppProvider. Two auth requests: basic sign-in
 * (openid/profile/email) and incremental Drive backup scope.
 * When no client ID is configured the requests are inert and signIn()
 * throws GOOGLE_SETUP_NEEDED — never a fake login.
 */
export function useGoogleAuth() {
  const [profile, setProfile] = useState<GoogleProfile | null>(null);
  const pending = useRef<Pending | null>(null);
  const clientId = GOOGLE_CLIENT_ID;
  const redirectUri = googleRedirectUri();
  const base = { clientId, redirectUri, responseType: AuthSession.ResponseType.Code, usePKCE: true };
  /* No androidClientId/iosClientId: expo-auth-session's Google provider picks
   * config[Platform.select({ ios: 'iosClientId', android: 'androidClientId',
   * default: 'webClientId' })] ?? config.clientId, so omitting the native IDs
   * and passing the web client as both `clientId` and `webClientId` makes
   * every platform send the web client ID in the browser OAuth request. */
  const [reqBasic, resBasic, promptBasic] = Google.useIdTokenAuthRequest({
    clientId: GOOGLE_CLIENT_ID,
    webClientId: GOOGLE_CLIENT_ID,
    scopes: ['openid', 'profile', 'email'],
    selectAccount: true,
  });
  const [reqDrive, resDrive, promptDrive] = AuthSession.useAuthRequest(
    { ...base, scopes: ['openid', 'email', DRIVE_SCOPE] }, discovery);

  useEffect(() => { void loadGoogleProfile().then(setProfile); }, []);

  const finish = useCallback(async (
    res: AuthSession.AuthSessionResult | null, req: AuthSession.AuthRequest | null,
  ) => {
    if (!res || !pending.current) return;
    const p = pending.current; pending.current = null;
    try {
      if (res.type !== 'success') throw new Error('GOOGLE_CANCELLED');
      if (res.params.id_token) {
        const c = decodeJwtPayload(res.params.id_token);
        const prof: GoogleProfile = {
          sub: String(c.sub ?? ''), name: String(c.name ?? ''), email: String(c.email ?? ''),
          picture: String(c.picture ?? ''), expiresAt: Number(c.exp ?? 0) * 1000,
        };
        if (!prof.sub || !prof.email) throw new Error('GOOGLE_NO_SUB');
        await AsyncStorage.setItem(PROFILE_KEY, JSON.stringify(prof));
        setProfile(prof);
        p.resolve(prof);
        return;
      }
      if (!res.params.code) throw new Error('GOOGLE_CANCELLED');
      const tok = await AuthSession.exchangeCodeAsync({
        clientId: GOOGLE_CLIENT_ID, code: res.params.code, redirectUri,
        extraParams: req?.codeVerifier ? { code_verifier: req.codeVerifier } : undefined,
      }, discovery);
      accessToken = tok.accessToken;
      accessTokenScopes = (tok.scope ?? '').split(' ').filter(Boolean);
      accessTokenExpiresAt = Date.now() + (tok.expiresIn ?? 3600) * 1000;
      let prof: GoogleProfile;
      if (tok.idToken) {
        const c = decodeJwtPayload(tok.idToken);
        prof = {
          sub: String(c.sub ?? ''), name: String(c.name ?? ''), email: String(c.email ?? ''),
          picture: String(c.picture ?? ''), expiresAt: Number(c.exp ?? 0) * 1000,
        };
      } else {
        const r = await fetch(discovery.userInfoEndpoint!, {
          headers: { Authorization: `Bearer ${tok.accessToken}` },
        });
        if (!r.ok) throw new Error('GOOGLE_USERINFO_FAILED');
        const u = await r.json() as Record<string, unknown>;
        prof = {
          sub: String(u.sub ?? ''), name: String(u.name ?? ''), email: String(u.email ?? ''),
          picture: String(u.picture ?? ''), expiresAt: accessTokenExpiresAt,
        };
      }
      if (!prof.sub) throw new Error('GOOGLE_NO_SUB');
      await AsyncStorage.setItem(PROFILE_KEY, JSON.stringify(prof));
      setProfile(prof);
      p.resolve(prof);
    } catch (e) { p.reject(e instanceof Error ? e : new Error('GOOGLE_FAILED')); }
  }, [redirectUri]);

  useEffect(() => { void finish(resBasic, reqBasic); }, [resBasic, reqBasic, finish]);
  useEffect(() => { void finish(resDrive, reqDrive); }, [resDrive, reqDrive, finish]);

  const start = useCallback(async (drive: boolean): Promise<GoogleProfile> => {
    if (!googleConfigured()) throw new Error('GOOGLE_SETUP_NEEDED');
    return new Promise<GoogleProfile>((resolve, reject) => {
      pending.current = { resolve, reject };
      (drive ? promptDrive() : promptBasic()).catch((e: unknown) => {
        pending.current = null;
        reject(e instanceof Error ? e : new Error('GOOGLE_FAILED'));
      });
    });
  }, [promptBasic, promptDrive]);

  const signIn = useCallback(() => start(false), [start]);
  /** Incremental consent: only called when enabling cloud backup/restore. */
  const ensureDriveAccess = useCallback(async (): Promise<string> => {
    const existing = getAccessToken(DRIVE_SCOPE);
    if (existing) return existing;
    await start(true);
    const tok = getAccessToken(DRIVE_SCOPE);
    if (!tok) throw new Error('GOOGLE_DRIVE_SCOPE_DENIED');
    return tok;
  }, [start]);
  const signOut = useCallback(async () => {
    const tok = accessToken;
    accessToken = null; accessTokenScopes = []; accessTokenExpiresAt = 0;
    setProfile(null);
    await AsyncStorage.removeItem(PROFILE_KEY);
    if (tok) {
      await AuthSession.revokeAsync({ token: tok }, discovery).catch(() => undefined);
    }
  }, []);
  return { profile, signIn, signOut, ensureDriveAccess, configured: googleConfigured() };
}
