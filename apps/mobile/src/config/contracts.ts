import type { Address } from 'viem';
export const ZERO = '0x0000000000000000000000000000000000000000' as Address;
const envAddr = (v: string | undefined): Address =>
  v && /^0x[0-9a-fA-F]{40}$/.test(v) ? (v as Address) : ZERO;
/** Fill via EXPO_PUBLIC_* env vars after Sepolia deployment. Zero = Demo Mode. */
export const CONTRACTS = {
  factory: envAddr(process.env.EXPO_PUBLIC_FACTORY_ADDRESS),
  router: envAddr(process.env.EXPO_PUBLIC_ROUTER_ADDRESS),
  faucet: envAddr(process.env.EXPO_PUBLIC_FAUCET_ADDRESS),
  soul: envAddr(process.env.EXPO_PUBLIC_SOUL_ADDRESS),
  tusdc: envAddr(process.env.EXPO_PUBLIC_TUSDC_ADDRESS),
  weth: envAddr(process.env.EXPO_PUBLIC_WETH_ADDRESS),
  tusdt: envAddr(process.env.EXPO_PUBLIC_TUSDT_ADDRESS),
  tdai: envAddr(process.env.EXPO_PUBLIC_TDAI_ADDRESS),
  twbtc: envAddr(process.env.EXPO_PUBLIC_TWBTC_ADDRESS),
  tlink: envAddr(process.env.EXPO_PUBLIC_TLINK_ADDRESS),
  points: envAddr(process.env.EXPO_PUBLIC_POINTS_ADDRESS),
  staking: envAddr(process.env.EXPO_PUBLIC_STAKING_ADDRESS),
  checkin: envAddr(process.env.EXPO_PUBLIC_CHECKIN_ADDRESS),
  tokenFactory: envAddr(process.env.EXPO_PUBLIC_TOKEN_FACTORY_ADDRESS),
  launchpad: envAddr(process.env.EXPO_PUBLIC_LAUNCHPAD_ADDRESS),
  locker: envAddr(process.env.EXPO_PUBLIC_LOCKER_ADDRESS),
  moderation: envAddr(process.env.EXPO_PUBLIC_MODERATION_ADDRESS),
  escrow: envAddr(process.env.EXPO_PUBLIC_ESCROW_ADDRESS),
  badges: envAddr(process.env.EXPO_PUBLIC_BADGES_ADDRESS),
};
export const isDeployed = CONTRACTS.factory !== ZERO && CONTRACTS.router !== ZERO;
/** Rewards/staking/check-in are on-chain only when their own addresses are set. */
export const rewardsDeployed = CONTRACTS.points !== ZERO;
export const stakingDeployed = CONTRACTS.staking !== ZERO;
export const checkinDeployed = CONTRACTS.checkin !== ZERO;
export const launchpadDeployed = CONTRACTS.launchpad !== ZERO && CONTRACTS.tokenFactory !== ZERO;
export const moderationDeployed = CONTRACTS.moderation !== ZERO;
export const escrowDeployed = CONTRACTS.escrow !== ZERO;
export const badgesDeployed = CONTRACTS.badges !== ZERO;
/**
 * Project owner / deployer wallet (public address only — never a key or seed).
 * Configurable via EXPO_PUBLIC_OWNER_ADDRESS; the Admin screen unlocks only when
 * the active wallet equals this address (demo mode uses a labeled simulation).
 */
export const OWNER_ADDRESS: Address = envAddr(
  process.env.EXPO_PUBLIC_OWNER_ADDRESS || '0xb8f3e17e51ba0fe1fe927a1a0c3f11000cc271f6',
);
export const isOwnerAddress = (a?: string | null): boolean =>
  !!a && a.toLowerCase() === OWNER_ADDRESS.toLowerCase();
/** First block to scan for event aggregation (admin stats / points history). */
export const DEPLOYMENT_BLOCK: bigint = (() => {
  const v = process.env.EXPO_PUBLIC_DEPLOYMENT_BLOCK;
  return v && /^\d+$/.test(v.trim()) ? BigInt(v.trim()) : 0n;
})();
export const walletConnectProjectId = process.env.EXPO_PUBLIC_WALLETCONNECT_PROJECT_ID || '';

/** Company support identity only — never a personal email. */
export const SUPPORT_EMAIL: string =
  (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(process.env.EXPO_PUBLIC_SUPPORT_EMAIL || '')
    ? process.env.EXPO_PUBLIC_SUPPORT_EMAIL! : 'support@luminasouls.xyz');

/** Verified official LuminaSouls ecosystem links. */
export const OFFICIAL_LINKS = {
  website: 'https://luminasouls.xyz',
  lsAiXChat: 'https://app.lsaix.luminasouls.xyz',
  x: 'https://x.com/LuminaSoulsNFT',
  discord: 'https://discord.gg/6QXdVPdpK6',
  github: 'https://github.com/LuminaSouls',
} as const;
