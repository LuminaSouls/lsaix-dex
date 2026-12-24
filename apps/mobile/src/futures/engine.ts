/**
 * Futures (perpetual-style) TESTNET section — local simulation only.
 *
 * There is NO deployed futures contract for this project (checked
 * contracts/contracts, contracts/deployments and src/config/contracts:
 * no futures/perpetual contract or address exists). So positions, the
 * USDT balance and the daily faucet live ONLY on this device, keyed by
 * wallet address, and are labeled testnet/local everywhere in the UI.
 * Nothing here is on-chain, no real funds, and mark prices are local
 * reference prices with a small deterministic drift — NOT live market
 * prices and NOT an oracle. Do not present this as on-chain trading.
 */
export interface FuturesCoin {
  symbol: string; name: string; basePrice: number; // reference USDT price
}
/** Exactly 20 markets, incl. gold (XAU), Bitcoin and Ethereum. */
export const FUTURES_COINS: FuturesCoin[] = [
  { symbol: 'XAU', name: 'Gold', basePrice: 2650 },
  { symbol: 'BTC', name: 'Bitcoin', basePrice: 97000 },
  { symbol: 'ETH', name: 'Ethereum', basePrice: 3400 },
  { symbol: 'SOL', name: 'Solana', basePrice: 210 },
  { symbol: 'XRP', name: 'XRP', basePrice: 2.4 },
  { symbol: 'DOGE', name: 'Dogecoin', basePrice: 0.32 },
  { symbol: 'ADA', name: 'Cardano', basePrice: 0.95 },
  { symbol: 'LINK', name: 'Chainlink', basePrice: 22 },
  { symbol: 'LTC', name: 'Litecoin', basePrice: 105 },
  { symbol: 'BCH', name: 'Bitcoin Cash', basePrice: 450 },
  { symbol: 'DOT', name: 'Polkadot', basePrice: 7.2 },
  { symbol: 'AVAX', name: 'Avalanche', basePrice: 38 },
  { symbol: 'NEAR', name: 'NEAR Protocol', basePrice: 5.1 },
  { symbol: 'UNI', name: 'Uniswap', basePrice: 13.5 },
  { symbol: 'ATOM', name: 'Cosmos', basePrice: 6.8 },
  { symbol: 'XLM', name: 'Stellar', basePrice: 0.44 },
  { symbol: 'ETC', name: 'Ethereum Classic', basePrice: 27 },
  { symbol: 'FIL', name: 'Filecoin', basePrice: 5.4 },
  { symbol: 'APT', name: 'Aptos', basePrice: 8.6 },
  { symbol: 'ARB', name: 'Arbitrum', basePrice: 0.78 },
];
export const coinBySymbol = (symbol: string): FuturesCoin =>
  FUTURES_COINS.find((c) => c.symbol === symbol) ?? (FUTURES_COINS[0] as FuturesCoin);

/** Simulated mark price: reference price with a slow deterministic drift
 *  (±~1.2%) so PnL moves during testing. Labeled simulated in the UI. */
export function markPrice(symbol: string, atMs: number = Date.now()): number {
  const coin = coinBySymbol(symbol);
  const seed = [...symbol].reduce((a, ch) => a + ch.charCodeAt(0), 0);
  const t = atMs / 60_000; // minutes
  const drift = Math.sin(t / 17 + seed) * 0.008 + Math.sin(t / 5.3 + seed * 2) * 0.004;
  return coin.basePrice * (1 + drift);
}

export type FuturesSide = 'long' | 'short';
export interface FuturesPosition {
  id: string; symbol: string; side: FuturesSide;
  margin: number;      // USDT test margin locked
  leverage: number;    // 1..MAX_LEVERAGE
  entryPrice: number;
  stopLoss: number | null;
  takeProfit: number | null;
  openedAt: number;
}
export interface FuturesHistoryEntry {
  id: string;
  kind: 'open' | 'close' | 'faucet' | 'points';
  symbol?: string; side?: FuturesSide;
  notional?: number; pnl?: number; fee?: number; points?: number;
  at: number;
}
export interface FuturesState {
  balance: number;           // free test USDT (local only)
  lastFaucetAt: number;      // ms epoch, 0 = never claimed
  positions: FuturesPosition[];
  cumulativeVolume: number;  // USDT notional, open + close, this wallet only
  futuresPoints: number;     // granted: 10 per full 50,000 volume, once each
  history: FuturesHistoryEntry[]; // this wallet only, newest first
}
export const emptyFuturesState = (): FuturesState => ({
  balance: 0, lastFaucetAt: 0, positions: [],
  cumulativeVolume: 0, futuresPoints: 0, history: [],
});

/** Futures volume points: every full 50,000 USDT of cumulative futures
 *  trading volume (open notional + close notional) grants 10 points,
 *  once per threshold crossed — never twice for the same threshold. */
export const FUTURES_VOLUME_PER_POINTS = 50_000;
export const FUTURES_POINTS_PER_THRESHOLD = 10;
export const futuresPointsForVolume = (volume: number): number =>
  Math.floor(Math.max(0, volume) / FUTURES_VOLUME_PER_POINTS)
  * FUTURES_POINTS_PER_THRESHOLD;
export interface FuturesVolumeProgress {
  cumulativeVolume: number; futuresPoints: number;
  intoThreshold: number; remaining: number; progress01: number;
}
export function futuresVolumeProgress(
  state: Pick<FuturesState, 'cumulativeVolume' | 'futuresPoints'>,
): FuturesVolumeProgress {
  const cumulativeVolume = Math.max(0, state.cumulativeVolume || 0);
  const intoThreshold = cumulativeVolume % FUTURES_VOLUME_PER_POINTS;
  return {
    cumulativeVolume,
    futuresPoints: Math.max(state.futuresPoints || 0,
      futuresPointsForVolume(cumulativeVolume)),
    intoThreshold,
    remaining: FUTURES_VOLUME_PER_POINTS - intoThreshold,
    progress01: intoThreshold / FUTURES_VOLUME_PER_POINTS,
  };
}
const pushHistory = (
  state: FuturesState, entry: Omit<FuturesHistoryEntry, 'id'>,
): FuturesHistoryEntry[] => [{
  ...entry, id: `${entry.at}-${Math.random().toString(36).slice(2, 9)}`,
}, ...(state.history ?? [])].slice(0, 100);
/** Add traded notional to this wallet's cumulative volume and grant
 *  10 points for each NEW 50,000 threshold crossed (delta only, so
 *  re-saving/reloading can never grant the same threshold twice). */
function addVolume(
  state: FuturesState, notional: number, at: number,
): { state: FuturesState; pointsGranted: number } {
  const before = Math.max(state.futuresPoints || 0,
    futuresPointsForVolume(state.cumulativeVolume || 0));
  const cumulativeVolume = (state.cumulativeVolume || 0) + Math.max(0, notional);
  const futuresPoints = Math.max(before, futuresPointsForVolume(cumulativeVolume));
  const pointsGranted = futuresPoints - before;
  let next: FuturesState = { ...state, cumulativeVolume, futuresPoints };
  if (pointsGranted > 0) {
    next = { ...next, history: pushHistory(next,
      { kind: 'points', points: pointsGranted, at }) };
  }
  return { state: next, pointsGranted };
}

export const FAUCET_USDT = 1000;
export const FAUCET_COOLDOWN_MS = 24 * 3600_000;
export const MAX_LEVERAGE = 150;
export const FEE_RATE = 0.0005;        // 0.05% of notional, open + close
export const MAINTENANCE_RATE = 0.005; // 0.5% of notional

export const notionalOf = (p: Pick<FuturesPosition, 'margin' | 'leverage'>): number =>
  p.margin * p.leverage;
export const feeFor = (notional: number): number => notional * FEE_RATE;

/** Unrealized PnL in USDT at a mark price (before close fee). */
export function pnlAt(p: FuturesPosition, mark: number): number {
  const dir = p.side === 'long' ? 1 : -1;
  return dir * ((mark - p.entryPrice) / p.entryPrice) * notionalOf(p);
}
/** Isolated-margin liquidation price (maintenance margin included). */
export function liquidationPrice(p: Pick<FuturesPosition, 'side' | 'entryPrice' | 'leverage'>): number {
  const move = 1 / p.leverage - MAINTENANCE_RATE;
  return p.side === 'long'
    ? p.entryPrice * (1 - move)
    : p.entryPrice * (1 + move);
}
export const isLiquidated = (p: FuturesPosition, mark: number): boolean =>
  p.side === 'long' ? mark <= liquidationPrice(p) : mark >= liquidationPrice(p);
export type TriggerKind = 'liquidation' | 'stopLoss' | 'takeProfit';
export function triggerAt(p: FuturesPosition, mark: number): TriggerKind | null {
  if (isLiquidated(p, mark)) return 'liquidation';
  if (p.stopLoss !== null
    && (p.side === 'long' ? mark <= p.stopLoss : mark >= p.stopLoss)) return 'stopLoss';
  if (p.takeProfit !== null
    && (p.side === 'long' ? mark >= p.takeProfit : mark <= p.takeProfit)) return 'takeProfit';
  return null;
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

/** ms until the next faucet claim is allowed (0 = claimable now). */
export const faucetWaitMs = (state: FuturesState, now: number = Date.now()): number =>
  state.lastFaucetAt > 0
    ? Math.max(0, state.lastFaucetAt + FAUCET_COOLDOWN_MS - now)
    : 0;

export function claimFuturesFaucet(
  state: FuturesState, now: number = Date.now(),
): FuturesState {
  if (faucetWaitMs(state, now) > 0) throw new Error('FUTURES_FAUCET_COOLDOWN');
  const next = { ...state, balance: state.balance + FAUCET_USDT, lastFaucetAt: now };
  return { ...next, history: pushHistory(next,
    { kind: 'faucet', notional: FAUCET_USDT, at: now }) };
}

export interface OpenParams {
  symbol: string; side: FuturesSide; margin: number; leverage: number;
  stopLoss: number | null; takeProfit: number | null;
}
export function openPosition(
  state: FuturesState, params: OpenParams, now: number = Date.now(),
): { state: FuturesState; position: FuturesPosition; fee: number;
  pointsGranted: number } {
  if (!FUTURES_COINS.some((c) => c.symbol === params.symbol)) {
    throw new Error('FUTURES_UNKNOWN_COIN');
  }
  if (!(params.margin > 0) || !Number.isFinite(params.margin)) {
    throw new Error('FUTURES_INVALID_MARGIN');
  }
  if (!Number.isInteger(params.leverage)
    || params.leverage < 1 || params.leverage > MAX_LEVERAGE) {
    throw new Error('FUTURES_INVALID_LEVERAGE');
  }
  const entryPrice = markPrice(params.symbol, now);
  const err = slTpError(params.side, entryPrice, params.stopLoss, params.takeProfit);
  if (err) throw new Error(err);
  const fee = feeFor(params.margin * params.leverage);
  if (state.balance < params.margin + fee) throw new Error('FUTURES_INSUFFICIENT_USDT');
  const position: FuturesPosition = {
    id: `${now}-${Math.random().toString(36).slice(2, 9)}`,
    symbol: params.symbol, side: params.side, margin: params.margin,
    leverage: params.leverage, entryPrice,
    stopLoss: params.stopLoss, takeProfit: params.takeProfit, openedAt: now,
  };
  const opened: FuturesState = {
    ...state,
    balance: state.balance - params.margin - fee,
    positions: [position, ...state.positions],
  };
  const withHistory = { ...opened, history: pushHistory(opened, {
    kind: 'open', symbol: position.symbol, side: position.side,
    notional: notionalOf(position), fee, at: now,
  }) };
  const vol = addVolume(withHistory, notionalOf(position), now);
  return { state: vol.state, position, fee, pointsGranted: vol.pointsGranted };
}

export interface CloseResult {
  state: FuturesState; pnl: number; fee: number; returned: number;
  kind: TriggerKind | 'manual'; pointsGranted: number;
}
/** Close at `mark` (defaults to current simulated mark). Loss is capped
 *  at the locked margin (isolated margin); liquidation returns only the
 *  maintenance remainder, floored at 0. */
export function closePosition(
  state: FuturesState, positionId: string,
  opts?: { mark?: number; kind?: TriggerKind | 'manual'; now?: number },
): CloseResult {
  const p = state.positions.find((x) => x.id === positionId);
  if (!p) throw new Error('FUTURES_POSITION_NOT_FOUND');
  const mark = opts?.mark ?? markPrice(p.symbol, opts?.now ?? Date.now());
  const kind = opts?.kind ?? 'manual';
  const fee = feeFor(notionalOf(p));
  let pnl = pnlAt(p, mark);
  let returned = p.margin + pnl - fee;
  if (kind === 'liquidation' || returned < 0) {
    returned = Math.max(0, MAINTENANCE_RATE * notionalOf(p) - fee);
    pnl = returned - p.margin + fee;
  }
  const closed: FuturesState = {
    ...state,
    balance: state.balance + returned,
    positions: state.positions.filter((x) => x.id !== positionId),
  };
  const at = opts?.now ?? Date.now();
  const withHistory = { ...closed, history: pushHistory(closed, {
    kind: 'close', symbol: p.symbol, side: p.side,
    notional: notionalOf(p), pnl, fee, at,
  }) };
  const vol = addVolume(withHistory, notionalOf(p), at);
  return {
    state: vol.state, pnl, fee, returned, kind,
    pointsGranted: vol.pointsGranted,
  };
}

/** Apply SL/TP/liquidation triggers at current marks. Returns the new
 *  state plus what fired, so the UI can log/announce it. */
export function applyTriggers(
  state: FuturesState, now: number = Date.now(),
): { state: FuturesState; fired: { position: FuturesPosition; kind: TriggerKind; pnl: number;
    pointsGranted: number }[] } {
  let next = state;
  const fired: { position: FuturesPosition; kind: TriggerKind; pnl: number;
    pointsGranted: number }[] = [];
  for (const p of state.positions) {
    const mark = markPrice(p.symbol, now);
    const kind = triggerAt(p, mark);
    if (!kind) continue;
    const exitMark = kind === 'stopLoss' && p.stopLoss !== null ? p.stopLoss
      : kind === 'takeProfit' && p.takeProfit !== null ? p.takeProfit
        : mark;
    const r = closePosition(next, p.id, { mark: exitMark, kind, now });
    next = r.state;
    fired.push({ position: p, kind, pnl: r.pnl, pointsGranted: r.pointsGranted });
  }
  return { state: next, fired };
}
