import type { Address } from 'viem';

/** LuminaSouls DEX web config. Sepolia (11155111) is the ONLY trading chain;
 *  Ethereum mainnet is shown for reference and hard-locked for value transfer.
 *  Live Sepolia deployment (block 12391590, 2026-12-22) is baked in; VITE_* env vars override.
 *  No keys/seeds/secrets in config: the user's local wallet (recovery
 *  phrase, encrypted on-device) is created/recovered in the browser. */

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
  { id: 11155111, nameAr: 'Ethereum Sepolia (اختبار)', nameEn: 'Ethereum Sepolia (testnet)', rpcUrl: SEPOLIA_RPC, explorer: 'https://sepolia.etherscan.io', testnet: true, tradingEnabled: true },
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
  "futures": "0xcaaa98753e11951373d9a6ada9a4492f73a101c7",
  "fusdt": "0xd5e16aeec585ed8dc3df564ff56045f7cc96bdda",
  "checkin": "0xb6586f11f522551c483c18d1b7c51fd5c3df9d86",
  "locker": "0x1b9528ccb4c590fee8984a70f5df0f0b4df41977",
  "escrow": "0x4bc89c1daaebc71f1fe873221dfbd0b71ebc11c6"
} as const;
export const DEPLOYMENT_BLOCK = 12391590n;
export const PAIRS = {
  "SOUL_WETH": "0x838ceaad408c46c5e35c6adc106bc4481fbada78",
  "SOUL_tUSDC": "0x73f2259ad9a69e2d9bea60e5c3ec1694b6f1e000",
  "SOUL_tUSDT": "0x10f2877a0800c53122e7830e7f27af4f2907eb97",
  "tUSDC_tUSDT": "0xb59393a1586af1bba981afb606c7e35460ef1085",
  "WETH_tUSDC": "0x57db32911b7f2e67b439d30139b142cd4b84a4d0",
  "SOUL_tWBTC": "0xf49fa8126e41db912e6056eec8c4fe1ff5714444",
  "SOUL_tLINK": "0x7775c56944e5fdf826e938ca6e8e8744d74049da"
} as const;
export const CONTRACTS = {
  factory: envAddr(env.VITE_FACTORY_ADDRESS || DEPLOYED.factory),
  router: envAddr(env.VITE_ROUTER_ADDRESS || DEPLOYED.router),
  faucet: envAddr(env.VITE_FAUCET_ADDRESS || DEPLOYED.faucet),
  // FaucetV2 deployed by the owner (2026-12-23): 0.01 SOUL only, funded
  // balance, 24h cooldown. Baked in as the default active faucet;
  // VITE_FAUCET_V2_ADDRESS can still override it.
  faucetV2: envAddr(env.VITE_FAUCET_V2_ADDRESS || DEPLOYED.faucetV2),
  soul: envAddr(env.VITE_SOUL_ADDRESS || DEPLOYED.soul),
  weth: envAddr(env.VITE_WETH_ADDRESS || DEPLOYED.weth),
  tusdc: envAddr(env.VITE_TUSDC_ADDRESS || DEPLOYED.tusdc),
  tusdt: envAddr(env.VITE_TUSDT_ADDRESS || DEPLOYED.tusdt),
  tdai: envAddr(env.VITE_TDAI_ADDRESS || DEPLOYED.tdai),
  twbtc: envAddr(env.VITE_TWBTC_ADDRESS || DEPLOYED.twbtc),
  tlink: envAddr(env.VITE_TLINK_ADDRESS || DEPLOYED.tlink),
  points: envAddr(env.VITE_POINTS_ADDRESS || DEPLOYED.points),
  staking: envAddr(env.VITE_STAKING_ADDRESS || DEPLOYED.staking),
  checkin: envAddr(env.VITE_CHECKIN_ADDRESS || DEPLOYED.checkin),
  tokenFactory: envAddr(env.VITE_TOKEN_FACTORY_ADDRESS || DEPLOYED.tokenFactory),
  launchpad: envAddr(env.VITE_LAUNCHPAD_ADDRESS || DEPLOYED.launchpad),
  locker: envAddr(env.VITE_LOCKER_ADDRESS || DEPLOYED.locker),
  moderation: envAddr(env.VITE_MODERATION_ADDRESS || DEPLOYED.moderation),
  escrow: envAddr(env.VITE_ESCROW_ADDRESS || DEPLOYED.escrow),
  badges: envAddr(env.VITE_BADGES_ADDRESS || DEPLOYED.badges),
  // LuminaFutures + fUSDT deployed on Sepolia by the owner
  // (2026-12-24); baked in as defaults, env can still override.
  futures: envAddr(env.VITE_FUTURES_ADDRESS || DEPLOYED.futures),
  fusdt: envAddr(env.VITE_FUSDT_ADDRESS || DEPLOYED.fusdt),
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
/** Token display name in ONE language (symbol stays as-is). */
const TOKEN_NAMES_AR: Record<string, string> = {
  SOUL: 'روح لومينا (تجريبي)', ETH: 'Ethereum Sepolia (تجريبي)', WETH: 'إيثيريوم مغلف (تجريبي)',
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
/* Brand/UI images are embedded data URIs (see ../assets/images) so they
 * render on static hosts even when binary asset files are not uploaded. */
export { LOGO_IMAGE } from '../assets/logo';
