/**
 * Per-wallet persistence for the local testnet futures simulation.
 * Keyed by wallet address so switching wallets never mixes balances,
 * faucet cooldowns or positions. No secrets are stored here.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  emptyFuturesState, futuresPointsForVolume, FUTURES_COINS, MAX_LEVERAGE,
  type FuturesHistoryEntry, type FuturesPosition, type FuturesState,
} from './engine';

const keyFor = (address: string): string =>
  `lsaix.futures.v1.${address.toLowerCase()}`;

const cleanPosition = (v: unknown): FuturesPosition | null => {
  const p = (v ?? {}) as Partial<FuturesPosition>;
  if (typeof p.id !== 'string' || !p.id) return null;
  if (!FUTURES_COINS.some((c) => c.symbol === p.symbol)) return null;
  if (p.side !== 'long' && p.side !== 'short') return null;
  if (!(Number(p.margin) > 0) || !(Number(p.entryPrice) > 0)) return null;
  const leverage = Number(p.leverage);
  if (!Number.isInteger(leverage) || leverage < 1 || leverage > MAX_LEVERAGE) return null;
  const priceOrNull = (x: unknown): number | null =>
    x === null || x === undefined ? null : Number(x) > 0 ? Number(x) : null;
  return {
    id: p.id, symbol: p.symbol as string, side: p.side,
    margin: Number(p.margin), leverage, entryPrice: Number(p.entryPrice),
    stopLoss: priceOrNull(p.stopLoss), takeProfit: priceOrNull(p.takeProfit),
    openedAt: Number.isFinite(Number(p.openedAt)) ? Number(p.openedAt) : 0,
  };
};

const cleanHistory = (v: unknown): FuturesHistoryEntry[] => {
  if (!Array.isArray(v)) return [];
  const out: FuturesHistoryEntry[] = [];
  for (const raw of v.slice(0, 100)) {
    const e = (raw ?? {}) as Partial<FuturesHistoryEntry>;
    if (typeof e.id !== 'string' || !e.id) continue;
    if (e.kind !== 'open' && e.kind !== 'close'
      && e.kind !== 'faucet' && e.kind !== 'points') continue;
    const num = (x: unknown) => (Number.isFinite(Number(x)) ? Number(x) : undefined);
    out.push({
      id: e.id, kind: e.kind,
      symbol: FUTURES_COINS.some((c) => c.symbol === e.symbol) ? e.symbol : undefined,
      side: e.side === 'long' || e.side === 'short' ? e.side : undefined,
      notional: num(e.notional), pnl: num(e.pnl), fee: num(e.fee),
      points: num(e.points), at: num(e.at) ?? 0,
    });
  }
  return out;
};

export async function loadFuturesState(address: string): Promise<FuturesState> {
  try {
    const raw = await AsyncStorage.getItem(keyFor(address));
    if (!raw) return emptyFuturesState();
    const p = JSON.parse(raw) as Partial<FuturesState>;
    const cumulativeVolume = Number.isFinite(Number(p.cumulativeVolume))
      && Number(p.cumulativeVolume) >= 0 ? Number(p.cumulativeVolume) : 0;
    return {
      balance: Number.isFinite(Number(p.balance)) && Number(p.balance) >= 0
        ? Number(p.balance) : 0,
      lastFaucetAt: Number.isFinite(Number(p.lastFaucetAt)) ? Number(p.lastFaucetAt) : 0,
      positions: Array.isArray(p.positions)
        ? p.positions.map(cleanPosition).filter((x): x is FuturesPosition => !!x).slice(0, 100)
        : [],
      cumulativeVolume,
      // Reconcile once: points are a pure function of cumulative volume,
      // so a reload can never grant a threshold a second time.
      futuresPoints: Math.max(
        Number.isFinite(Number(p.futuresPoints)) && Number(p.futuresPoints) >= 0
          ? Number(p.futuresPoints) : 0,
        futuresPointsForVolume(cumulativeVolume)),
      history: cleanHistory(p.history),
    };
  } catch { return emptyFuturesState(); }
}

export async function saveFuturesState(
  address: string, state: FuturesState,
): Promise<void> {
  await AsyncStorage.setItem(keyFor(address), JSON.stringify(state))
    .catch(() => undefined);
}
