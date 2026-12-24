/**
 * Futures (perpetuals) — LOCAL testnet simulation.
 *
 * There is NO futures contract deployed for this platform (checked
 * contracts/ and the web config: factory/router/staking/launchpad/
 * points/checkin/badges/moderation/escrow/faucets only). Until a
 * futures contract exists and is audited, this section is an honest
 * local simulation, labeled as such everywhere it appears:
 *  - prices are simulated reference prices with a small random walk,
 *    NOT a live market feed;
 *  - balances, the 1,000 USDT daily faucet, positions, fees, stop-loss
 *    / take-profit and liquidations are local state per wallet on this
 *    device — no transaction is sent on-chain and nothing here has
 *    real value.
 * Opening/closing still goes through the same confirmation form as
 * every other action, with the fee shown before confirming.
 *
 * Volume points (local, labeled as such in the UI): every cumulative
 * 50,000 USDT of futures trading volume — opening notional plus
 * closing notional, per wallet on this device — earns 10 local
 * points. These are NOT on-chain points: they are never added to the
 * LuminaPoints contract balance or the leaderboard, because no
 * futures contract exists to verify the volume on-chain.
 */

export interface FuturesCoin {
  symbol: string; nameEn: string; nameAr: string;
  /** Simulated reference price in USDT at first load. */
  refPrice: number;
  /** Per-tick volatility (fraction). */
  vol: number;
  decimals: number;
}
/** The 20 futures markets (incl. gold XAU, BTC, ETH). */
export const FUTURES_COINS: FuturesCoin[] = [
  { symbol: 'BTC', nameEn: 'Bitcoin', nameAr: 'بيتكوين', refPrice: 97400, vol: 0.0016, decimals: 1 },
  { symbol: 'ETH', nameEn: 'Ethereum', nameAr: 'إيثيريوم', refPrice: 3420, vol: 0.002, decimals: 2 },
  { symbol: 'XAU', nameEn: 'Gold', nameAr: 'الذهب', refPrice: 2645, vol: 0.0007, decimals: 2 },
  { symbol: 'SOL', nameEn: 'Solana', nameAr: 'سولانا', refPrice: 214, vol: 0.0028, decimals: 2 },
  { symbol: 'XRP', nameEn: 'XRP', nameAr: 'ريبل', refPrice: 2.35, vol: 0.0026, decimals: 4 },
  { symbol: 'DOGE', nameEn: 'Dogecoin', nameAr: 'دوجكوين', refPrice: 0.32, vol: 0.0034, decimals: 4 },
  { symbol: 'ADA', nameEn: 'Cardano', nameAr: 'كاردانو', refPrice: 0.98, vol: 0.0028, decimals: 4 },
  { symbol: 'LINK', nameEn: 'Chainlink', nameAr: 'تشين لينك', refPrice: 22.4, vol: 0.003, decimals: 3 },
  { symbol: 'AVAX', nameEn: 'Avalanche', nameAr: 'أفالانش', refPrice: 38.5, vol: 0.003, decimals: 3 },
  { symbol: 'DOT', nameEn: 'Polkadot', nameAr: 'بولكادوت', refPrice: 7.1, vol: 0.0028, decimals: 3 },
  { symbol: 'POL', nameEn: 'Polygon', nameAr: 'بوليجون', refPrice: 0.46, vol: 0.0032, decimals: 4 },
  { symbol: 'LTC', nameEn: 'Litecoin', nameAr: 'لايتكوين', refPrice: 104, vol: 0.0024, decimals: 2 },
  { symbol: 'BCH', nameEn: 'Bitcoin Cash', nameAr: 'بيتكوين كاش', refPrice: 452, vol: 0.0026, decimals: 2 },
  { symbol: 'NEAR', nameEn: 'NEAR Protocol', nameAr: 'نير', refPrice: 5.05, vol: 0.0032, decimals: 3 },
  { symbol: 'UNI', nameEn: 'Uniswap', nameAr: 'يونيسواب', refPrice: 13.6, vol: 0.0032, decimals: 3 },
  { symbol: 'ATOM', nameEn: 'Cosmos', nameAr: 'كوزموس', refPrice: 6.8, vol: 0.0028, decimals: 3 },
  { symbol: 'XLM', nameEn: 'Stellar', nameAr: 'ستيلر', refPrice: 0.44, vol: 0.003, decimals: 4 },
  { symbol: 'FIL', nameEn: 'Filecoin', nameAr: 'فايل كوين', refPrice: 5.2, vol: 0.0032, decimals: 3 },
  { symbol: 'ARB', nameEn: 'Arbitrum', nameAr: 'أربيترم', refPrice: 0.78, vol: 0.0036, decimals: 4 },
  { symbol: 'OP', nameEn: 'Optimism', nameAr: 'أوبتيمزم', refPrice: 1.72, vol: 0.0036, decimals: 4 },
];
export const coinOf = (symbol: string): FuturesCoin =>
  FUTURES_COINS.find((c) => c.symbol === symbol) ?? FUTURES_COINS[0] as FuturesCoin;

export const FUTURES_FAUCET_USDT = 1000;
export const FUTURES_FAUCET_COOLDOWN_MS = 24 * 60 * 60 * 1000;
/** Taker-style fee on open and on close: 0.05% of notional. */
export const FUTURES_FEE_RATE = 0.0005;
export const FUTURES_MAX_LEVERAGE = 150;
/** Volume points: every cumulative 50,000 USDT of open+close notional
 *  (per wallet, local) earns 10 local points. */
export const FUTURES_VOLUME_POINTS_THRESHOLD_USDT = 50000;
export const FUTURES_VOLUME_POINTS_PER_THRESHOLD = 10;
/** Maintenance margin fraction used for the liquidation estimate. */
export const MAINTENANCE_MARGIN_RATE = 0.005;

export type Direction = 'long' | 'short';
export interface FuturesPosition {
  id: string;
  symbol: string;
  direction: Direction;
  leverage: number;
  /** Margin locked for this position (USDT, local test balance). */
  margin: number;
  entryPrice: number;
  /** Position size in coin units (notional / entry). */
  qty: number;
  stopLoss: number | null;
  takeProfit: number | null;
  openFee: number;
  openedAt: number;
}
export interface FuturesHistoryItem {
  id: string; at: number; text: string; pnl?: number;
}
export interface FuturesState {
  balance: number; // available local test USDT
  positions: FuturesPosition[];
  lastFaucetAt: number;
  history: FuturesHistoryItem[];
  /** Cumulative open+close notional (USDT) for this wallet only. */
  cumulativeVolumeUsdt: number;
  /** Local volume points earned so far (10 per 50,000 USDT). */
  volumePoints: number;
  /** How many 50,000-USDT thresholds have already been awarded, so a
   *  threshold is never paid twice (reload / re-render / re-close). */
  volumeThresholdsAwarded: number;
}
export const EMPTY_FUTURES: FuturesState = {
  balance: 0, positions: [], lastFaucetAt: 0, history: [],
  cumulativeVolumeUsdt: 0, volumePoints: 0, volumeThresholdsAwarded: 0,
};

const stateKey = (address: string) => `lsaix.futures.v1.${address.toLowerCase()}`;
const num = (v: unknown, fallback = 0): number =>
  typeof v === 'number' && Number.isFinite(v) ? v : fallback;

export function loadFuturesState(address: string | null): FuturesState {
  if (!address) return EMPTY_FUTURES;
  try {
    const raw = localStorage.getItem(stateKey(address));
    if (!raw) return EMPTY_FUTURES;
    const p = JSON.parse(raw) as Partial<FuturesState>;
    const positions = Array.isArray(p.positions) ? p.positions.filter((x) =>
      x && typeof x.symbol === 'string'
      && FUTURES_COINS.some((c) => c.symbol === x.symbol)
      && (x.direction === 'long' || x.direction === 'short')
      && num(x.margin) > 0 && num(x.entryPrice) > 0 && num(x.qty) > 0
      && num(x.leverage) >= 1).slice(0, 50).map((x) => ({
      id: String(x.id), symbol: x.symbol, direction: x.direction,
      leverage: Math.min(FUTURES_MAX_LEVERAGE, Math.max(1, num(x.leverage, 1))),
      margin: num(x.margin), entryPrice: num(x.entryPrice), qty: num(x.qty),
      stopLoss: num(x.stopLoss) > 0 ? num(x.stopLoss) : null,
      takeProfit: num(x.takeProfit) > 0 ? num(x.takeProfit) : null,
      openFee: num(x.openFee), openedAt: num(x.openedAt),
    })) : [];
    // Volume points reconcile from the cumulative volume (the source
    // of truth): thresholds already crossed count as awarded exactly
    // once, whatever a tampered/legacy stored counter says. States
    // saved before volume points existed start at 0 — past volume was
    // never recorded and is not reconstructed or double-counted.
    const cumulativeVolumeUsdt = Math.max(0, num(p.cumulativeVolumeUsdt));
    const volumeThresholdsAwarded = Math.floor(
      (cumulativeVolumeUsdt + 1e-6) / FUTURES_VOLUME_POINTS_THRESHOLD_USDT);
    return {
      balance: Math.max(0, num(p.balance)),
      positions,
      lastFaucetAt: Math.max(0, num(p.lastFaucetAt)),
      history: Array.isArray(p.history) ? p.history.filter((h) =>
        h && typeof h.text === 'string' && Number.isFinite(h.at)).slice(0, 100) : [],
      cumulativeVolumeUsdt,
      volumePoints: volumeThresholdsAwarded * FUTURES_VOLUME_POINTS_PER_THRESHOLD,
      volumeThresholdsAwarded,
    };
  } catch { return EMPTY_FUTURES; }
}
export function saveFuturesState(address: string, state: FuturesState): void {
  try { localStorage.setItem(stateKey(address), JSON.stringify(state)); } catch { /* ignore */ }
}

/* ---- Simulated prices (persisted so positions keep continuity) ---- */
const PRICE_KEY = 'lsaix.futures.prices.v1';
export type PriceMap = Record<string, number>;
export function loadPrices(): PriceMap {
  const base: PriceMap = Object.fromEntries(FUTURES_COINS.map((c) => [c.symbol, c.refPrice]));
  try {
    const raw = localStorage.getItem(PRICE_KEY);
    if (!raw) return base;
    const p = JSON.parse(raw) as PriceMap;
    for (const c of FUTURES_COINS) {
      const v = p[c.symbol];
      // Reject corrupted / wildly drifted stored prices.
      if (typeof v === 'number' && Number.isFinite(v)
        && v > c.refPrice / 20 && v < c.refPrice * 20) base[c.symbol] = v;
    }
    return base;
  } catch { return base; }
}
export function savePrices(prices: PriceMap): void {
  try { localStorage.setItem(PRICE_KEY, JSON.stringify(prices)); } catch { /* ignore */ }
}
/** One simulated tick: small random walk per coin, gently mean-reverting
 *  toward the reference price so the simulation stays sane. */
export function tickPrices(prices: PriceMap, rand: () => number = Math.random): PriceMap {
  const next: PriceMap = { ...prices };
  for (const c of FUTURES_COINS) {
    const cur = prices[c.symbol] ?? c.refPrice;
    const shock = (rand() * 2 - 1) * c.vol;
    const reversion = (c.refPrice - cur) / c.refPrice * 0.002;
    next[c.symbol] = Math.max(cur * (1 + shock + reversion), c.refPrice / 50);
  }
  return next;
}

/* ---- Position math (pure; unit-tested) ---- */
export const notionalOf = (margin: number, leverage: number): number => margin * leverage;
export const feeOf = (notional: number): number => notional * FUTURES_FEE_RATE;
export const qtyOf = (margin: number, leverage: number, price: number): number =>
  price > 0 ? notionalOf(margin, leverage) / price : 0;

/** Unrealized PnL in USDT at `mark` (before closing fee). */
export function pnlOf(pos: FuturesPosition, mark: number): number {
  const diff = pos.direction === 'long' ? mark - pos.entryPrice : pos.entryPrice - mark;
  return diff * pos.qty;
}
/** Estimated liquidation price: where losses eat the margin down to the
 *  maintenance margin. Isolated-margin estimate, labeled as such. */
export function liquidationPrice(pos: FuturesPosition): number {
  const notional = pos.qty * pos.entryPrice;
  if (notional <= 0) return 0;
  const buffer = (pos.margin - notional * MAINTENANCE_MARGIN_RATE) / pos.qty;
  const liq = pos.direction === 'long'
    ? pos.entryPrice - buffer : pos.entryPrice + buffer;
  return Math.max(liq, 0);
}
export const isLiquidated = (pos: FuturesPosition, mark: number): boolean => {
  const liq = liquidationPrice(pos);
  return pos.direction === 'long' ? mark <= liq : mark >= liq;
};
/** Which protective trigger (if any) the mark price has crossed. */
export function triggeredExit(
  pos: FuturesPosition, mark: number,
): 'stopLoss' | 'takeProfit' | 'liquidation' | null {
  if (isLiquidated(pos, mark)) return 'liquidation';
  if (pos.stopLoss !== null
    && (pos.direction === 'long' ? mark <= pos.stopLoss : mark >= pos.stopLoss)) {
    return 'stopLoss';
  }
  if (pos.takeProfit !== null
    && (pos.direction === 'long' ? mark >= pos.takeProfit : mark <= pos.takeProfit)) {
    return 'takeProfit';
  }
  return null;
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

/** Faucet: ready-at timestamp and whether a claim is allowed now. */
export const faucetReadyAt = (state: FuturesState): number =>
  state.lastFaucetAt > 0 ? state.lastFaucetAt + FUTURES_FAUCET_COOLDOWN_MS : 0;
export const canClaimFaucet = (state: FuturesState, now: number): boolean =>
  now >= faucetReadyAt(state);

/* ---- Volume points (pure; unit-tested) ---- */
export interface FuturesVolumeProgress {
  cumulativeVolumeUsdt: number;
  volumePoints: number;
  thresholdsAwarded: number;
  /** Volume counted toward the next 10 points (0 .. 50,000). */
  intoThresholdUsdt: number;
  remainingUsdt: number;
  /** 0..100 toward the next threshold. */
  pct: number;
}
export function futuresVolumeProgress(state: FuturesState): FuturesVolumeProgress {
  const cumulativeVolumeUsdt = Math.max(0, num(state.cumulativeVolumeUsdt));
  const thresholdsAwarded = Math.max(0, Math.floor(num(state.volumeThresholdsAwarded)));
  const intoThresholdUsdt = Math.min(FUTURES_VOLUME_POINTS_THRESHOLD_USDT,
    Math.max(0, cumulativeVolumeUsdt
      - thresholdsAwarded * FUTURES_VOLUME_POINTS_THRESHOLD_USDT));
  return {
    cumulativeVolumeUsdt,
    volumePoints: Math.max(0, num(state.volumePoints)),
    thresholdsAwarded,
    intoThresholdUsdt,
    remainingUsdt: FUTURES_VOLUME_POINTS_THRESHOLD_USDT - intoThresholdUsdt,
    pct: (intoThresholdUsdt / FUTURES_VOLUME_POINTS_THRESHOLD_USDT) * 100,
  };
}
/** Record one open or close notional (USDT) against this wallet's
 *  cumulative volume. Awards 10 local points for each 50,000-USDT
 *  threshold newly crossed — possibly several at once — and never
 *  re-awards a threshold already counted in
 *  `volumeThresholdsAwarded`. Invalid/non-positive volume is ignored. */
export function recordFuturesVolume(
  state: FuturesState, notionalUsdt: number,
): { state: FuturesState; volumeAddedUsdt: number; pointsAwarded: number; thresholdsCrossed: number } {
  const added = Number.isFinite(notionalUsdt) && notionalUsdt > 0 ? notionalUsdt : 0;
  if (added <= 0) {
    return { state, volumeAddedUsdt: 0, pointsAwarded: 0, thresholdsCrossed: 0 };
  }
  const cumulativeVolumeUsdt = Math.max(0, num(state.cumulativeVolumeUsdt)) + added;
  const awardedBefore = Math.max(0, Math.floor(num(state.volumeThresholdsAwarded)));
  // Small epsilon so qty*price float dust just under an exact
  // threshold (e.g. 49,999.999999) still counts as crossing it.
  const thresholdsNow = Math.floor(
    (cumulativeVolumeUsdt + 1e-6) / FUTURES_VOLUME_POINTS_THRESHOLD_USDT);
  const thresholdsCrossed = Math.max(0, thresholdsNow - awardedBefore);
  const pointsAwarded = thresholdsCrossed * FUTURES_VOLUME_POINTS_PER_THRESHOLD;
  return {
    state: {
      ...state,
      cumulativeVolumeUsdt,
      volumeThresholdsAwarded: Math.max(awardedBefore, thresholdsNow),
      volumePoints: Math.max(0, num(state.volumePoints)) + pointsAwarded,
    },
    volumeAddedUsdt: added, pointsAwarded, thresholdsCrossed,
  };
}

/** Close `fraction` (0..1] of a position at `mark`. Returns the next
 *  state and the realized PnL net of the closing fee. A liquidation
 *  close loses at most the (fraction of) margin. The closing
 *  notional (closeQty × mark) is recorded as trading volume for the
 *  volume points — including partial, stop-loss/take-profit and
 *  liquidation closes, since every close path goes through here. */
export function closePosition(
  state: FuturesState, id: string, mark: number,
  fraction = 1, liquidated = false,
): {
  state: FuturesState; realized: number; closeFee: number;
  volumeUsdt: number; pointsAwarded: number;
} | null {
  const pos = state.positions.find((p) => p.id === id);
  if (!pos) return null;
  const f = Math.min(1, Math.max(0.01, fraction));
  const closeQty = pos.qty * f;
  const closeMargin = pos.margin * f;
  const closeFee = liquidated ? 0 : feeOf(closeQty * mark);
  let gross = pnlOf({ ...pos, qty: closeQty }, mark);
  if (liquidated) gross = -closeMargin;
  gross = Math.max(gross, -closeMargin); // isolated margin: cannot lose more
  const realized = gross - closeFee;
  const returned = Math.max(0, closeMargin + realized);
  const positions = f >= 1
    ? state.positions.filter((p) => p.id !== id)
    : state.positions.map((p) => (p.id === id
      ? { ...p, qty: p.qty - closeQty, margin: p.margin - closeMargin } : p));
  const volumeUsdt = mark > 0 ? closeQty * mark : 0;
  const vol = recordFuturesVolume(
    { ...state, balance: state.balance + returned, positions }, volumeUsdt);
  return {
    state: vol.state, realized, closeFee,
    volumeUsdt: vol.volumeAddedUsdt, pointsAwarded: vol.pointsAwarded,
  };
}
