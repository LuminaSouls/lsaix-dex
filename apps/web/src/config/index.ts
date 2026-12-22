import type { Address } from 'viem';

/** LuminaSouls DEX web config. Sepolia (11155111) is the ONLY trading chain;
 *  Ethereum mainnet is shown for reference and hard-locked for value transfer.
 *  Contract addresses come from VITE_* env vars; all-zero = Demo Mode.
 *  No keys/seeds/secrets anywhere — external wallet only on web. */

export const ZERO = '0x0000000000000000000000000000000000000000' as Address;
const env = import.meta.env as Record<string, string | undefined>;
const envAddr = (v: string | undefined): Address =>
  v && /^0x[0-9a-fA-F]{40}$/.test(v.trim()) ? (v.trim() as Address) : ZERO;

export type ChainId = 11155111 | 1;
export interface ChainInfo {
  id: ChainId; nameAr: string; nameEn: string; rpcUrl: string;
  explorer: string; testnet: boolean; tradingEnabled: boolean;
}
// RPC must be https (plaintext http = MITM fake balances/quotes).
const rpcFromEnv = env.VITE_SEPOLIA_RPC_URL;
export const SEPOLIA_RPC = rpcFromEnv && /^https:\/\/[^\s]+$/.test(rpcFromEnv.trim())
  ? rpcFromEnv.trim() : 'https://ethereum-sepolia-rpc.publicnode.com';
export const CHAINS: ChainInfo[] = [
  { id: 11155111, nameAr: 'إيثيريوم سيبوليا (اختبار)', nameEn: 'Ethereum Sepolia (testnet)', rpcUrl: SEPOLIA_RPC, explorer: 'https://sepolia.etherscan.io', testnet: true, tradingEnabled: true },
  // Mainnet is READ-ONLY by design. Never enable value transfer here.
  { id: 1, nameAr: 'إيثيريوم الرئيسية (قراءة فقط)', nameEn: 'Ethereum Mainnet (read-only)', rpcUrl: 'https://ethereum-rpc.publicnode.com', explorer: 'https://etherscan.io', testnet: false, tradingEnabled: false },
];
export const chainById = (id: number): ChainInfo => CHAINS.find((c) => c.id === id) ?? CHAINS[0]!;
export const TRADING_CHAIN_ID: ChainId = 11155111;
/** Hard lock used by every write path. Throws on mainnet / wrong chain. */
export const assertTradingChain = (id: number | null | undefined): void => {
  if (id !== TRADING_CHAIN_ID) {
    throw new Error('MAINNET_LOCKED: value transfer is disabled outside Ethereum Sepolia testnet in this app.');
  }
};

export const CONTRACTS = {
  factory: envAddr(env.VITE_FACTORY_ADDRESS),
  router: envAddr(env.VITE_ROUTER_ADDRESS),
  faucet: envAddr(env.VITE_FAUCET_ADDRESS),
  soul: envAddr(env.VITE_SOUL_ADDRESS),
  weth: envAddr(env.VITE_WETH_ADDRESS),
  tusdc: envAddr(env.VITE_TUSDC_ADDRESS),
  tusdt: envAddr(env.VITE_TUSDT_ADDRESS),
  tdai: envAddr(env.VITE_TDAI_ADDRESS),
  twbtc: envAddr(env.VITE_TWBTC_ADDRESS),
  tlink: envAddr(env.VITE_TLINK_ADDRESS),
  points: envAddr(env.VITE_POINTS_ADDRESS),
  staking: envAddr(env.VITE_STAKING_ADDRESS),
  checkin: envAddr(env.VITE_CHECKIN_ADDRESS),
  tokenFactory: envAddr(env.VITE_TOKEN_FACTORY_ADDRESS),
  launchpad: envAddr(env.VITE_LAUNCHPAD_ADDRESS),
  locker: envAddr(env.VITE_LOCKER_ADDRESS),
  moderation: envAddr(env.VITE_MODERATION_ADDRESS),
  escrow: envAddr(env.VITE_ESCROW_ADDRESS),
  badges: envAddr(env.VITE_BADGES_ADDRESS),
} as const;
export type ContractKey = keyof typeof CONTRACTS;
/** Core DEX deployed? Otherwise the whole app runs the local simulator. */
export const isDeployed = CONTRACTS.factory !== ZERO && CONTRACTS.router !== ZERO;
export const rewardsDeployed = CONTRACTS.points !== ZERO;
export const stakingDeployed = CONTRACTS.staking !== ZERO;
export const checkinDeployed = CONTRACTS.checkin !== ZERO;
export const launchpadDeployed = CONTRACTS.launchpad !== ZERO && CONTRACTS.tokenFactory !== ZERO;
export const faucetDeployed = CONTRACTS.faucet !== ZERO;
export const moderationDeployed = CONTRACTS.moderation !== ZERO;
export const escrowDeployed = CONTRACTS.escrow !== ZERO;
export const badgesDeployed = CONTRACTS.badges !== ZERO;

/** Project owner / deployer wallet (public address only — never a key/seed). */
export const OWNER_ADDRESS: Address = envAddr(
  env.VITE_OWNER_ADDRESS || '0xb8f3e17e51ba0fe1fe927a1a0c3f11000cc271f6',
);
export const isOwnerAddress = (a?: string | null): boolean =>
  !!a && a.toLowerCase() === OWNER_ADDRESS.toLowerCase();

/** Company support identity only — never a personal email. */
export const SUPPORT_EMAIL: string =
  (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(env.VITE_SUPPORT_EMAIL || '')
    ? env.VITE_SUPPORT_EMAIL! : 'support@luminasouls.xyz');

export const OFFICIAL_LINKS = {
  website: 'https://luminasouls.xyz',
  lsAiXChat: 'https://app.lsaix.luminasouls.xyz',
  x: 'https://x.com/LuminaSoulsNFT',
  discord: 'https://discord.gg/6QXdVPdpK6',
  github: 'https://github.com/LuminaSouls',
} as const;

/* ---------------- Tokens ---------------- */
export type TokenSymbol = string;
export interface Token {
  symbol: TokenSymbol; name: string; decimals: number;
  address: Address | null; native?: boolean; color: string; glyph: string;
}
/** All built-in tokens are Sepolia TEST tokens with no real value. */
export const BUILTIN_TOKENS: Token[] = [
  { symbol: 'SOUL', name: 'Lumina Soul (test)', decimals: 18, address: CONTRACTS.soul, color: '#F5C451', glyph: '✦' },
  { symbol: 'ETH', name: 'Sepolia Ether (test)', decimals: 18, address: null, native: true, color: '#9B6BFF', glyph: 'Ξ' },
  { symbol: 'WETH', name: 'Wrapped Ether (test)', decimals: 18, address: CONTRACTS.weth, color: '#c9b8e8', glyph: 'Ξ' },
  { symbol: 'tUSDC', name: 'Test USD Coin', decimals: 6, address: CONTRACTS.tusdc, color: '#6bb8ff', glyph: '$' },
  { symbol: 'tUSDT', name: 'Test Tether USD', decimals: 6, address: CONTRACTS.tusdt, color: '#4fd8b0', glyph: '₮' },
  { symbol: 'tDAI', name: 'Test Dai', decimals: 18, address: CONTRACTS.tdai, color: '#f5b84f', glyph: '◈' },
  { symbol: 'tWBTC', name: 'Test Wrapped BTC', decimals: 8, address: CONTRACTS.twbtc, color: '#ff9a3d', glyph: '₿' },
  { symbol: 'tLINK', name: 'Test Chainlink', decimals: 18, address: CONTRACTS.tlink, color: '#7a9bff', glyph: '⬡' },
];
/** Demo launch tokens (simulator only, listed after finalized presale). */
export const DEMO_LAUNCH_TOKENS: Token[] = [
  { symbol: 'PULSE', name: 'Pulse (demo)', decimals: 18, address: null, color: '#ff7ac0', glyph: '♥' },
  { symbol: 'NOVA', name: 'Nova Soul (demo)', decimals: 18, address: null, color: '#7be3a8', glyph: '✧' },
  { symbol: 'ORBIT', name: 'Orbit (demo)', decimals: 18, address: null, color: '#7ac7ff', glyph: '◎' },
];
export const ALL_TOKENS: Token[] = [...BUILTIN_TOKENS, ...DEMO_LAUNCH_TOKENS];
export const tokenBySymbol = (s: TokenSymbol): Token =>
  ALL_TOKENS.find((t) => t.symbol === s) ?? BUILTIN_TOKENS[0]!;
export const tokenByAddress = (a?: string | null): Token | undefined =>
  a ? ALL_TOKENS.find((t) => t.address && t.address !== ZERO && t.address.toLowerCase() === a.toLowerCase()) : undefined;

export const POOL_PAIRS: [TokenSymbol, TokenSymbol][] = [
  ['SOUL', 'WETH'], ['SOUL', 'tUSDC'], ['SOUL', 'tUSDT'], ['tUSDC', 'tUSDT'],
  ['WETH', 'tUSDC'], ['SOUL', 'tWBTC'], ['SOUL', 'tLINK'], ['tUSDC', 'tDAI'],
];
/** Launch reference: 1 SOUL = 1 Sepolia ETH = 3,000 tUSDC (ETH ref 3,000). */
export const SOUL_REF = { eth: 1, tusdc: 3000, twbtc: 0.03, tlink: 150 } as const;
/** Faucet claim: 0.01 SOUL once every 24h; user pays Sepolia ETH gas. */
export const FAUCET_AMOUNTS: { symbol: TokenSymbol; amount: string }[] = [
  { symbol: 'SOUL', amount: '0.01' },
];
/** Official Sepolia ETH faucets (for gas). */
export const SEPOLIA_FAUCETS: { name: string; url: string }[] = [
  { name: 'Google Cloud Sepolia Faucet', url: 'https://cloud.google.com/application/web3/faucet/ethereum/sepolia' },
  { name: 'Alchemy Sepolia Faucet', url: 'https://www.alchemy.com/faucets/ethereum-sepolia' },
];
/** Trading fee: 2.5% default to the project wallet, admin-capped at 5%. */
export const DEFAULT_FEE_BPS = 250;
export const MAX_FEE_BPS = 500;
export const PROMO_IMAGE = 'luminasouls-dex-sepolia-testnet.webp';
export const LOGO_IMAGE = 'logo.webp';
export const PREVIEW_IMAGE = 'app-preview.webp';
/** Local copy of seeded badge #1 art (First Day) for demo / image fallback. */
export const FIRST_DAY_BADGE_IMAGE_LOCAL = 'badge-first-day.webp';
