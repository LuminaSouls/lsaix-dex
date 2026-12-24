/**
 * OPTIONAL Google Drive authorization — for the encrypted wallet backup
 * ONLY. This is NOT sign-in and never gates the app: the wallet is
 * created/restored locally from its recovery phrase (see Onboarding),
 * and Drive is only touched when the user explicitly chooses to upload
 * or restore an encrypted backup in Settings / Onboarding.
 *
 * Scope is drive.appdata only (app-private folder). No profile, name or
 * email is requested or stored. The access token lives in memory only
 * and is never persisted. The backup itself is encrypted on-device with
 * a user-chosen backup password before upload (auth/driveBackup.ts), so
 * Google only ever stores ciphertext.
 *
 * Transport: the web OAuth client with the HTTPS redirect bridge on the
 * project domain (oauth2redirect.html), which forwards the result into
 * the app via the package-qualified deep link. Implicit token response;
 * `state` is verified before the token is accepted.
 */
import * as Crypto from 'expo-crypto';
import * as WebBrowser from 'expo-web-browser';
import Constants from 'expo-constants';

WebBrowser.maybeCompleteAuthSession();

const extra = (Constants.expoConfig?.extra ?? {}) as Record<string, string | undefined>;
const clean = (v?: string): string => (v && !v.startsWith('REPLACE') ? v : '');
const GOOGLE_WEB_CLIENT_ID_FALLBACK =
  '940494595333-pnilf9qk3jnd5dj0163dko12morvsv6i.apps.googleusercontent.com';
export const GOOGLE_CLIENT_ID =
  process.env.EXPO_PUBLIC_GOOGLE_CLIENT_ID
  || clean(extra.googleWebClientId)
  || GOOGLE_WEB_CLIENT_ID_FALLBACK;
export const driveBackupConfigured = (): boolean => !!GOOGLE_CLIENT_ID;
export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
export const GOOGLE_REDIRECT_URI = 'https://dex.luminasouls.xyz/oauth2redirect.html';
export const GOOGLE_APP_RETURN_URL = 'xyz.luminasouls.dex://oauthredirect';

const AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const REVOKE_ENDPOINT = 'https://oauth2.googleapis.com/revoke';

/** Memory-only access token (never persisted). */
let accessToken: string | null = null;
let accessTokenExpiresAt = 0;
export const getDriveAccessToken = (): string | null =>
  accessToken && Date.now() < accessTokenExpiresAt - 30_000 ? accessToken : null;

export async function clearDriveAccess(): Promise<void> {
  const tok = accessToken;
  accessToken = null; accessTokenExpiresAt = 0;
  if (tok) {
    await fetch(REVOKE_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: tok }).toString(),
    }).catch(() => undefined);
  }
}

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

let flight: Promise<string> | null = null;
/** Ask Google for Drive appData access (user-initiated backup action). */
export function ensureDriveAccess(): Promise<string> {
  // Never reuse a cached token: every explicit Drive action shows
  // the Google account picker (prompt=select_account below), so a
  // wrong Gmail ("no backup") can always be corrected by choosing
  // another account, and nothing restores by itself after sign-out.
  accessToken = null; accessTokenExpiresAt = 0;
  flight ??= (async () => {
    if (!driveBackupConfigured()) throw new Error('DRIVE_BACKUP_SETUP_NEEDED');
    const state = Crypto.randomUUID();
    const url = `${AUTH_ENDPOINT}?${new URLSearchParams({
      client_id: GOOGLE_CLIENT_ID,
      redirect_uri: GOOGLE_REDIRECT_URI,
      response_type: 'token',
      scope: DRIVE_SCOPE,
      state,
      prompt: 'select_account',
    }).toString()}`;
    const result = await WebBrowser.openAuthSessionAsync(url, GOOGLE_APP_RETURN_URL);
    if (result.type !== 'success' || !result.url) throw new Error('DRIVE_AUTH_CANCELLED');
    const params = parseReturnParams(result.url);
    if (params.error) throw new Error('DRIVE_AUTH_CANCELLED');
    if (params.state !== state) throw new Error('DRIVE_AUTH_STATE_MISMATCH');
    const granted = (params.scope ?? '').split(' ').filter(Boolean);
    if (!params.access_token
      || (granted.length > 0 && !granted.includes(DRIVE_SCOPE))) {
      throw new Error('DRIVE_SCOPE_DENIED');
    }
    accessToken = params.access_token;
    accessTokenExpiresAt = Date.now()
      + (Number(params.expires_in ?? 3600) || 3600) * 1000;
    return accessToken;
  })().finally(() => { flight = null; });
  return flight;
}
