/**
 * Live market data for the futures screen (Binance-style):
 * candlesticks + 24h change (no order book) from Binance's public
 * USD-M futures REST API (no key). Market orders fill at this live
 * price: execution is on-chain at the LuminaFutures contract price,
 * which the oracle keeper syncs to the live market, and the UI
 * refuses to open while the two diverge (isPriceSynced).
 * Any fetch failure returns null and the UI falls back to the
 * contract reference price (never fabricated candles presented live).
 */
export interface Candle { t: number; o: number; h: number; l: number; c: number; v: number }
export interface MarketSnapshot {
  candles: Candle[];
  lastPrice: number; changePct24h: number | null;
}
export type CandleInterval = '1m' | '5m' | '15m' | '30m' | '1h' | '4h' | '1d';
export const CANDLE_INTERVALS: CandleInterval[] = ['1m', '5m', '15m', '30m', '1h', '4h', '1d'];

/** Binance USD-M symbol for each of our 20 markets. */
export const binanceSymbol = (symbol: string): string => `${symbol}USDT`;
/** Fallback pairs so EVERY listed market gets live candles even
 *  where Binance names the pair differently (gold, POL ex-MATIC). */
const FALLBACKS: Record<string, string[]> = {
  XAU: ['XAUUSDT', 'PAXGUSDT'],
  POL: ['POLUSDT', 'MATICUSDT'],
};
export const binanceCandidates = (symbol: string): string[] =>
  FALLBACKS[symbol] ?? [binanceSymbol(symbol)];

const BASE = 'https://fapi.binance.com/fapi/v1';
async function getJson(path: string): Promise<unknown> {
  const ctrl = new AbortController();
  const id = setTimeout(() => ctrl.abort(), 8000);
  try {
    const r = await fetch(`${BASE}${path}`, { signal: ctrl.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.json() as unknown;
  } finally { clearTimeout(id); }
}

export async function fetchMarketSnapshot(
  symbol: string, interval: CandleInterval,
): Promise<MarketSnapshot | null> {
  for (const pair of binanceCandidates(symbol)) {
    const snap = await fetchSnapshotForPair(pair, interval);
    if (snap) return snap;
  }
  return null;
}

async function fetchSnapshotForPair(
  pair: string, interval: CandleInterval,
): Promise<MarketSnapshot | null> {
  try {
    const [klines, ticker] = await Promise.all([
      getJson(`/klines?symbol=${pair}&interval=${interval}&limit=120`),
      getJson(`/ticker/24hr?symbol=${pair}`).catch(() => null),
    ]);
    if (!Array.isArray(klines) || klines.length === 0) return null;
    const candles: Candle[] = klines.map((k) => {
      const row = k as unknown[];
      return {
        t: Number(row[0]), o: Number(row[1]), h: Number(row[2]),
        l: Number(row[3]), c: Number(row[4]), v: Number(row[5]),
      };
    }).filter((c) => [c.o, c.h, c.l, c.c].every((n) => Number.isFinite(n) && n > 0));
    if (candles.length === 0) return null;
    const tk = ticker as { priceChangePercent?: string } | null;
    return {
      candles,
      lastPrice: candles[candles.length - 1]!.c,
      changePct24h: tk?.priceChangePercent !== undefined
        ? Number(tk.priceChangePercent) : null,
    };
  } catch { return null; }
}

/** 24h change for the market-picker list (one call, best effort). */
export async function fetchChanges24h(symbols: string[]): Promise<Record<string, number>> {
  try {
    const wanted = symbols.map(binanceSymbol);
    const rows = await getJson(
      `/ticker/24hr?symbols=${encodeURIComponent(JSON.stringify(wanted))}`) as
      { symbol: string; priceChangePercent: string }[];
    const out: Record<string, number> = {};
    for (const r of rows) out[r.symbol.replace(/USDT$/, '')] = Number(r.priceChangePercent);
    return out;
  } catch { return {}; }
}

/** Live last prices for every listed market in ONE Binance call
 *  (ticker/price), so open-position cards tick with the real market
 *  between contract-price polls. Fallback pairs (gold, POL) are
 *  fetched individually only when the primary pair is missing.
 *  Returns {} on failure — the UI keeps the last known prices and
 *  never fabricates a live price. */
export async function fetchLivePrices(
  symbols: string[],
): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  try {
    const wanted = symbols.map(binanceSymbol);
    const rows = await getJson(
      `/ticker/price?symbols=${encodeURIComponent(JSON.stringify(wanted))}`) as
      { symbol: string; price: string }[];
    for (const r of rows) {
      const sym = r.symbol.replace(/USDT$/, '');
      const price = Number(r.price);
      if (Number.isFinite(price) && price > 0) out[sym] = price;
    }
  } catch { /* fall through to per-symbol fallbacks below */ }
  for (const sym of symbols) {
    if (out[sym]) continue;
    for (const pair of binanceCandidates(sym).slice(1)) {
      try {
        const row = await getJson(`/ticker/price?symbol=${pair}`) as { price: string };
        const price = Number(row.price);
        if (Number.isFinite(price) && price > 0) { out[sym] = price; break; }
      } catch { /* keep missing */ }
    }
  }
  return out;
}
