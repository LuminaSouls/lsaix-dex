import type { Address } from 'viem';
export const ZERO = '0x0000000000000000000000000000000000000000' as Address;
const envAddr = (v: string | undefined): Address =>
  v && /^0x[0-9a-fA-F]{40}$/.test(v) ? (v as Address) : ZERO;
/** NOT DEPLOYED on Robinhood Chain Testnet yet: every address defaults to
 *  ZERO (empty) and is set only via its EXPO_PUBLIC_* env var after the
 *  Robinhood deployment. With no env set, isDeployed=false and the app
 *  runs its clearly labeled local simulation. */
export const CONTRACTS = {
  factory: envAddr(process.env.EXPO_PUBLIC_FACTORY_ADDRESS),
  router: envAddr(process.env.EXPO_PUBLIC_ROUTER_ADDRESS),
  faucet: envAddr(process.env.EXPO_PUBLIC_FAUCET_ADDRESS),
  // FaucetV2 (0.01 SOUL only, funded balance, 24h cooldown) becomes the
  // active faucet once EXPO_PUBLIC_FAUCET_V2_ADDRESS is set post-deploy.
  faucetV2: envAddr(process.env.EXPO_PUBLIC_FAUCET_V2_ADDRESS),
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
  // LuminaFutures/fUSDT: env-only until deployed on Robinhood Chain Testnet.
  futures: envAddr(process.env.EXPO_PUBLIC_FUTURES_ADDRESS),
  fusdt: envAddr(process.env.EXPO_PUBLIC_FUSDT_ADDRESS),
};
export const isDeployed = CONTRACTS.factory !== ZERO && CONTRACTS.router !== ZERO;
/** Rewards/staking/check-in are on-chain only when their own addresses are set. */
export const rewardsDeployed = CONTRACTS.points !== ZERO;
export const stakingDeployed = CONTRACTS.staking !== ZERO;
export const checkinDeployed = CONTRACTS.checkin !== ZERO;
export const futuresDeployed = CONTRACTS.futures !== ZERO;
export const launchpadDeployed = CONTRACTS.launchpad !== ZERO && CONTRACTS.tokenFactory !== ZERO;
export const moderationDeployed = CONTRACTS.moderation !== ZERO;
export const escrowDeployed = CONTRACTS.escrow !== ZERO;
export const badgesDeployed = CONTRACTS.badges !== ZERO;
/** Active faucet: FaucetV2 when configured, otherwise the legacy faucet. */
export const ACTIVE_FAUCET: Address = CONTRACTS.faucetV2 !== ZERO ? CONTRACTS.faucetV2 : CONTRACTS.faucet;
export const faucetIsV2 = CONTRACTS.faucetV2 !== ZERO;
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
/**
 * Admin unlocks for the OWNER wallet only: either the contract owner
 * wallet itself, or a new owner wallet the project owner explicitly
 * designated on this device after importing it by recovery phrase /
 * private key (the current project wallet lives in OKX behind Google
 * sign-in with no phrase, so the app never asks for its secret).
 * Designation is a local device setting (public address only); the
 * contracts still enforce onlyOwner on-chain, so a designated wallet
 * only gains on-chain admin power after ownership is transferred to
 * it on-chain.
 */
export const isAdminWallet = (
  a?: string | null, designatedOwner?: string | null,
): boolean => isOwnerAddress(a)
  || (!!a && !!designatedOwner
    && a.toLowerCase() === designatedOwner.toLowerCase());
/** First block to scan for event aggregation (admin stats / points history). */
export const DEPLOYMENT_BLOCK: bigint = (() => {
  const v = process.env.EXPO_PUBLIC_DEPLOYMENT_BLOCK;
  return v && /^\d+$/.test(v.trim()) ? BigInt(v.trim()) : 0n; // unset until the Robinhood deployment block is known
})();
export const walletConnectProjectId = process.env.EXPO_PUBLIC_WALLETCONNECT_PROJECT_ID || '';

/** Company support identity only — never a personal email. */
export const SUPPORT_EMAIL: string =
  (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(process.env.EXPO_PUBLIC_SUPPORT_EMAIL || '')
    ? process.env.EXPO_PUBLIC_SUPPORT_EMAIL! : 'support@luminasouls.xyz');

/** Verified official LuminaSouls ecosystem links. */
export const OFFICIAL_LINKS = {
  website: 'https://luminasouls.xyz',
  dex: 'https://dex.luminasouls.xyz',
  lsAiXChat: 'https://app.lsaix.luminasouls.xyz',
  x: 'https://x.com/LuminaSoulsNFT',
  instagram: 'https://www.instagram.com/luminasoulsnft/',
  discord: 'https://discord.gg/6QXdVPdpK6',
  ai: 'https://ai.luminasouls.xyz',
  telegramBot: 'https://t.me/LuminaSoulsAI_bot',
  lsChat: 'https://chat.luminasouls.xyz',
  lsChatApk: 'https://chat.luminasouls.xyz/download/LSChat.apk',
  github: 'https://github.com/LuminaSouls',
  opensea: 'https://opensea.io/collection/lumina-souls-283552440/overview',
  supportPage: 'https://luminasouls.xyz/support',
} as const;

/** Pair addresses: none yet — pools are created on Robinhood Chain
 *  Testnet after deployment and discovered via the factory. */
export const PAIRS = {} as const;
