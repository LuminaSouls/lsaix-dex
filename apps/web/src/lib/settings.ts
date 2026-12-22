export interface PlatformSettings {
  referralReferrerPoints: number; referralInviteePoints: number;
  nftMintDate: string; nftMintPrice: string; nftOpenSeaUrl: string; nftAnnouncement: string;
  launchAnnouncement: string; launchMinLiquidityBps: number; launchMaxLockDays: number;
  announcement: string;
}
export const DEFAULT_SETTINGS: PlatformSettings = {
  referralReferrerPoints: 100, referralInviteePoints: 50,
  nftMintDate: '', nftMintPrice: '',
  nftOpenSeaUrl: 'https://opensea.io/collection/lumina-souls-283552440/overview',
  nftAnnouncement: '', launchAnnouncement: '',
  launchMinLiquidityBps: 5000, launchMaxLockDays: 365, announcement: '',
};
const KEY = 'lsaix.platformSettings.v1';
export function loadSettings(): PlatformSettings {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<PlatformSettings>;
    return { ...DEFAULT_SETTINGS, ...raw };
  } catch { return DEFAULT_SETTINGS; }
}
export function saveSettings(s: PlatformSettings): void {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* ignore */ }
}
