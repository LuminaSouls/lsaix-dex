/** Editable user profile (display name + NFT badge avatar), stored locally
 *  on this device only, keyed by account (Google sub, else wallet address)
 *  so switching accounts never leaks another account's profile. The avatar
 *  can only be chosen from soulbound badges the wallet actually owns; the
 *  resolved image URI is cached here so the drawer renders instantly. */
import { sanitizeText } from './security';


export interface UserProfile {
  displayName: string;
  avatarBadgeId: number | null;
  avatarImage: string;
}
export const EMPTY_PROFILE: UserProfile = { displayName: '', avatarBadgeId: null, avatarImage: '' };

const KEY = 'lsaix.userProfiles.v1';
type Store = Record<string, UserProfile>;

export const profileAccountKey = (sub: string | null | undefined, address: string | null | undefined): string | null =>
  sub ? `g:${sub}` : address ? `w:${address.toLowerCase()}` : null;

const clean = (v: unknown): UserProfile => {
  const o = (v ?? {}) as Partial<UserProfile>;
  const id = Number(o.avatarBadgeId);
  return {
    displayName: sanitizeText(o.displayName, 40),
    avatarBadgeId: Number.isInteger(id) && id > 0 ? id : null,
    avatarImage: typeof o.avatarImage === 'string' && o.avatarImage.length <= 300000
      && (/^badge:[a-z0-9-]{1,40}$/.test(o.avatarImage.trim())
        || /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(o.avatarImage.trim())
        || /^https:\/\/[^\s]+$/.test(o.avatarImage.trim()))
      ? o.avatarImage.trim() : '',
  };
};

const loadStore = (): Store => {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    return Object.fromEntries(Object.entries(raw).slice(0, 50).map(([k, v]) => [k, clean(v)]));
  } catch { return {}; }
};

export function loadUserProfile(accountKey: string | null): UserProfile {
  if (!accountKey) return EMPTY_PROFILE;
  return loadStore()[accountKey] ?? EMPTY_PROFILE;
}

export function saveUserProfile(accountKey: string | null, profile: UserProfile): UserProfile {
  const next = clean(profile);
  if (!accountKey) return next;
  try {
    const store = loadStore();
    if (!next.displayName && next.avatarBadgeId === null && !next.avatarImage) delete store[accountKey];
    else store[accountKey] = next;
    localStorage.setItem(KEY, JSON.stringify(store));
  } catch { /* storage full/blocked: keep in-memory value */ }
  return next;
}
