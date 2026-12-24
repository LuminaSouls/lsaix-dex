/**
 * Futures (perpetuals) market constants + pure math for the
 * LuminaFutures contract on Robinhood Chain Testnet. Balances,
 * positions, faucet and volume points all live on-chain
 * (lib/futuresOnchain.ts); this module only holds the market list,
 * fee/leverage constants and display estimates (qty, liquidation
 * price, volume-points progress) computed from contract values.
 */

export interface FuturesCoin {
  symbol: string; nameEn: string; nameAr: string;
  /** Reference price in USDT, shown until the contract price loads. */
  refPrice: number;
  decimals: number;
}
/** The 20 futures markets (incl. gold XAU, BTC, ETH). */
export const FUTURES_COINS: FuturesCoin[] = [
  { symbol: 'BTC', nameEn: 'Bitcoin', nameAr: 'بيتكوين', refPrice: 97400, decimals: 1 },
  { symbol: 'ETH', nameEn: 'Ethereum', nameAr: 'إيثيريوم', refPrice: 3420, decimals: 2 },
  { symbol: 'XAU', nameEn: 'Gold', nameAr: 'الذهب', refPrice: 2645, decimals: 2 },
  { symbol: 'SOL', nameEn: 'Solana', nameAr: 'سولانا', refPrice: 214, decimals: 2 },
  { symbol: 'XRP', nameEn: 'XRP', nameAr: 'ريبل', refPrice: 2.35, decimals: 4 },
  { symbol: 'DOGE', nameEn: 'Dogecoin', nameAr: 'دوجكوين', refPrice: 0.32, decimals: 4 },
  { symbol: 'ADA', nameEn: 'Cardano', nameAr: 'كاردانو', refPrice: 0.98, decimals: 4 },
  { symbol: 'LINK', nameEn: 'Chainlink', nameAr: 'تشين لينك', refPrice: 22.4, decimals: 3 },
  { symbol: 'AVAX', nameEn: 'Avalanche', nameAr: 'أفالانش', refPrice: 38.5, decimals: 3 },
  { symbol: 'DOT', nameEn: 'Polkadot', nameAr: 'بولكادوت', refPrice: 7.1, decimals: 3 },
  { symbol: 'POL', nameEn: 'Polygon', nameAr: 'بوليجون', refPrice: 0.46, decimals: 4 },
  { symbol: 'LTC', nameEn: 'Litecoin', nameAr: 'لايتكوين', refPrice: 104, decimals: 2 },
  { symbol: 'BCH', nameEn: 'Bitcoin Cash', nameAr: 'بيتكوين كاش', refPrice: 452, decimals: 2 },
  { symbol: 'NEAR', nameEn: 'NEAR Protocol', nameAr: 'نير', refPrice: 5.05, decimals: 3 },
  { symbol: 'UNI', nameEn: 'Uniswap', nameAr: 'يونيسواب', refPrice: 13.6, decimals: 3 },
  { symbol: 'ATOM', nameEn: 'Cosmos', nameAr: 'كوزموس', refPrice: 6.8, decimals: 3 },
  { symbol: 'XLM', nameEn: 'Stellar', nameAr: 'ستيلر', refPrice: 0.44, decimals: 4 },
  { symbol: 'FIL', nameEn: 'Filecoin', nameAr: 'فايل كوين', refPrice: 5.2, decimals: 3 },
  { symbol: 'ARB', nameEn: 'Arbitrum', nameAr: 'أربيترم', refPrice: 0.78, decimals: 4 },
  { symbol: 'OP', nameEn: 'Optimism', nameAr: 'أوبتيمزم', refPrice: 1.72, decimals: 4 },
];
export const coinOf = (symbol: string): FuturesCoin =>
  FUTURES_COINS.find((c) => c.symbol === symbol) ?? FUTURES_COINS[0] as FuturesCoin;

export const FUTURES_FAUCET_USDT = 1000;
export const FUTURES_FAUCET_COOLDOWN_MS = 24 * 60 * 60 * 1000;
/** Taker-style fee on open and on close: 0.05% of notional. */
export const FUTURES_FEE_RATE = 0.0005;
export const FUTURES_MAX_LEVERAGE = 150;
/** Volume points: every cumulative 50,000 USDT of open+close notional
 *  earns 10 points, recorded by the contract. */
export const FUTURES_VOLUME_POINTS_THRESHOLD_USDT = 50000;
export const FUTURES_VOLUME_POINTS_PER_THRESHOLD = 10;
/** Maintenance margin fraction used for the liquidation estimate. */
export const MAINTENANCE_MARGIN_RATE = 0.005;

export type Direction = 'long' | 'short';
export type PriceMap = Record<string, number>;

/** A market order must fill at the live market price, never at a
 *  stale contract reference price (the deployed contract seeded
 *  BTC at 97,400 while the live market was ~47,100). Execution is
 *  on-chain at the contract price, which the oracle keeper syncs
 *  to the live market; the UI therefore previews the entry at the
 *  live price and refuses to send the open transaction while the
 *  contract price diverges from live by more than this fraction —
 *  the fill would not be the price the user saw. */
export const LIVE_PRICE_MAX_DIVERGENCE = 0.005; // 0.5%
export const priceDivergence = (live: number, contract: number): number =>
  live > 0 && contract > 0 ? Math.abs(live - contract) / contract : Infinity;
export const isPriceSynced = (live: number, contract: number): boolean =>
  priceDivergence(live, contract) <= LIVE_PRICE_MAX_DIVERGENCE;

/* ---- Position math (pure) ---- */
export const notionalOf = (margin: number, leverage: number): number => margin * leverage;
export const feeOf = (notional: number): number => notional * FUTURES_FEE_RATE;
export const qtyOf = (margin: number, leverage: number, price: number): number =>
  price > 0 ? notionalOf(margin, leverage) / price : 0;

/** Estimated liquidation price: where losses eat the margin down to the
 *  maintenance margin. Isolated-margin estimate, labeled as such; the
 *  contract's own liquidationPrice governs open positions. */
export function liquidationPrice(
  direction: Direction, margin: number, entryPrice: number, qty: number,
): number {
  const notional = qty * entryPrice;
  if (notional <= 0 || qty <= 0) return 0;
  const buffer = (margin - notional * MAINTENANCE_MARGIN_RATE) / qty;
  const liq = direction === 'long' ? entryPrice - buffer : entryPrice + buffer;
  return Math.max(liq, 0);
}
/** Validate SL/TP against direction + current price. Returns an error
 *  code or null. Empty (null) is always allowed. */
export function slTpError(
  direction: Direction, price: number,
  stopLoss: number | null, takeProfit: number | null,
): 'INVALID_SL' | 'INVALID_TP' | null {
  if (stopLoss !== null && !(stopLoss > 0
    && (direction === 'long' ? stopLoss < price : stopLoss > price))) return 'INVALID_SL';
  if (takeProfit !== null && !(takeProfit > 0
    && (direction === 'long' ? takeProfit > price : takeProfit < price))) return 'INVALID_TP';
  return null;
}

/** Faucet: ready-at timestamp and whether a claim is allowed now,
 *  from the contract's lastFaucetAt (ms, 0 = never claimed). */
export const faucetReadyAt = (lastFaucetAt: number): number =>
  lastFaucetAt > 0 ? lastFaucetAt + FUTURES_FAUCET_COOLDOWN_MS : 0;
export const canClaimFaucet = (lastFaucetAt: number, now: number): boolean =>
  now >= faucetReadyAt(lastFaucetAt);

/* ---- Volume points progress (from contract counters) ---- */
export interface FuturesVolumeProgress {
  cumulativeVolumeUsdt: number;
  volumePoints: number;
  /** Volume counted toward the next 10 points (0 .. 50,000). */
  intoThresholdUsdt: number;
  remainingUsdt: number;
  /** 0..100 toward the next threshold. */
  pct: number;
}
export function futuresVolumeProgress(
  cumulativeVolumeUsdt: number, volumePoints: number,
): FuturesVolumeProgress {
  const cumulative = Number.isFinite(cumulativeVolumeUsdt)
    ? Math.max(0, cumulativeVolumeUsdt) : 0;
  const intoThresholdUsdt = cumulative % FUTURES_VOLUME_POINTS_THRESHOLD_USDT;
  return {
    cumulativeVolumeUsdt: cumulative,
    volumePoints: Number.isFinite(volumePoints) ? Math.max(0, volumePoints) : 0,
    intoThresholdUsdt,
    remainingUsdt: FUTURES_VOLUME_POINTS_THRESHOLD_USDT - intoThresholdUsdt,
    pct: (intoThresholdUsdt / FUTURES_VOLUME_POINTS_THRESHOLD_USDT) * 100,
  };
}
