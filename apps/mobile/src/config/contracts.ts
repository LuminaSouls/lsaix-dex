import type { Address } from 'viem';
export const ZERO = '0x0000000000000000000000000000000000000000' as Address;
const envAddr = (v: string | undefined, fallback: Address = ZERO): Address =>
  v && /^0x[0-9a-fA-F]{40}$/.test(v) ? (v as Address) : fallback;
/** Deployed on Robinhood Chain Testnet (deployment block 168414804):
 *  public contract addresses are the baked-in defaults below and may be
 *  overridden via EXPO_PUBLIC_* env vars on a future redeployment. */
export const CONTRACTS = {
  factory: envAddr(process.env.EXPO_PUBLIC_FACTORY_ADDRESS, '0x05a825f522d25b81fa1103b0d83dccd0eff3316d' as Address),
  router: envAddr(process.env.EXPO_PUBLIC_ROUTER_ADDRESS, '0x1539d8dcb05a591bc5e3378920db7b5fc86b5dcf' as Address),
  faucet: envAddr(process.env.EXPO_PUBLIC_FAUCET_ADDRESS, '0x616e7d0b53f147051604bb2d84ba867b58847c65' as Address),
  // FaucetV2 (0.01 SOUL only, funded balance, 24h cooldown): active faucet.
  faucetV2: envAddr(process.env.EXPO_PUBLIC_FAUCET_V2_ADDRESS, '0x5c2ea80cd39c1f5d1964ac7bbd351d4a07430f53' as Address),
  soul: envAddr(process.env.EXPO_PUBLIC_SOUL_ADDRESS, '0x8e7f514b6184546bcafd5e71ec29ea3ccc9a15bb' as Address),
  tusdc: envAddr(process.env.EXPO_PUBLIC_TUSDC_ADDRESS, '0xbd24806aeec0a85c7430dc7760b8bcdd29fbbf6e' as Address),
  weth: envAddr(process.env.EXPO_PUBLIC_WETH_ADDRESS, '0xe51d6f4c933fca9e68cde22c364f8ef0fda7b5e8' as Address),
  tusdt: envAddr(process.env.EXPO_PUBLIC_TUSDT_ADDRESS, '0x3e5d0c1a9bf84ab380f7f7fcbf9e1b471ae8e5ef' as Address),
  tdai: envAddr(process.env.EXPO_PUBLIC_TDAI_ADDRESS, '0x248f2e7de84b47d8abb07796543712c115f31208' as Address),
  twbtc: envAddr(process.env.EXPO_PUBLIC_TWBTC_ADDRESS, '0x521b88df8c2c73453f68519a32d46aa708848183' as Address),
  tlink: envAddr(process.env.EXPO_PUBLIC_TLINK_ADDRESS, '0xa68a78671dcaa43242a9748a4fca329b77482d07' as Address),
  points: envAddr(process.env.EXPO_PUBLIC_POINTS_ADDRESS, '0xfaa1198ba1260dc5832669f309be3ff30ee7d7ed' as Address),
  staking: envAddr(process.env.EXPO_PUBLIC_STAKING_ADDRESS, '0xf9faad7bc8f1d184b6fe23d3587f4c64842b17f3' as Address),
  checkin: envAddr(process.env.EXPO_PUBLIC_CHECKIN_ADDRESS, '0x29ad95a0b464078994d7ef8a76289924ec89ded4' as Address),
  tokenFactory: envAddr(process.env.EXPO_PUBLIC_TOKEN_FACTORY_ADDRESS, '0x224a7a7f48928ed8b96e13569778fbf77ded9c74' as Address),
  launchpad: envAddr(process.env.EXPO_PUBLIC_LAUNCHPAD_ADDRESS, '0x091e9a04aad767a7d89ddc667711a94352891981' as Address),
  locker: envAddr(process.env.EXPO_PUBLIC_LOCKER_ADDRESS, '0xef3a82f83375c5430c49cb759f9c65fb278e3eaf' as Address),
  moderation: envAddr(process.env.EXPO_PUBLIC_MODERATION_ADDRESS, '0xafd122e295cdb5057662e80c0a9b583b60ae593a' as Address),
  escrow: envAddr(process.env.EXPO_PUBLIC_ESCROW_ADDRESS, '0x5328030dc0c4a7b23e3e868cd81cc3427a6c8987' as Address),
  badges: envAddr(process.env.EXPO_PUBLIC_BADGES_ADDRESS, '0x2476a53e4ba803165b1c3d23dc9c10d510e7ebdb' as Address),
  // LuminaFutures (150x) + fUSDT, deployed on Robinhood Chain Testnet.
  futures: envAddr(process.env.EXPO_PUBLIC_FUTURES_ADDRESS, '0x285e0bc2f154a1b24ab347a64ff5a25888a0dd8f' as Address),
  fusdt: envAddr(process.env.EXPO_PUBLIC_FUSDT_ADDRESS, '0xbab60ebf901a9ac8369404b11e3319891e8b8ae9' as Address),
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
  process.env.EXPO_PUBLIC_OWNER_ADDRESS || '0x42633262a611ca54ef0c1b984fe822cb9a3af38c',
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
  return v && /^\d+$/.test(v.trim()) ? BigInt(v.trim()) : 168414804n; // Robinhood deployment block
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

/** Seeded pair addresses from the Robinhood deployment; pools are also
 *  discovered via the factory. */
export const PAIRS = {
  'SOUL/WETH': '0x32387680e5f397589f81b04cb3c357dbad7b3b0c' as Address,
  'SOUL/tUSDC': '0xfc0ecebed20ab4fb28ce647c2b19150e833aabed' as Address,
  'SOUL/tUSDT': '0xfc479ffc966cf66859b48c17962d0de53e237eb9' as Address,
  'tUSDC/tUSDT': '0xf819e0dfcb3adc08d0fdb1d3eddca1cd27f23e82' as Address,
  'WETH/tUSDC': '0xffd3183c606df48c36e25b105f55277197bba4e6' as Address,
  'SOUL/tWBTC': '0xe9e664e6dc02138c607c3192e04906cc2bd2d395' as Address,
  'SOUL/tLINK': '0x09a2b171e96a1f5effe8fe52e2954390087fcd8d' as Address,
} as const;
