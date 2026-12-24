import type { Address } from 'viem';
import { CONTRACTS } from './contracts';
import { ROBINHOOD_FAUCET_URL } from './chains';

/** Built-in symbols plus any user-imported custom token symbol. */
export type TokenSymbol = string;
export interface Token {
  symbol: TokenSymbol; name: string; decimals: number;
  address: Address | null; native?: boolean; color: string; glyph: string;
  custom?: boolean;
  /** Wallet/balance display only (no AMM pool): excluded from swap pickers. */
  walletOnly?: boolean;
}

/** All built-in tokens are Robinhood Chain Testnet TEST tokens with no real value. */
export const BUILTIN_TOKENS: Token[] = [
  { symbol: 'SOUL', name: 'Lumina Soul (test)', decimals: 18, address: CONTRACTS.soul, color: '#F5C451', glyph: '✦' },
  { symbol: 'ETH', name: 'Robinhood Chain Testnet Ether (test)', decimals: 18, address: null, native: true, color: '#9B6BFF', glyph: 'Ξ' },
  { symbol: 'WETH', name: 'Wrapped Ether (test)', decimals: 18, address: CONTRACTS.weth, color: '#c9b8e8', glyph: 'Ξ' },
  { symbol: 'tUSDC', name: 'Test USD Coin', decimals: 6, address: CONTRACTS.tusdc, color: '#6bb8ff', glyph: '$' },
  { symbol: 'tUSDT', name: 'Test Tether USD', decimals: 6, address: CONTRACTS.tusdt, color: '#4fd8b0', glyph: '₮' },
  { symbol: 'tDAI', name: 'Test Dai', decimals: 18, address: CONTRACTS.tdai, color: '#f5b84f', glyph: '◈' },
  { symbol: 'tWBTC', name: 'Test Wrapped BTC', decimals: 8, address: CONTRACTS.twbtc, color: '#ff9a3d', glyph: '₿' },
  { symbol: 'tLINK', name: 'Test Chainlink', decimals: 18, address: CONTRACTS.tlink, color: '#7a9bff', glyph: '⬡' },
  // Futures USDT (fUSDT contract): shown in the wallet/balances so faucet
  // withdrawals are visible; it has no AMM pool, so swap pickers skip it.
  { symbol: 'USDT', name: 'Futures USDT', decimals: 6, address: CONTRACTS.fusdt, color: '#26a17b', glyph: '₮', walletOnly: true },
];

/** User-imported tokens (persisted locally, registered by AppContext). */
let customTokens: Token[] = [];
export const registerCustomTokens = (list: Token[]) => { customTokens = list; };
export const getCustomTokens = (): Token[] => customTokens;
export const allTokens = (): Token[] => [...BUILTIN_TOKENS, ...customTokens];
/** Back-compat static list (built-ins only); prefer app.tokens in UI. */
export const TOKENS: Token[] = BUILTIN_TOKENS;

export const tokenBySymbol = (s: TokenSymbol): Token =>
  allTokens().find((t) => t.symbol === s) ?? BUILTIN_TOKENS[0]!;
export const tokenByAddress = (a?: string | null): Token | undefined =>
  a ? allTokens().find((t) => t.address && t.address.toLowerCase() === a.toLowerCase()) : undefined;

/** Demo / expected on-chain pools. ETH trades against WETH pools 1:1. */
export const POOL_PAIRS: [TokenSymbol, TokenSymbol][] = [
  ['SOUL', 'WETH'], ['SOUL', 'tUSDC'], ['SOUL', 'tUSDT'], ['tUSDC', 'tUSDT'],
  ['WETH', 'tUSDC'], ['SOUL', 'tWBTC'], ['SOUL', 'tLINK'], ['tUSDC', 'tDAI'],
];

/** Launch reference prices (testnet): 1 SOUL = 1 ETH = 3,000 tUSDC
 *  (ETH ref 3,000), 1 SOUL = 0.03 tWBTC, 1 SOUL = 150 tLINK. Prices move
 *  with trades. Platform trading fees are charged in SOUL (see demo.ts). */
export const SOUL_REF = { eth: 1, tusdc: 3000, twbtc: 0.03, tlink: 150 } as const;

/** Faucet claim amounts (defaults; on-chain read via getFaucetTokens when deployed). */
/** Faucet claim: 0.01 SOUL (the core token) once every 24h. The user pays
 *  the ETH network fee, so they need an ETH balance first. */
export const FAUCET_AMOUNTS: { symbol: TokenSymbol; amount: string }[] = [
  { symbol: 'SOUL', amount: '0.01' },
];

/** Official Robinhood Chain Testnet ETH faucet (for gas). */
export const GAS_FAUCETS: { name: string; url: string }[] = [
  { name: 'Robinhood Chain Testnet Faucet', url: ROBINHOOD_FAUCET_URL },
];

/** Platform trading fee: 2.5% default, admin-capped at 5% (500 bps), always
 *  collected in SOUL to the project wallet. */
export const DEFAULT_FEE_BPS = 250;
export const MAX_FEE_BPS = 500;

/** Token display name in ONE language (symbol stays as-is). */
const TOKEN_NAMES_AR: Record<string, string> = {
  SOUL: 'روح لومينا (تجريبي)', ETH: 'Robinhood Chain Testnet (تجريبي)', WETH: 'إيثيريوم مغلف (تجريبي)',
  tUSDC: 'دولار تجريبي', tUSDT: 'تيثر تجريبي', tDAI: 'داي تجريبي',
  tWBTC: 'بيتكوين مغلف تجريبي', tLINK: 'Chainlink تجريبي', USDT: 'USDT العقود الآجلة (تجريبي)',
};
export const tokenDisplayName = (t: { symbol: string; name: string }, lang: string): string =>
  lang === 'ar' ? (TOKEN_NAMES_AR[t.symbol] ?? t.name) : t.name;
