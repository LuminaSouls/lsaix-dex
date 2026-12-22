export interface PlatformSettings {
  referralReferrerPoints: number; referralInviteePoints: number;
  nftMintDate: string; nftMintPrice: string; nftOpenSeaUrl: string; nftAnnouncement: string;
  launchAnnouncement: string; launchMinLiquidityBps: number; launchMaxLockDays: number;
  announcement: string;
  /** internal: referral-points default migrated 100 -> 20 */
  referralPointsMigrated?: boolean;
}
export const DEFAULT_SETTINGS: PlatformSettings = {
  referralReferrerPoints: 20, referralInviteePoints: 50,
  nftMintDate: '', nftMintPrice: '',
  nftOpenSeaUrl: 'https://opensea.io/collection/lumina-souls-283552440/overview',
  nftAnnouncement: '', launchAnnouncement: '',
  launchMinLiquidityBps: 5000, launchMaxLockDays: 365, announcement: '',
};
const KEY = 'lsaix.platformSettings.v1';
export function loadSettings(): PlatformSettings {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<PlatformSettings>;
    const merged = { ...DEFAULT_SETTINGS, ...raw };
    // One-time migration: old default was 100 pts/referral, now 20.
    if (!raw.referralPointsMigrated && raw.referralReferrerPoints === 100) {
      merged.referralReferrerPoints = 20;
    }
    merged.referralPointsMigrated = true;
    return merged;
  } catch { return DEFAULT_SETTINGS; }
}
export function saveSettings(s: PlatformSettings): void {
  try { localStorage.setItem(KEY, JSON.stringify({ ...s, referralPointsMigrated: true })); } catch { /* ignore */ }
}
