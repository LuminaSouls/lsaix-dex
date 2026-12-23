import type { Address } from 'viem';
export const ZERO = '0x0000000000000000000000000000000000000000' as Address;
const envAddr = (v: string | undefined): Address =>
  v && /^0x[0-9a-fA-F]{40}$/.test(v) ? (v as Address) : ZERO;
/** Live Sepolia deployment (block 12391590, 2026-12-22). EXPO_PUBLIC_* env vars override. */
const DEPLOYED = {
  "weth": "0x07ec1690f9caa59b525612dc23d8407e3b5db061",
  "soul": "0x1a0b384566ecfcca6b155e5485f8ea368dce333a",
  "tusdc": "0x097041a10d64af2e9ce726f5b4a07e4f73bd945b",
  "tusdt": "0xa6a4ce50e5940ae45eadc2525d0243e198d00e34",
  "tdai": "0x86c693c92b1f30991d214e734329da82ceac0b38",
  "twbtc": "0x671914a0f6d3376846edf93b628ae1b9d45067ab",
  "tlink": "0xd31fe3f33686bc202b244b64e5a11e1a8abda838",
  "factory": "0xcd1b0c2149b666ac0f3fe7d6d8691d567cd61f8a",
  "router": "0xa929cfec0bc4a4d99644c5b6d08536aecb2aebf5",
  "faucet": "0xae33da00b188cd4809558caf52566d4278b61bc7",
  "faucetV2": "0x436189ba208212e5f11c459737f90b6e72405983",
  "points": "0x7dd620131e02c56b3d46a5c318d5df9f890d2d09",
  "staking": "0xc566db31f9a89c91f5b7da4a52ec69c0f7617f47",
  "dailyCheckIn": "0xb6586f11f522551c483c18d1b7c51fd5c3df9d86",
  "tokenFactory": "0xd641ace8b8a4bbe47919b4e45756163f1fe544bb",
  "lpLocker": "0x1b9528ccb4c590fee8984a70f5df0f0b4df41977",
  "launchpad": "0x421fb94857da93592ec5fdfe790cad92d060894c",
  "moderation": "0x03bcac6e3204b9f7abd4d44830d959c902db6447",
  "confiscationEscrow": "0x4bc89c1daaebc71f1fe873221dfbd0b71ebc11c6",
  "badges": "0xafd9feb6122ea93f0c730867db80a571e21f75b4",
  "checkin": "0xb6586f11f522551c483c18d1b7c51fd5c3df9d86",
  "locker": "0x1b9528ccb4c590fee8984a70f5df0f0b4df41977",
  "escrow": "0x4bc89c1daaebc71f1fe873221dfbd0b71ebc11c6",
  // LuminaFutures + fUSDT, deployed on Sepolia (2026-12-24).
  "futures": "0xcAAa98753e11951373D9a6aDa9a4492F73A101C7",
  "fusdt": "0xd5e16aEec585Ed8Dc3DF564ff56045F7cc96bDdA"
} as const;
export const CONTRACTS = {
  factory: envAddr(process.env.EXPO_PUBLIC_FACTORY_ADDRESS || DEPLOYED.factory),
  router: envAddr(process.env.EXPO_PUBLIC_ROUTER_ADDRESS || DEPLOYED.router),
  faucet: envAddr(process.env.EXPO_PUBLIC_FAUCET_ADDRESS || DEPLOYED.faucet),
  // FaucetV2 deployed by the owner (2026-12-23): 0.01 SOUL only, funded
  // balance, 24h cooldown. Baked in as the default active faucet;
  // EXPO_PUBLIC_FAUCET_V2_ADDRESS can still override it.
  faucetV2: envAddr(process.env.EXPO_PUBLIC_FAUCET_V2_ADDRESS || DEPLOYED.faucetV2),
  soul: envAddr(process.env.EXPO_PUBLIC_SOUL_ADDRESS || DEPLOYED.soul),
  tusdc: envAddr(process.env.EXPO_PUBLIC_TUSDC_ADDRESS || DEPLOYED.tusdc),
  weth: envAddr(process.env.EXPO_PUBLIC_WETH_ADDRESS || DEPLOYED.weth),
  tusdt: envAddr(process.env.EXPO_PUBLIC_TUSDT_ADDRESS || DEPLOYED.tusdt),
  tdai: envAddr(process.env.EXPO_PUBLIC_TDAI_ADDRESS || DEPLOYED.tdai),
  twbtc: envAddr(process.env.EXPO_PUBLIC_TWBTC_ADDRESS || DEPLOYED.twbtc),
  tlink: envAddr(process.env.EXPO_PUBLIC_TLINK_ADDRESS || DEPLOYED.tlink),
  points: envAddr(process.env.EXPO_PUBLIC_POINTS_ADDRESS || DEPLOYED.points),
  staking: envAddr(process.env.EXPO_PUBLIC_STAKING_ADDRESS || DEPLOYED.staking),
  checkin: envAddr(process.env.EXPO_PUBLIC_CHECKIN_ADDRESS || DEPLOYED.checkin),
  tokenFactory: envAddr(process.env.EXPO_PUBLIC_TOKEN_FACTORY_ADDRESS || DEPLOYED.tokenFactory),
  launchpad: envAddr(process.env.EXPO_PUBLIC_LAUNCHPAD_ADDRESS || DEPLOYED.launchpad),
  locker: envAddr(process.env.EXPO_PUBLIC_LOCKER_ADDRESS || DEPLOYED.locker),
  moderation: envAddr(process.env.EXPO_PUBLIC_MODERATION_ADDRESS || DEPLOYED.moderation),
  escrow: envAddr(process.env.EXPO_PUBLIC_ESCROW_ADDRESS || DEPLOYED.escrow),
  badges: envAddr(process.env.EXPO_PUBLIC_BADGES_ADDRESS || DEPLOYED.badges),
  // Live LuminaFutures/fUSDT baked in as defaults; EXPO_PUBLIC_* override.
  futures: envAddr(process.env.EXPO_PUBLIC_FUTURES_ADDRESS || DEPLOYED.futures),
  fusdt: envAddr(process.env.EXPO_PUBLIC_FUSDT_ADDRESS || DEPLOYED.fusdt),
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
  return v && /^\d+$/.test(v.trim()) ? BigInt(v.trim()) : 12391590n;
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

/** Live Sepolia pair addresses. */
export const PAIRS = {
  "SOUL_WETH": "0x838ceaad408c46c5e35c6adc106bc4481fbada78",
  "SOUL_tUSDC": "0x73f2259ad9a69e2d9bea60e5c3ec1694b6f1e000",
  "SOUL_tUSDT": "0x10f2877a0800c53122e7830e7f27af4f2907eb97",
  "tUSDC_tUSDT": "0xb59393a1586af1bba981afb606c7e35460ef1085",
  "WETH_tUSDC": "0x57db32911b7f2e67b439d30139b142cd4b84a4d0",
  "SOUL_tWBTC": "0xf49fa8126e41db912e6056eec8c4fe1ff5714444",
  "SOUL_tLINK": "0x7775c56944e5fdf826e938ca6e8e8744d74049da"
} as const;
