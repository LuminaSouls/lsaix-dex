import { defineChain, type Address } from 'viem';

/** LuminaSouls DEX web config. Robinhood Chain Testnet (46630) is the
 *  ONLY trading chain; value transfer on any other network is hard-locked.
 *  Contracts are deployed on Robinhood Chain Testnet (deployment block
 *  168414804): their public addresses are the baked-in defaults below.
 *  VITE_* env vars may still override them for a future redeployment.
 *  No keys/seeds/secrets in config: the user's local wallet (recovery
 *  phrase, encrypted on-device) is created/recovered in the browser. */

export const ZERO = '0x0000000000000000000000000000000000000000' as Address;
const env = import.meta.env as Record<string, string | undefined>;
const envAddr = (v: string | undefined, fallback: Address = ZERO): Address =>
  v && /^0x[0-9a-fA-F]{40}$/.test(v.trim()) ? (v.trim() as Address) : fallback;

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
 *  deployed; VITE_DEPLOYMENT_BLOCK may override it on redeployment. */
const deploymentBlockFromEnv = env.VITE_DEPLOYMENT_BLOCK;
export const DEPLOYMENT_BLOCK: bigint =
  deploymentBlockFromEnv && /^\d+$/.test(deploymentBlockFromEnv.trim())
    ? BigInt(deploymentBlockFromEnv.trim()) : 168414804n;
/** Seeded pair addresses from the Robinhood deployment; pools are also
 *  resolved on-chain through the factory (getPair). */
export const PAIRS = {
  'SOUL/WETH': '0x32387680e5f397589f81b04cb3c357dbad7b3b0c' as Address,
  'SOUL/tUSDC': '0xfc0ecebed20ab4fb28ce647c2b19150e833aabed' as Address,
  'SOUL/tUSDT': '0xfc479ffc966cf66859b48c17962d0de53e237eb9' as Address,
  'tUSDC/tUSDT': '0xf819e0dfcb3adc08d0fdb1d3eddca1cd27f23e82' as Address,
  'WETH/tUSDC': '0xffd3183c606df48c36e25b105f55277197bba4e6' as Address,
  'SOUL/tWBTC': '0xe9e664e6dc02138c607c3192e04906cc2bd2d395' as Address,
  'SOUL/tLINK': '0x09a2b171e96a1f5effe8fe52e2954390087fcd8d' as Address,
} as const;
/** Contract addresses: Robinhood Chain Testnet deployment defaults,
 *  overridable via VITE_* env vars. Public addresses only. */
export const CONTRACTS = {
  factory: envAddr(env.VITE_FACTORY_ADDRESS, '0x05a825f522d25b81fa1103b0d83dccd0eff3316d' as Address),
  router: envAddr(env.VITE_ROUTER_ADDRESS, '0x1539d8dcb05a591bc5e3378920db7b5fc86b5dcf' as Address),
  faucet: envAddr(env.VITE_FAUCET_ADDRESS, '0x616e7d0b53f147051604bb2d84ba867b58847c65' as Address),
  // FaucetV2 (0.01 SOUL, 24h cooldown), deployed on Robinhood Chain Testnet.
  faucetV2: envAddr(env.VITE_FAUCET_V2_ADDRESS, '0x5c2ea80cd39c1f5d1964ac7bbd351d4a07430f53' as Address),
  soul: envAddr(env.VITE_SOUL_ADDRESS, '0x8e7f514b6184546bcafd5e71ec29ea3ccc9a15bb' as Address),
  weth: envAddr(env.VITE_WETH_ADDRESS, '0xe51d6f4c933fca9e68cde22c364f8ef0fda7b5e8' as Address),
  tusdc: envAddr(env.VITE_TUSDC_ADDRESS, '0xbd24806aeec0a85c7430dc7760b8bcdd29fbbf6e' as Address),
  tusdt: envAddr(env.VITE_TUSDT_ADDRESS, '0x3e5d0c1a9bf84ab380f7f7fcbf9e1b471ae8e5ef' as Address),
  tdai: envAddr(env.VITE_TDAI_ADDRESS, '0x248f2e7de84b47d8abb07796543712c115f31208' as Address),
  twbtc: envAddr(env.VITE_TWBTC_ADDRESS, '0x521b88df8c2c73453f68519a32d46aa708848183' as Address),
  tlink: envAddr(env.VITE_TLINK_ADDRESS, '0xa68a78671dcaa43242a9748a4fca329b77482d07' as Address),
  points: envAddr(env.VITE_POINTS_ADDRESS, '0xfaa1198ba1260dc5832669f309be3ff30ee7d7ed' as Address),
  staking: envAddr(env.VITE_STAKING_ADDRESS, '0xf9faad7bc8f1d184b6fe23d3587f4c64842b17f3' as Address),
  checkin: envAddr(env.VITE_CHECKIN_ADDRESS, '0x29ad95a0b464078994d7ef8a76289924ec89ded4' as Address),
  tokenFactory: envAddr(env.VITE_TOKEN_FACTORY_ADDRESS, '0x224a7a7f48928ed8b96e13569778fbf77ded9c74' as Address),
  launchpad: envAddr(env.VITE_LAUNCHPAD_ADDRESS, '0x091e9a04aad767a7d89ddc667711a94352891981' as Address),
  locker: envAddr(env.VITE_LOCKER_ADDRESS, '0xef3a82f83375c5430c49cb759f9c65fb278e3eaf' as Address),
  moderation: envAddr(env.VITE_MODERATION_ADDRESS, '0xafd122e295cdb5057662e80c0a9b583b60ae593a' as Address),
  escrow: envAddr(env.VITE_ESCROW_ADDRESS, '0x5328030dc0c4a7b23e3e868cd81cc3427a6c8987' as Address),
  badges: envAddr(env.VITE_BADGES_ADDRESS, '0x2476a53e4ba803165b1c3d23dc9c10d510e7ebdb' as Address),
  // LuminaFutures (150x) + fUSDT, deployed on Robinhood Chain Testnet.
  futures: envAddr(env.VITE_FUTURES_ADDRESS, '0x285e0bc2f154a1b24ab347a64ff5a25888a0dd8f' as Address),
  fusdt: envAddr(env.VITE_FUSDT_ADDRESS, '0xbab60ebf901a9ac8369404b11e3319891e8b8ae9' as Address),
} as const;
export type ContractKey = keyof typeof CONTRACTS;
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

/** Active faucet: FaucetV2 when configured, otherwise the legacy faucet. */
export const ACTIVE_FAUCET: Address = CONTRACTS.faucetV2 !== ZERO ? CONTRACTS.faucetV2 : CONTRACTS.faucet;
export const faucetIsV2 = CONTRACTS.faucetV2 !== ZERO;

/** Project owner / deployer wallet (public address only — never a key/seed). */
export const OWNER_ADDRESS: Address = envAddr(
  env.VITE_OWNER_ADDRESS || '0x42633262a611ca54ef0c1b984fe822cb9a3af38c',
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
  /** Wallet-only token (no DEX pool): shown in the wallet / send flow,
   *  never in the swap/pools token picker. */
  walletOnly?: boolean;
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
  // Futures USDT (fUSDT): the coin the futures faucet pays and futures
  // withdrawals land in the wallet as. Wallet-only — it has no DEX pool,
  // so the swap/pools picker excludes it (see TokenPicker).
  { symbol: 'USDT', name: 'Futures USDT (test)', decimals: 6, address: CONTRACTS.fusdt, color: '#26A17B', glyph: '₮', walletOnly: true },
];
export const ALL_TOKENS: Token[] = BUILTIN_TOKENS;
/** Token display name in ONE language (symbol stays as-is). */
const TOKEN_NAMES_AR: Record<string, string> = {
  SOUL: 'روح لومينا (تجريبي)', ETH: 'إيثيريوم (تجريبي)', WETH: 'إيثيريوم مغلف (تجريبي)',
  tUSDC: 'دولار تجريبي', tUSDT: 'تيثر تجريبي', tDAI: 'داي تجريبي',
  tWBTC: 'بيتكوين مغلف تجريبي', tLINK: 'Chainlink تجريبي', USDT: 'USDT العقود الآجلة (تجريبي)',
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

/* ---------------- Rewards / staking constants (mirror contracts) ---------------- */
export const STAKE_TIERS = [
  { tier: 0, days: 0, aprBps: 500, multiplierBps: 10000 },
  { tier: 1, days: 30, aprBps: 1200, multiplierBps: 15000 },
  { tier: 2, days: 60, aprBps: 2000, multiplierBps: 20000 },
  { tier: 3, days: 90, aprBps: 3000, multiplierBps: 30000 },
  { tier: 4, days: 120, aprBps: 4500, multiplierBps: 40000 },
] as const;
export const VOLUME_THRESHOLD_TUSDC = 10000;
export const POINTS_PER_THRESHOLD = 10;
/** Check-in points schedule [regular, day 7/15, day 30]. */
export const CHECKIN_SCHEDULE: [number, number, number] = [10, 50, 100];
export const utcDay = (ms = Date.now()): number => Math.floor(ms / 86400000);
export function pointsForCycleDay(cycleDay: number, schedule: [number, number, number] = CHECKIN_SCHEDULE): number {
  if (cycleDay === 30) return schedule[2];
  if (cycleDay === 7 || cycleDay === 15) return schedule[1];
  return schedule[0];
}
export const cycleDayOfStreak = (streak: number): number => (streak <= 0 ? 0 : ((streak - 1) % 30) + 1);
/** Estimated network fee shown for a faucet claim (ETH). */
export const FAUCET_EST_FEE_ETH = '0.00021';
/** Reference price in tUSDC per token (display valuation only, from
 *  SOUL_REF: 1 SOUL = 1 ETH = 3,000 tUSDC; stables 1:1). */
export const refPriceTusdc = (sym: TokenSymbol): number => {
  switch (sym) {
    case 'SOUL': case 'ETH': case 'WETH': return SOUL_REF.tusdc;
    case 'tUSDC': case 'tUSDT': case 'tDAI': case 'USDT': return 1;
    case 'tWBTC': return SOUL_REF.tusdc / SOUL_REF.twbtc;
    case 'tLINK': return SOUL_REF.tusdc / SOUL_REF.tlink;
    default: return 0;
  }
};
