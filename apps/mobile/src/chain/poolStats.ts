/** Pool TVL / 24h volume from live chain data (display only).
 *
 *  USD prices are derived from the pools' own reserves: BFS over the pool
 *  graph seeded with tUSDC = $1, so SOUL/WETH/tUSDT/tDAI/tWBTC/tLINK are
 *  priced through whichever pools connect them to tUSDC (ETH = WETH).
 *  A token with no path to tUSDC (or only empty pools) stays unpriced and
 *  its pools show "—" rather than an invented number.
 *
 *  24h volume sums LuminaPair Swap events over the last 24h of blocks,
 *  valuing each swap's input side at CURRENT reserve prices (approximate:
 *  historical prices are not reconstructed). The scan is chunked at 5,000
 *  blocks with bounded parallelism and cached in memory for 5 minutes;
 *  as the chain ages the 24h window is ~500k blocks (~100 chunks), so the
 *  cache is what keeps the pools page from rescanning on every render.
 *
 *  LP fee yield is contractually 0%: LuminaPair has no pair-level swap
 *  fee (see contracts/contracts/LuminaPair.sol); the platform's 2.5% fee
 *  is charged in SOUL by the router to the project wallet (feeTo). The UI
 *  shows 0.00% with an explicit note — never an invented APR.
 *
 *  Mirrored in apps/web/src/lib/poolStats.ts — keep the logic in sync. */
import { keccak256, parseAbiItem, toBytes, type Address } from 'viem';
import { DEPLOYMENT_BLOCK } from '../config/contracts';
import { tokenBySymbol, type TokenSymbol } from '../config/tokens';
import { publicClient as clientFor } from './client';

const publicClient = clientFor(46630);

export interface PoolStatsPool {
  pair: Address; a: TokenSymbol; b: TokenSymbol;
  reserveA: bigint; reserveB: bigint;
  /** True when token `a` is the pair contract's token0 (Swap event order). */
  aIsToken0: boolean;
}

const human = (raw: bigint, sym: TokenSymbol): number =>
  Number(raw) / 10 ** tokenBySymbol(sym).decimals;
const norm = (sym: TokenSymbol): TokenSymbol => (sym === 'ETH' ? 'WETH' : sym);

/** USD price per token from pool reserves, BFS from tUSDC = 1.
 *  Shortest path wins; conflicting longer paths (arbitrage) are ignored. */
export function poolUsdPrices(pools: PoolStatsPool[]): Map<string, number> {
  const prices = new Map<string, number>([['tUSDC', 1]]);
  const queue: string[] = ['tUSDC'];
  while (queue.length) {
    const sym = queue.shift()!;
    const price = prices.get(sym)!;
    for (const p of pools) {
      const a = norm(p.a), b = norm(p.b);
      if (p.reserveA <= 0n || p.reserveB <= 0n) continue;
      // price(other) = price(sym) * reserve(sym) / reserve(other)
      if (a === sym && !prices.has(b)) {
        prices.set(b, price * human(p.reserveA, p.a) / human(p.reserveB, p.b));
        queue.push(b);
      } else if (b === sym && !prices.has(a)) {
        prices.set(a, price * human(p.reserveB, p.b) / human(p.reserveA, p.a));
        queue.push(a);
      }
    }
  }
  if (prices.has('WETH')) prices.set('ETH', prices.get('WETH')!);
  return prices;
}

/** TVL in USD, or null when either side has no reserve-derived price. */
export function poolTvlUsd(pool: PoolStatsPool, prices: Map<string, number>): number | null {
  const pa = prices.get(norm(pool.a)), pb = prices.get(norm(pool.b));
  if (pa === undefined || pb === undefined) return null;
  return human(pool.reserveA, pool.a) * pa + human(pool.reserveB, pool.b) * pb;
}

const SWAP_TOPIC = keccak256(toBytes('Swap(address,uint256,uint256,uint256,uint256,address)'));
const SWAP_EVENT = parseAbiItem(
  'event Swap(address indexed sender, uint256 amount0In, uint256 amount1In, uint256 amount0Out, uint256 amount1Out, address indexed to)');
const CHUNK = 5000n;
const PARALLEL = 8;
const CACHE_MS = 5 * 60 * 1000;
type RawLog = { address: string; data: string; topics: string[] };
const word = (data: string, i: number): bigint =>
  BigInt(`0x${data.slice(2 + i * 64, 2 + (i + 1) * 64) || '0'}`);

/** First block at/after `targetTs`, binary-searched between the deployment
 *  block (floor) and the chain head. */
async function blockAtOrAfter(targetTs: bigint, latest: bigint): Promise<bigint> {
  let lo = DEPLOYMENT_BLOCK > 0n ? DEPLOYMENT_BLOCK : 0n;
  if (lo >= latest) return latest;
  const loTs = (await publicClient.getBlock({ blockNumber: lo })).timestamp;
  if (loTs >= targetTs) return lo;
  let hi = latest;
  while (lo + 1n < hi) {
    const mid = (lo + hi) / 2n;
    const ts = (await publicClient.getBlock({ blockNumber: mid })).timestamp;
    if (ts >= targetTs) hi = mid; else lo = mid;
  }
  return hi;
}

async function scanVolumes24h(
  pools: PoolStatsPool[], prices: Map<string, number>,
): Promise<Map<string, number | null>> {
  const out = new Map<string, number | null>();
  const byPair = new Map<string, PoolStatsPool>();
  for (const p of pools) {
    byPair.set(p.pair.toLowerCase(), p);
    // Unpriced pool: volume is unknown ("—"), not $0.
    out.set(p.pair.toLowerCase(),
      prices.has(norm(p.a)) && prices.has(norm(p.b)) ? 0 : null);
  }
  if (!pools.length) return out;
  const head = await publicClient.getBlock({ blockTag: 'latest' });
  const from = await blockAtOrAfter(head.timestamp - 86400n, head.number);
  const ranges: [bigint, bigint][] = [];
  for (let s = from; s <= head.number; s += CHUNK)
    ranges.push([s, s + CHUNK - 1n > head.number ? head.number : s + CHUNK - 1n]);
  const addresses = pools.map((p) => p.pair);
  for (let i = 0; i < ranges.length; i += PARALLEL) {
    const batches = await Promise.all(ranges.slice(i, i + PARALLEL).map(([s, e]) =>
      // NOTE: viem getLogs has no `topics` param — passing one is silently
      // ignored and returns EVERY log of the pairs (Mint/Sync/Transfer),
      // which decoded as Swap gives garbage volume. The `event` param is
      // what actually filters by topic0; the topic check below is a
      // belt-and-braces guard so non-Swap logs can never be counted.
      publicClient.getLogs({
        address: addresses, fromBlock: s, toBlock: e, event: SWAP_EVENT,
      } as never) as unknown as Promise<RawLog[]>));
    for (const logs of batches) for (const l of logs) {
      if ((l.topics[0] ?? '').toLowerCase() !== SWAP_TOPIC) continue;
      const pool = byPair.get(l.address.toLowerCase());
      if (!pool) continue;
      const cur = out.get(pool.pair.toLowerCase());
      if (cur === null || cur === undefined) continue;
      // Swap data: amount0In, amount1In, amount0Out, amount1Out. Value the
      // input side(s) at current reserve prices.
      const sym0 = pool.aIsToken0 ? pool.a : pool.b;
      const sym1 = pool.aIsToken0 ? pool.b : pool.a;
      const usd = human(word(l.data, 0), sym0) * prices.get(norm(sym0))!
        + human(word(l.data, 1), sym1) * prices.get(norm(sym1))!;
      out.set(pool.pair.toLowerCase(), cur + usd);
    }
  }
  return out;
}

let cache: { key: string; at: number; promise: Promise<Map<string, number | null>> } | null = null;

/** 24h swap volume in USD per pool, keyed by lowercase pair address.
 *  null = unknown (unpriced token or scan failed — display "—");
 *  0 = scanned, no swaps in the last 24h (display "$0").
 *  Cached 5 minutes per pool set so renders/refreshes don't rescan. */
export function fetchPoolVolumes24h(
  pools: PoolStatsPool[], prices: Map<string, number>,
): Promise<Map<string, number | null>> {
  const key = pools.map((p) => p.pair.toLowerCase()).sort().join(',');
  if (cache && cache.key === key && Date.now() - cache.at < CACHE_MS) return cache.promise;
  const promise = scanVolumes24h(pools, prices).catch(() => {
    const out = new Map<string, number | null>();
    for (const p of pools) out.set(p.pair.toLowerCase(), null);
    return out;
  });
  cache = { key, at: Date.now(), promise };
  return promise;
}
