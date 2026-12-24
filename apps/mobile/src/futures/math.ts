/**
 * Pure LuminaFutures contract math + constants (Robinhood Chain Testnet).
 * No chain/RN imports, so scripts/check-all.ts can exercise it directly;
 * src/futures/onchain.ts re-exports everything here for the screens.
 */
export const FUTURES_MARKET_ORDER = ['BTC', 'ETH', 'XAU', 'SOL', 'XRP', 'DOGE', 'ADA', 'LINK', 'AVAX', 'DOT', 'POL', 'LTC', 'BCH', 'NEAR', 'UNI', 'ATOM', 'XLM', 'FIL', 'ARB', 'OP'] as const;

/** Contract constants (LuminaFutures.sol). */
export const FUTURES_FAUCET_USDT = 1000;
export const FUTURES_FAUCET_COOLDOWN_MS = 24 * 3600_000;
export const FUTURES_MAX_LEVERAGE = 150;
export const FUTURES_FEE_RATE = 0.0005; // 0.05% of notional, open + close
export const FUTURES_VOLUME_PER_POINTS = 50_000;
export const FUTURES_POINTS_PER_THRESHOLD = 10;
export const FUTURES_MAINTENANCE_RATE = 0.005; // 0.5% of notional
export type FuturesSide = 'long' | 'short';
/** Fallback market labels (id order) until markets(i) reads land. */
export const FUTURES_COINS: { symbol: string; name: string }[] =
  FUTURES_MARKET_ORDER.map((symbol) => ({ symbol, name: symbol }));
/** Isolated-margin liquidation price (maintenance margin included). */
export function liquidationPrice(p: { side: FuturesSide; entryPrice: number; leverage: number }): number {
  const move = 1 / p.leverage - FUTURES_MAINTENANCE_RATE;
  return p.side === 'long'
    ? p.entryPrice * (1 - move)
    : p.entryPrice * (1 + move);
}
/** Validate SL/TP direction vs side/entry. Returns an error code or null. */
export function slTpError(
  side: FuturesSide, entry: number, stopLoss: number | null, takeProfit: number | null,
): string | null {
  if (stopLoss !== null && !(stopLoss > 0)) return 'FUTURES_INVALID_SLTP';
  if (takeProfit !== null && !(takeProfit > 0)) return 'FUTURES_INVALID_SLTP';
  if (side === 'long') {
    if (stopLoss !== null && stopLoss >= entry) return 'FUTURES_SL_ABOVE_ENTRY';
    if (takeProfit !== null && takeProfit <= entry) return 'FUTURES_TP_BELOW_ENTRY';
  } else {
    if (stopLoss !== null && stopLoss <= entry) return 'FUTURES_SL_BELOW_ENTRY';
    if (takeProfit !== null && takeProfit >= entry) return 'FUTURES_TP_ABOVE_ENTRY';
  }
  return null;
}
/** Futures volume points progress from on-chain cumulative volume:
 *  every full 50,000 USDT of volume grants 10 points. */
export interface FuturesVolumeProgress {
  cumulativeVolume: number; futuresPoints: number;
  intoThreshold: number; remaining: number; progress01: number;
}
export function futuresVolumeProgress(
  cumulativeVolume: number, futuresPoints: number,
): FuturesVolumeProgress {
  const volume = Math.max(0, cumulativeVolume || 0);
  const intoThreshold = volume % FUTURES_VOLUME_PER_POINTS;
  return {
    cumulativeVolume: volume,
    futuresPoints: Math.max(futuresPoints || 0,
      Math.floor(volume / FUTURES_VOLUME_PER_POINTS) * FUTURES_POINTS_PER_THRESHOLD),
    intoThreshold,
    remaining: FUTURES_VOLUME_PER_POINTS - intoThreshold,
    progress01: intoThreshold / FUTURES_VOLUME_PER_POINTS,
  };
}

/** ms until the next faucet claim is allowed (0 = claimable now). */
export const futuresFaucetWaitMs = (lastFaucetAtMs: number, now: number = Date.now()): number =>
  lastFaucetAtMs > 0 ? Math.max(0, lastFaucetAtMs + FUTURES_FAUCET_COOLDOWN_MS - now) : 0;
