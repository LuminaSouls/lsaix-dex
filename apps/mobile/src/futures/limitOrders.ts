/**
 * Limit orders for the futures screen (mobile).
 *
 * The deployed LuminaFutures contract only opens positions at the
 * current contract price (market orders) — it has no on-chain limit
 * order book. A limit order here is therefore saved on this device,
 * per wallet, and becomes executable when the contract price reaches
 * the limit price (long: price <= limit, short: price >= limit).
 * Execution is the normal open-position transaction, confirmed by
 * the user in the accept/reject form; nothing is signed silently and
 * no margin leaves the futures balance until execution. The reserved
 * margin of open limit orders is subtracted from the available
 * balance in the form so the same USDT is not promised twice.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

export interface LimitOrder {
  id: string;
  symbol: string;
  direction: 'long' | 'short';
  limitPrice: number;
  margin: number;
  leverage: number;
  stopLoss: number | null;
  takeProfit: number | null;
  createdAt: number;
}

const keyFor = (address: string): string =>
  `lsaix.futures.limitOrders.v1.${address.toLowerCase()}`;

const clean = (v: unknown): LimitOrder | null => {
  const o = (v ?? {}) as Partial<LimitOrder>;
  if (typeof o.id !== 'string' || !o.id) return null;
  if (typeof o.symbol !== 'string' || !o.symbol) return null;
  if (o.direction !== 'long' && o.direction !== 'short') return null;
  if (!(Number(o.limitPrice) > 0) || !(Number(o.margin) > 0)) return null;
  const leverage = Number(o.leverage);
  if (!Number.isInteger(leverage) || leverage < 1 || leverage > 150) return null;
  const priceOrNull = (x: unknown): number | null =>
    x === null || x === undefined ? null : Number(x) > 0 ? Number(x) : null;
  return {
    id: o.id, symbol: o.symbol, direction: o.direction,
    limitPrice: Number(o.limitPrice), margin: Number(o.margin), leverage,
    stopLoss: priceOrNull(o.stopLoss), takeProfit: priceOrNull(o.takeProfit),
    createdAt: Number.isFinite(Number(o.createdAt)) ? Number(o.createdAt) : 0,
  };
};

export async function loadLimitOrders(address: string | null): Promise<LimitOrder[]> {
  if (!address) return [];
  try {
    const raw = JSON.parse(await AsyncStorage.getItem(keyFor(address)) ?? '[]') as unknown;
    if (!Array.isArray(raw)) return [];
    return raw.map(clean).filter((x): x is LimitOrder => !!x).slice(0, 50);
  } catch { return []; }
}

export async function saveLimitOrders(
  address: string, orders: LimitOrder[],
): Promise<void> {
  await AsyncStorage.setItem(keyFor(address), JSON.stringify(orders.slice(0, 50)))
    .catch(() => undefined);
}

/** True when the contract price has reached the order's limit price. */
export const limitReached = (o: LimitOrder, price: number): boolean =>
  price > 0 && (o.direction === 'long' ? price <= o.limitPrice : price >= o.limitPrice);
