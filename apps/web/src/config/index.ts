import { defineChain, type Address } from 'viem';

/** LuminaSouls DEX web config. Robinhood Chain Testnet (46630) is the
 *  ONLY trading chain; value transfer on any other network is hard-locked.
 *  Contracts are NOT deployed on Robinhood Chain Testnet yet: every
 *  contract address defaults to ZERO (unpublished) and must be injected
 *  via VITE_* env vars after deployment, so the UI never talks to
 *  contracts from a previous network. Until then isDeployed=false and
 *  the app runs the clearly labeled local simulator.
 *  No keys/seeds/secrets in config: the user's local wallet (recovery
 *  phrase, encrypted on-device) is created/recovered in the browser. */

export const ZERO = '0x0000000000000000000000000000000000000000' as Address;
const env = import.meta.env as Record<string, string | undefined>;
const envAddr = (v: string | undefined): Address =>
  v && /^0x[0-9a-fA-F]{40}$/.test(v.trim()) ? (v.trim() as Address) : ZERO;

export type ChainId = 46630;
export interface ChainInfo {
  id: ChainId; nameAr: string; nameEn: string; rpcUrl: string;
  explorer: string; testnet: boolean; tradingEnabled: boolean;
}
// RPC must be https (plaintext http = MITM fake balances/quotes).
const rpcFromEnv = env.VITE_ROBINHOOD_RPC_URL;
export const ROBINHOOD_RPC = rpcFromEnv && /^https:\/\/[^\s]+$/.test(rpcFromEnv.trim())
  ? rpcFromEnv.trim() : 'https://rpc.testnet.chain.robinhood.com';
export const EXPLORER_URL = 'https://explorer.testnet.chain.robinhood.com';
/** Official Robinhood Chain Testnet gas faucet (test ETH for fees). */
export const GAS_FAUCET_URL = 'https://faucet.testnet.chain.robinhood.com';
/** viem chain object for Robinhood Chain Testnet, defined locally so the
 *  native currency / explorer naming stays under our control on any viem
 *  2.x version. Gas currency is ETH. */
export const TRADING_CHAIN = defineChain({
  id: 46630,
  name: 'Robinhood Chain Testnet',
  nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
  rpcUrls: { default: { http: [ROBINHOOD_RPC] } },
  blockExplorers: { default: { name: 'Robinhood Chain Explorer', url: EXPLORER_URL } },
  contracts: { multicall3: { address: '0xca11bde05977b3631167028862be2a173976ca11' } },
  testnet: true,
});
export const CHAINS: ChainInfo[] = [
  { id: 46630, nameAr: 'شبكة Robinhood Chain التجريبية', nameEn: 'Robinhood Chain Testnet', rpcUrl: ROBINHOOD_RPC, explorer: EXPLORER_URL, testnet: true, tradingEnabled: true },
];
export const chainById = (id: number): ChainInfo => CHAINS.find((c) => c.id === id) ?? CHAINS[0]!;
export const TRADING_CHAIN_ID: ChainId = 46630;
/** Hard lock used by every write path. Throws on any other chain. */
export const assertTradingChain = (id: number | null | undefined): void => {
  if (id !== TRADING_CHAIN_ID) {
    throw new Error('MAINNET_LOCKED: value transfer is disabled outside Robinhood Chain Testnet in this app.');
  }
};
export const explorerTxUrl = (hash: string): string => `${EXPLORER_URL}/tx/${hash}`;
export const explorerAddressUrl = (address: string): string => `${EXPLORER_URL}/address/${address}`;

/** Deployment block on Robinhood Chain Testnet; 0 until contracts are
 *  deployed and VITE_DEPLOYMENT_BLOCK is set alongside the addresses. */
const deploymentBlockFromEnv = env.VITE_DEPLOYMENT_BLOCK;
export const DEPLOYMENT_BLOCK: bigint =
  deploymentBlockFromEnv && /^\d+$/.test(deploymentBlockFromEnv.trim())
    ? BigInt(deploymentBlockFromEnv.trim()) : 0n;
/** Pair addresses are unknown until deployment; pools are resolved
 *  on-chain through the factory (getPair) once addresses are injected. */
export const PAIRS = {} as const;
/** Contract addresses: env-injected only, ZERO = not deployed yet.
 *  No baked-in defaults — a previous network's contracts must never be
 *  called from this build. */
export const CONTRACTS = {
  factory: envAddr(env.VITE_FACTORY_ADDRESS),
  router: envAddr(env.VITE_ROUTER_ADDRESS),
  faucet: envAddr(env.VITE_FAUCET_ADDRESS),
  // FaucetV2 (0.01 SOUL, 24h cooldown) once deployed on Robinhood Chain
  // Testnet and injected via VITE_FAUCET_V2_ADDRESS.
  faucetV2: envAddr(env.VITE_FAUCET_V2_ADDRESS),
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
  // LuminaFutures + fUSDT once deployed on Robinhood Chain Testnet and
  // injected via VITE_FUTURES_ADDRESS / VITE_FUSDT_ADDRESS.
  futures: envAddr(env.VITE_FUTURES_ADDRESS),
  fusdt: envAddr(env.VITE_FUSDT_ADDRESS),
} as const;
export type ContractKey = keyof typeof CONTRACTS;
export const futuresDeployed = CONTRACTS.futures !== ZERO;
/** Contract display names per language (Arabic UI = Arabic only). */
export const CONTRACT_LABELS: Record<ContractKey, { ar: string; en: string }> = {
  factory: { ar: 'المصنع', en: 'Factory' },
  router: { ar: 'الموجّه', en: 'Router' },
  faucet: { ar: 'الصنبور القديم', en: 'Legacy faucet' },
  faucetV2: { ar: 'الصنبور', en: 'Faucet' },
  soul: { ar: 'عملة SOUL', en: 'SOUL token' },
  weth: { ar: 'عملة WETH', en: 'WETH token' },
  tusdc: { ar: 'عملة tUSDC', en: 'tUSDC token' },
  tusdt: { ar: 'عملة tUSDT', en: 'tUSDT token' },
  tdai: { ar: 'عملة tDAI', en: 'tDAI token' },
  twbtc: { ar: 'عملة tWBTC', en: 'tWBTC token' },
  tlink: { ar: 'عملة tLINK', en: 'tLINK token' },
  points: { ar: 'النقاط', en: 'Points' },
  staking: { ar: 'التخزين', en: 'Staking' },
  checkin: { ar: 'التسجيل اليومي', en: 'Daily check-in' },
  tokenFactory: { ar: 'مصنع العملات', en: 'Token factory' },
  launchpad: { ar: 'منصة الإطلاق', en: 'Launchpad' },
  locker: { ar: 'قفل السيولة', en: 'LP locker' },
  moderation: { ar: 'الإشراف', en: 'Moderation' },
  escrow: { ar: 'الاحتجاز والاستئناف', en: 'Escrow & appeals' },
  badges: { ar: 'الشارات', en: 'Badges' },
  futures: { ar: 'العقود الآجلة', en: 'Futures' },
  fusdt: { ar: 'عملة fUSDT', en: 'fUSDT token' },
};
export const contractLabel = (k: ContractKey, lang: string): string =>
  lang === 'ar' ? CONTRACT_LABELS[k].ar : CONTRACT_LABELS[k].en;

/** Core DEX deployed? Otherwise the whole app runs the local simulator. */
export const isDeployed = CONTRACTS.factory !== ZERO && CONTRACTS.router !== ZERO;
export const rewardsDeployed = CONTRACTS.points !== ZERO;
export const stakingDeployed = CONTRACTS.staking !== ZERO;
export const checkinDeployed = CONTRACTS.checkin !== ZERO;
export const launchpadDeployed = CONTRACTS.launchpad !== ZERO && CONTRACTS.tokenFactory !== ZERO;
export const faucetDeployed = CONTRACTS.faucet !== ZERO || CONTRACTS.faucetV2 !== ZERO;
/** Active faucet: FaucetV2 when configured, otherwise the legacy faucet. */
export const ACTIVE_FAUCET: Address = CONTRACTS.faucetV2 !== ZERO ? CONTRACTS.faucetV2 : CONTRACTS.faucet;
export const faucetIsV2 = CONTRACTS.faucetV2 !== ZERO;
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

/* ---------------- Tokens ---------------- */
export type TokenSymbol = string;
export interface Token {
  symbol: TokenSymbol; name: string; decimals: number;
  address: Address | null; native?: boolean; color: string; glyph: string;
}
/** All built-in tokens are Robinhood Chain Testnet TEST tokens with no real value. */
export const BUILTIN_TOKENS: Token[] = [
  { symbol: 'SOUL', name: 'Lumina Soul (test)', decimals: 18, address: CONTRACTS.soul, color: '#F5C451', glyph: '✦' },
  { symbol: 'ETH', name: 'Ether (test)', decimals: 18, address: null, native: true, color: '#9B6BFF', glyph: 'Ξ' },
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
/** Token display name in ONE language (symbol stays as-is). */
const TOKEN_NAMES_AR: Record<string, string> = {
  SOUL: 'روح لومينا (تجريبي)', ETH: 'إيثيريوم (تجريبي)', WETH: 'إيثيريوم مغلف (تجريبي)',
  tUSDC: 'دولار تجريبي', tUSDT: 'تيثر تجريبي', tDAI: 'داي تجريبي',
  tWBTC: 'بيتكوين مغلف تجريبي', tLINK: 'Chainlink تجريبي',
};
export const tokenDisplayName = (t: Token, lang: string): string =>
  lang === 'ar' ? (TOKEN_NAMES_AR[t.symbol] ?? t.name) : t.name;
export const tokenBySymbol = (s: TokenSymbol): Token =>
  ALL_TOKENS.find((t) => t.symbol === s) ?? BUILTIN_TOKENS[0]!;
export const tokenByAddress = (a?: string | null): Token | undefined =>
  a ? ALL_TOKENS.find((t) => t.address && t.address !== ZERO && t.address.toLowerCase() === a.toLowerCase()) : undefined;

export const POOL_PAIRS: [TokenSymbol, TokenSymbol][] = [
  ['SOUL', 'WETH'], ['SOUL', 'tUSDC'], ['SOUL', 'tUSDT'], ['tUSDC', 'tUSDT'],
  ['WETH', 'tUSDC'], ['SOUL', 'tWBTC'], ['SOUL', 'tLINK'], ['tUSDC', 'tDAI'],
];
/** Launch reference: 1 SOUL = 1 ETH = 3,000 tUSDC (ETH ref 3,000). */
export const SOUL_REF = { eth: 1, tusdc: 3000, twbtc: 0.03, tlink: 150 } as const;
/** Faucet claim: 0.01 SOUL once every 24h; user pays ETH gas. */
export const FAUCET_AMOUNTS: { symbol: TokenSymbol; amount: string }[] = [
  { symbol: 'SOUL', amount: '0.01' },
];
/** Official Robinhood Chain Testnet gas faucet (test ETH for fees). */
export const GAS_FAUCETS: { name: string; url: string }[] = [
  { name: 'Robinhood Chain Testnet Faucet', url: GAS_FAUCET_URL },
];
/** Trading fee: 2.5% default to the project wallet, admin-capped at 5%. */
export const DEFAULT_FEE_BPS = 250;
export const MAX_FEE_BPS = 500;
/* Brand/UI images are embedded data URIs (see ../assets/images) so they
 * render on static hosts even when binary asset files are not uploaded. */
export { LOGO_IMAGE } from '../assets/logo';
