/** Local constant-product AMM + rewards + launchpad simulator (Demo Mode).
 *  Persisted in localStorage. No secrets. Mirrors the mobile simulator and
 *  contract math: 2.5% fee to project wallet taken from input, staking
 *  tiers/APR/multipliers, points thresholds, check-in schedule.
 *  Seeded at launch reference: 1 SOUL = 1 ETH = 3,000 tUSDC (ETH ref 3,000).
 *  Platform trading fees are collected in SOUL. */
import { keccak256, toBytes } from 'viem';
import { FAUCET_AMOUNTS, tokenBySymbol, DEFAULT_FEE_BPS, type TokenSymbol } from '../config';

export interface DemoPool { a: TokenSymbol; b: TokenSymbol; reserveA: string; reserveB: string; lpTotal: string; lpMine: string; feesUsd: number; volumeUsd24h: number; }
export interface DemoPosition { id: number; amount: string; tier: number; startTime: number; unlockTime: number; aprBps: number; lastClaimTime: number; lastPointsClaimTime: number; active: boolean; }
export interface DemoCode { hash: string; points: number; maxRedemptions: number; redeemedCount: number; expiry: number; active: boolean; redeemedByMe: boolean; }
export interface PointsLogEntry { id: string; amount: number; reason: string; at: number; }
export interface DemoRewards {
  points: number; volumeTusdc: string; pointsLog: PointsLogEntry[];
  positions: DemoPosition[]; codes: DemoCode[];
  checkin: { streak: number; lastDay: number; total: number; history: number[] };
  social: { handle: string; state: number }; // 0 none 1 pending 2 approved 3 rejected
  discord: { handle: string; state: number }; // Discord join task, independent of X
  referral: { boundReferrer: string; referrerPoints: number; inviteePoints: number;
    referrals: { invitee: string; points: number; at: number }[] };
  feesCollected: Record<string, string>; feeBps: number; faucetPaused: boolean;
  schedule: [number, number, number]; tierAprBps: number[];
}
export interface DemoLaunchedToken { symbol: string; name: string; logoUrl: string; description: string; totalSupply: string; mine: boolean; }
export interface DemoPresale {
  id: number; symbol: string; name: string; logoUrl: string; description: string; mine: boolean;
  tokensPerEth: string; listingTokensPerEth: string; softCap: string; hardCap: string;
  minContribution: string; maxContribution: string; startTime: number; endTime: number;
  liquidityBps: number; lockDays: number; raised: string; participantsBase: number;
  myContribution: string; finalized: boolean; cancelled: boolean; claimed: boolean; refunded: boolean;
}
export interface DemoLaunch { tokens: DemoLaunchedToken[]; presales: DemoPresale[]; creationFeeEth: string; projectFeeBps: number; feesCollectedEth: string; }
export interface DemoTrade { id: string; pair: string; from: string; to: string; amountIn: string; amountOut: string; at: number; mine: boolean; }
export type ModStatus = 0 | 1 | 2;
export interface DemoModRecord {
  address: string; status: ModStatus; warningCount: number;
  lastReason: string; updatedAt: number; actor: string; flagged: boolean;
}
export interface DemoModLog { id: string; action: string; address: string; reason: string; at: number; }
export type EscrowStatus = 0 | 1 | 2 | 3 | 4;
export interface DemoEscrowCase {
  id: number; user: string; reason: string; createdAt: number;
  points: number; soul: string; eth: string; status: EscrowStatus;
  appealDeadline: number; graceEndsAt: number;
  appealText?: string; evidenceURI?: string; contact?: string;
}
export interface DemoModeration {
  records: DemoModRecord[]; history: DemoModLog[];
  invalidCodeAttempts: number; cases: DemoEscrowCase[];
}
export interface DemoState {
  /** Owning wallet (lowercase address) or 'guest'. Demo state is
   *  stored per wallet: balances, points, points log, volume,
   *  check-in, social, referral, staking positions, launch
   *  contributions, faucet cooldown, trades and badges of one wallet
   *  must never show up — or be saved — under another wallet. */
  owner?: string;
  balances: Record<string, string>; pools: DemoPool[]; lastFaucetAt: number;
  rewards: DemoRewards; launch: DemoLaunch; trades: DemoTrade[];
  priceHistory: number[]; usersBase: number; txCountBase: number;
  moderation: DemoModeration;
  badges: DemoBadges;
}
const LEGACY_KEY = 'lsaix.web.demo.v2'; // pre-isolation shared key: dropped, never shown to any wallet
/** Storage owner for a wallet address ('guest' when none/invalid). */
export const demoOwnerKey = (address: string | null | undefined): string =>
  address && /^0x[0-9a-fA-F]{40}$/.test(address) ? address.toLowerCase() : 'guest';
const demoKey = (owner: string): string => `lsaix.web.demo.v3.${owner}`;
const U = (n: number, sym: TokenSymbol) =>
  (BigInt(Math.round(n * 1e6)) * 10n ** BigInt(tokenBySymbol(sym).decimals - 6)).toString();
const ETH = (n: number) => (BigInt(Math.round(n * 1e6)) * 10n ** 12n).toString();
const bigintSqrt = (v: bigint): bigint => {
  if (v <= 0n) return 0n;
  let x = v, y = (x + 1n) / 2n;
  while (y < x) { x = y; y = (x + v / x) / 2n; }
  return x;
};
const pool = (a: TokenSymbol, amtA: number, b: TokenSymbol, amtB: number, feesUsd: number, vol: number): DemoPool => {
  const rA = BigInt(U(amtA, a)), rB = BigInt(U(amtB, b));
  return { a, b, reserveA: rA.toString(), reserveB: rB.toString(), lpTotal: bigintSqrt(rA * rB).toString(), lpMine: '0', feesUsd, volumeUsd24h: vol };
};
export const STAKE_TIERS = [
  { tier: 0, days: 0, aprBps: 500, multiplierBps: 10000 },
  { tier: 1, days: 30, aprBps: 1200, multiplierBps: 15000 },
  { tier: 2, days: 60, aprBps: 2000, multiplierBps: 20000 },
  { tier: 3, days: 90, aprBps: 3000, multiplierBps: 30000 },
  { tier: 4, days: 120, aprBps: 4500, multiplierBps: 40000 },
] as const;
export const VOLUME_THRESHOLD_TUSDC = 10000;
export const POINTS_PER_THRESHOLD = 10;
export const SOCIAL_POINTS = 50;
export const DISCORD_POINTS = 50;
export const DEMO_REWARDS_POOL_SOUL = 50000;
const seedRewards = (): DemoRewards => ({
  points: 0, volumeTusdc: '0', pointsLog: [], positions: [], codes: [],
  checkin: { streak: 0, lastDay: -1, total: 0, history: [] },
  social: { handle: '', state: 0 },
  discord: { handle: '', state: 0 },
  referral: { boundReferrer: '', referrerPoints: 20, inviteePoints: 50, referrals: [] }, feesCollected: {}, feeBps: DEFAULT_FEE_BPS,
  faucetPaused: false, schedule: [10, 50, 100], tierAprBps: STAKE_TIERS.map((x) => x.aprBps),
});
function seedLaunch(): DemoLaunch {
  const now = Date.now(), day = 86400000;
  const mk = (p: Partial<DemoPresale> & Pick<DemoPresale, 'id' | 'symbol' | 'name'>): DemoPresale => ({
    logoUrl: '', description: '', mine: false,
    tokensPerEth: (100000n * 10n ** 18n).toString(), listingTokensPerEth: (80000n * 10n ** 18n).toString(),
    softCap: ETH(5), hardCap: ETH(20), minContribution: ETH(0.01), maxContribution: ETH(2),
    startTime: now - day, endTime: now + 2 * day, liquidityBps: 7000, lockDays: 180,
    raised: '0', participantsBase: 0, myContribution: '0',
    finalized: false, cancelled: false, claimed: false, refunded: false, ...p,
  });
  return {
    tokens: [
      { symbol: 'NOVA', name: 'Nova Soul (demo)', logoUrl: '', description: 'Sample demo launch', totalSupply: (10000000n * 10n ** 18n).toString(), mine: false },
      { symbol: 'ORBIT', name: 'Orbit (demo)', logoUrl: '', description: 'Sample demo launch', totalSupply: (5000000n * 10n ** 18n).toString(), mine: false },
      { symbol: 'PULSE', name: 'Pulse (demo)', logoUrl: '', description: 'Finalized demo launch, listed in Swap', totalSupply: (20000000n * 10n ** 18n).toString(), mine: false },
    ],
    presales: [
      mk({ id: 0, symbol: 'NOVA', name: 'Nova Soul (demo)', raised: ETH(6.4), participantsBase: 42, description: 'Live demo presale' }),
      mk({ id: 1, symbol: 'ORBIT', name: 'Orbit (demo)', startTime: now + day, endTime: now + 8 * day, description: 'Upcoming demo presale' }),
      mk({ id: 2, symbol: 'NOVA', name: 'Nova Soul II (demo)', startTime: now - 8 * day, endTime: now - day, raised: ETH(12), participantsBase: 87, myContribution: ETH(0.5), description: 'Succeeded, awaiting finalize (demo)' }),
      mk({ id: 3, symbol: 'ORBIT', name: 'Orbit II (demo)', startTime: now - 8 * day, endTime: now - day, raised: ETH(1.8), participantsBase: 19, myContribution: ETH(0.1), description: 'Failed demo presale — refund available' }),
      mk({ id: 4, symbol: 'PULSE', name: 'Pulse (demo)', startTime: now - 20 * day, endTime: now - 13 * day, raised: ETH(15), participantsBase: 130, finalized: true, description: 'Finalized and listed (demo)' }),
    ],
    creationFeeEth: ETH(0.01), projectFeeBps: 500, feesCollectedEth: ETH(0.35),
  };
}
/** Deterministic pseudo price history around 3000 for the SVG chart (demo). */
const seedHistory = (): number[] => {
  const out: number[] = []; let p = 2760;
  for (let i = 0; i < 48; i++) { p *= 1 + Math.sin(i * 1.7) * 0.012 + ((i * 37) % 11 - 5) * 0.0022; out.push(Math.round(p)); }
  out.push(3000); return out;
};
const seedTrades = (): DemoTrade[] => {
  const now = Date.now();
  const rows: [string, string, string, string, string, number][] = [
    ['SOUL/tUSDC', 'tUSDC', 'SOUL', '4500', '2.94', 4], ['SOUL/WETH', 'SOUL', 'ETH', '1.2', '0.58', 11],
    ['WETH/tUSDC', 'ETH', 'tUSDC', '0.8', '2341', 19], ['SOUL/tLINK', 'tLINK', 'SOUL', '300', '3.91', 27],
    ['SOUL/tUSDC', 'SOUL', 'tUSDC', '0.75', '1096', 38], ['tUSDC/tUSDT', 'tUSDC', 'tUSDT', '10000', '9750', 52],
    ['SOUL/tWBTC', 'SOUL', 'tWBTC', '2', '0.0293', 74], ['PULSE/WETH', 'ETH', 'PULSE', '0.25', '19850', 96],
  ];
  return rows.map((r, i) => ({ id: `seed-${i}`, pair: r[0], from: r[1], to: r[2], amountIn: r[3], amountOut: r[4], at: now - r[5] * 60000, mine: false }));
};
export const seedDemo = (): DemoState => ({
  balances: {
    ETH: U(2.5, 'ETH'), SOUL: U(100, 'SOUL'), WETH: U(1, 'WETH'),
    tUSDC: U(20000, 'tUSDC'), tUSDT: U(20000, 'tUSDT'), tDAI: U(20000, 'tDAI'),
    tWBTC: U(0.05, 'tWBTC'), tLINK: U(1000, 'tLINK'), PULSE: '0', NOVA: '0', ORBIT: '0',
  },
  pools: [
    pool('SOUL', 2000, 'WETH', 2000, 412, 184000), pool('SOUL', 2000, 'tUSDC', 6000000, 386, 162000),
    pool('SOUL', 2000, 'tUSDT', 6000000, 301, 121000), pool('tUSDC', 1000000, 'tUSDT', 1000000, 140, 88000),
    pool('WETH', 1000, 'tUSDC', 3000000, 268, 141000), pool('SOUL', 2000, 'tWBTC', 60, 190, 64000),
    pool('SOUL', 2000, 'tLINK', 300000, 122, 47000), pool('tUSDC', 1000000, 'tDAI', 1000000, 96, 39000),
    { a: 'PULSE', b: 'WETH', reserveA: (840000n * 10n ** 18n).toString(), reserveB: ETH(10.5), lpTotal: (2969n * 10n ** 18n).toString(), lpMine: '0', feesUsd: 54, volumeUsd24h: 21000 },
  ],
  lastFaucetAt: 0, rewards: seedRewards(), launch: seedLaunch(),
  trades: seedTrades(), priceHistory: seedHistory(), usersBase: 1284, txCountBase: 9642,
  moderation: seedModeration(), badges: seedBadges(),
});
export const seedModeration = (): DemoModeration => ({
  records: [
    { address: '0x1111111111111111111111111111111111111111', status: 1, warningCount: 2, lastReason: 'Demo: repeated invalid promo codes', updatedAt: Date.now() - 86400000, actor: 'admin (demo)', flagged: true },
    { address: '0x2222222222222222222222222222222222222222', status: 2, warningCount: 3, lastReason: 'Demo: faucet abuse / Sybil farming', updatedAt: Date.now() - 2 * 86400000, actor: 'admin (demo)', flagged: true },
  ],
  history: [], invalidCodeAttempts: 0,
  cases: [{
    id: 0, user: '0x2222222222222222222222222222222222222222',
    reason: 'Demo: faucet abuse / Sybil farming', createdAt: Date.now() - 2 * 86400000,
    points: 1250, soul: (250n * 10n ** 18n).toString(), eth: (5n * 10n ** 17n).toString(),
    status: 0, appealDeadline: Date.now() + 5 * 86400000, graceEndsAt: Date.now() + 8 * 86400000,
  }],
});
const isRawAmount = (v: unknown): v is string =>
  typeof v === 'string' && /^\d{1,40}$/.test(v);
/** Stored demo JSON is untrusted (tampered localStorage): validate shapes
 *  the UI feeds to BigInt()/rendering; reseed instead of crash-looping or
 *  showing injected balances as real. Demo is labeled simulation only. */
function isPlausibleDemo(p: DemoState): boolean {
  if (!p || typeof p !== 'object' || !p.balances || typeof p.balances !== 'object') return false;
  if (!Object.values(p.balances).every(isRawAmount)) return false;
  if (!Array.isArray(p.pools) || p.pools.length > 64) return false;
  if (!p.pools.every((x) => x && isRawAmount(x.reserveA) && isRawAmount(x.reserveB)
    && isRawAmount(x.lpTotal) && isRawAmount(x.lpMine))) return false;
  const r = p.rewards;
  if (!r || !Number.isFinite(r.points) || r.points < 0 || r.points > 1e9) return false;
  if (!Number.isInteger(r.feeBps) || r.feeBps < 0 || r.feeBps > 500) return false;
  if (!isRawAmount(r.volumeTusdc)) return false;
  if (p.launch && (!Array.isArray(p.launch.tokens) || !Array.isArray(p.launch.presales)
    || p.launch.tokens.length > 200 || p.launch.presales.length > 200)) return false;
  return true;
}
/** Load ONLY this wallet's demo state. The legacy shared demo blob
 *  (unowned) is dropped rather than attributed to whichever wallet
 *  happens to open first. */
export function loadDemo(address?: string | null): DemoState {
  const owner = demoOwnerKey(address);
  try {
    try { localStorage.removeItem(LEGACY_KEY); } catch { /* ignore */ }
    const raw = localStorage.getItem(demoKey(owner));
    if (raw && raw.length <= 2_000_000) {
      const parsed = JSON.parse(raw) as DemoState;
      const seed = seedDemo();
      parsed.balances = { ...seed.balances, ...parsed.balances };
      parsed.rewards = { ...seedRewards(), ...(parsed.rewards ?? {}) };
      if (!parsed.launch) parsed.launch = seedLaunch();
      if (!parsed.trades) parsed.trades = seedTrades();
      if (!parsed.priceHistory) parsed.priceHistory = seedHistory();
      if (!parsed.moderation || !Array.isArray(parsed.moderation.records)) parsed.moderation = seedModeration();
      if (!Array.isArray(parsed.moderation.cases)) parsed.moderation.cases = seedModeration().cases;
      parsed.badges = ensureBadges(parsed);
      if (isPlausibleDemo(parsed)) return { ...parsed, owner };
    }
  } catch { /* reseed */ }
  return { ...seedDemo(), owner };
}
/** Save under the state's OWN owner (stamped at load and preserved by
 *  every demo mutation clone), so a late async completion for wallet
 *  A can never overwrite wallet B's demo state after a switch. */
export const saveDemo = (s: DemoState, address?: string | null): void => {
  const owner = s.owner === 'guest' || (s.owner && /^0x[0-9a-f]{40}$/.test(s.owner))
    ? s.owner : demoOwnerKey(address);
  try { localStorage.setItem(demoKey(owner), JSON.stringify({ ...s, owner })); } catch { /* quota */ }
};
/** Reset only this wallet's demo state; other wallets are untouched. */
export const resetDemo = (address?: string | null): DemoState => {
  const s = { ...seedDemo(), owner: demoOwnerKey(address) };
  saveDemo(s);
  return s;
};

/* ---------------- AMM ---------------- */
export const poolKey = (a: TokenSymbol, b: TokenSymbol) => [a, b].sort().join('/');
export const findPool = (s: DemoState, a: TokenSymbol, b: TokenSymbol) =>
  s.pools.find((p) => poolKey(p.a, p.b) === poolKey(a, b));
export function quoteOut(amountIn: bigint, reserveIn: bigint, reserveOut: bigint): bigint {
  if (amountIn <= 0n || reserveIn <= 0n || reserveOut <= 0n) return 0n;
  return (amountIn * reserveOut) / (reserveIn + amountIn);
}
const clone = (s: DemoState): DemoState => JSON.parse(JSON.stringify(s)) as DemoState;
const norm = (s: TokenSymbol): TokenSymbol => (s === 'ETH' ? 'WETH' : s);
export interface Quote { amountOut: bigint; grossOut: bigint; priceImpactPct: number; midPrice: number; route: TokenSymbol[]; feeAmount: bigint; feeSoul: bigint; }
function candidateRoutes(s: DemoState, from: TokenSymbol, to: TokenSymbol): TokenSymbol[][] {
  const hubs: TokenSymbol[] = ['SOUL', 'tUSDC', 'WETH'];
  const routes: TokenSymbol[][] = [[from, to]];
  for (const h of hubs) if (h !== from && h !== to) routes.push([from, h, to]);
  for (const h1 of hubs) for (const h2 of hubs)
    if (h1 !== h2 && h1 !== from && h1 !== to && h2 !== from && h2 !== to) routes.push([from, h1, h2, to]);
  return routes.filter((r) => r.every((_, i) => i === 0 || !!findPool(s, r[i - 1]!, r[i]!)));
}
function quoteRoute(s: DemoState, route: TokenSymbol[], amountInAfterFee: bigint): { out: bigint; mid: number } | null {
  let amt = amountInAfterFee, mid = 1;
  for (let i = 1; i < route.length; i++) {
    const p = findPool(s, route[i - 1]!, route[i]!); if (!p) return null;
    const fwd = p.a === route[i - 1];
    const rIn = BigInt(fwd ? p.reserveA : p.reserveB), rOut = BigInt(fwd ? p.reserveB : p.reserveA);
    mid *= (Number(rOut) / 10 ** tokenBySymbol(route[i]!).decimals) / (Number(rIn) / 10 ** tokenBySymbol(route[i - 1]!).decimals);
    amt = quoteOut(amt, rIn, rOut);
    if (amt <= 0n) return null;
  }
  return { out: amt, mid };
}
/** Spot-convert a raw amount of `from` into raw SOUL via pool reserves
 *  (shortest route; direct SOUL pair preferred). Prices the platform fee,
 *  which is always collected in SOUL. */
export function spotToSoul(s: DemoState, fromRaw: TokenSymbol, amount: bigint): bigint {
  const from = norm(fromRaw);
  if (amount <= 0n) return 0n;
  if (from === 'SOUL') return amount;
  const routes = candidateRoutes(s, from, 'SOUL').sort((a, b) => a.length - b.length);
  for (const route of routes) {
    let num = amount, den = 1n, ok = true;
    for (let i = 1; i < route.length; i++) {
      const p = findPool(s, route[i - 1]!, route[i]!); if (!p) { ok = false; break; }
      const fwd = p.a === route[i - 1];
      const rIn = BigInt(fwd ? p.reserveA : p.reserveB), rOut = BigInt(fwd ? p.reserveB : p.reserveA);
      if (rIn <= 0n || rOut <= 0n) { ok = false; break; }
      num *= rOut; den *= rIn;
    }
    if (ok) return num / den;
  }
  return 0n;
}
/**
 * Platform fee is always paid in SOUL to the project wallet:
 * - selling SOUL: fee taken from the SOUL input (net settles in pools);
 * - buying SOUL: fee taken from the SOUL output (first-time buyers are
 *   not locked out); amountOut is net, grossOut is the pool output;
 * - any other pair: full input settles; fee = feeBps% of input value in
 *   SOUL at spot, charged on top from the user's SOUL balance.
 */
export function demoQuote(s: DemoState, fromRaw: TokenSymbol, toRaw: TokenSymbol, amountIn: bigint): Quote | null {
  const from = norm(fromRaw), to = norm(toRaw);
  if (amountIn <= 0n) return null;
  if (from === to) return { amountOut: amountIn, grossOut: amountIn, priceImpactPct: 0, midPrice: 1, route: [fromRaw, toRaw], feeAmount: 0n, feeSoul: 0n };
  const bps = BigInt(s.rewards.feeBps);
  const feeFromInput = from === 'SOUL' ? (amountIn * bps) / 10000n : 0n;
  const settleIn = amountIn - feeFromInput;
  let best: { out: bigint; mid: number; route: TokenSymbol[] } | null = null;
  for (const route of candidateRoutes(s, from, to)) {
    const q = quoteRoute(s, route, settleIn);
    if (q && (!best || q.out > best.out)) best = { ...q, route };
  }
  if (!best) return null;
  const grossOut = best.out;
  let feeSoul: bigint; let amountOut: bigint;
  if (from === 'SOUL') { feeSoul = feeFromInput; amountOut = grossOut; }
  else if (to === 'SOUL') { feeSoul = (grossOut * bps) / 10000n; amountOut = grossOut - feeSoul; }
  else { feeSoul = spotToSoul(s, from, (amountIn * bps) / 10000n); amountOut = grossOut; }
  const dIn = tokenBySymbol(from).decimals, dOut = tokenBySymbol(to).decimals;
  const exec = (Number(amountOut) / 10 ** dOut) / (Number(amountIn) / 10 ** dIn);
  const route = best.route.map((x, i) => (i === 0 ? fromRaw : i === best!.route.length - 1 ? toRaw : x));
  return { amountOut, grossOut, midPrice: best.mid, priceImpactPct: best.mid > 0 ? Math.max(0, (1 - exec / best.mid) * 100) : 0, route, feeAmount: feeSoul, feeSoul };
}
export function demoValueTusdc(s: DemoState, sym: TokenSymbol, amount: bigint): bigint {
  if (amount <= 0n) return 0n;
  // Reference valuation only (never a balance): tUSDC and futures USDT
  // are both 6-decimal dollars, valued 1:1.
  if (norm(sym) === 'tUSDC' || sym === 'USDT') return amount;
  const q = demoQuote({ ...s, rewards: { ...s.rewards, feeBps: 0 } }, sym, 'tUSDC', amount);
  return q?.amountOut ?? 0n;
}
export const soulPriceTusdc = (s: DemoState): number => {
  const p = findPool(s, 'SOUL', 'tUSDC'); if (!p) return 3000;
  const rS = p.a === 'SOUL' ? BigInt(p.reserveA) : BigInt(p.reserveB);
  const rU = p.a === 'SOUL' ? BigInt(p.reserveB) : BigInt(p.reserveA);
  return rS > 0n ? Number(rU) / 1e6 / (Number(rS) / 1e18) : 3000;
};
function award(s: DemoState, amount: number, reason: string) {
  if (amount <= 0) return;
  s.rewards.points += amount;
  s.rewards.pointsLog = [{ id: `${Date.now()}-${Math.random()}`, amount, reason, at: Date.now() }, ...s.rewards.pointsLog].slice(0, 200);
}
function awardTradeVolume(s: DemoState, volTusdcRaw: bigint) {
  const threshold = BigInt(VOLUME_THRESHOLD_TUSDC) * 10n ** 6n;
  const before = BigInt(s.rewards.volumeTusdc), after = before + volTusdcRaw;
  s.rewards.volumeTusdc = after.toString();
  const crossed = Number(after / threshold - before / threshold);
  if (crossed > 0) award(s, crossed * POINTS_PER_THRESHOLD, 'trade-volume');
}
export function demoSwap(s0: DemoState, fromRaw: TokenSymbol, toRaw: TokenSymbol, amountIn: bigint, minOut: bigint) {
  const q = demoQuote(s0, fromRaw, toRaw, amountIn);
  if (!q) throw new Error('NO_ROUTE');
  if (q.amountOut < minOut) throw new Error('SLIPPAGE');
  if (BigInt(s0.balances[fromRaw] ?? '0') < amountIn) throw new Error('INSUFFICIENT');
  const from0 = norm(fromRaw), to0 = norm(toRaw);
  if (from0 !== 'SOUL' && to0 !== 'SOUL' && BigInt(s0.balances.SOUL ?? '0') < q.feeSoul)
    throw new Error('NEED_SOUL_FEE');
  const s = clone(s0), from = from0, to = to0;
  s.balances[fromRaw] = (BigInt(s.balances[fromRaw] ?? '0') - amountIn).toString();
  s.balances[toRaw] = (BigInt(s.balances[toRaw] ?? '0') + q.amountOut).toString();
  if (from !== to) {
    if (from !== 'SOUL' && to !== 'SOUL')
      s.balances.SOUL = (BigInt(s.balances.SOUL ?? '0') - q.feeSoul).toString();
    s.rewards.feesCollected.SOUL = (BigInt(s.rewards.feesCollected.SOUL ?? '0') + q.feeSoul).toString();
    let amt = from === 'SOUL' ? amountIn - q.feeSoul : amountIn;
    const route = q.route.map(norm);
    for (let i = 1; i < route.length; i++) {
      const p = findPool(s, route[i - 1]!, route[i]!)!;
      const fwd = p.a === route[i - 1];
      const rIn = BigInt(fwd ? p.reserveA : p.reserveB), rOut = BigInt(fwd ? p.reserveB : p.reserveA);
      const out = quoteOut(amt, rIn, rOut);
      if (fwd) { p.reserveA = (rIn + amt).toString(); p.reserveB = (rOut - out).toString(); }
      else { p.reserveB = (rIn + amt).toString(); p.reserveA = (rOut - out).toString(); }
      p.volumeUsd24h += Number(demoValueTusdc(s0, fromRaw, amountIn)) / 1e6 / Math.max(1, route.length - 1);
      amt = out;
    }
    awardTradeVolume(s, demoValueTusdc(s0, fromRaw, amountIn));
    s.priceHistory = [...s.priceHistory.slice(-47), Math.round(soulPriceTusdc(s))];
  }
  return { state: s, amountOut: q.amountOut, route: q.route, feeSoul: q.feeSoul };
}
export function demoAddLiquidity(s0: DemoState, a: TokenSymbol, b: TokenSymbol, amtA: bigint, amtB: bigint): DemoState {
  if (BigInt(s0.balances[a] ?? '0') < amtA || BigInt(s0.balances[b] ?? '0') < amtB) throw new Error('INSUFFICIENT');
  const s = clone(s0);
  let p = findPool(s, a, b);
  if (!p) { p = { a, b, reserveA: '0', reserveB: '0', lpTotal: '0', lpMine: '0', feesUsd: 0, volumeUsd24h: 0 }; s.pools.push(p); }
  const forward = p.a === a;
  const inA = forward ? amtA : amtB, inB = forward ? amtB : amtA;
  const rA = BigInt(p.reserveA), rB = BigInt(p.reserveB), total = BigInt(p.lpTotal);
  let minted: bigint;
  if (total === 0n) { const r = bigintSqrt(inA * inB); minted = r > 1000n ? r - 1000n : r; }
  else minted = inA * total / rA < inB * total / rB ? inA * total / rA : inB * total / rB;
  s.balances[a] = (BigInt(s.balances[a] ?? '0') - amtA).toString();
  s.balances[b] = (BigInt(s.balances[b] ?? '0') - amtB).toString();
  p.reserveA = (rA + inA).toString(); p.reserveB = (rB + inB).toString();
  p.lpTotal = (total + minted).toString(); p.lpMine = (BigInt(p.lpMine) + minted).toString();
  return s;
}
export function demoRemoveLiquidity(s0: DemoState, a: TokenSymbol, b: TokenSymbol, pct: number) {
  const s = clone(s0), p = findPool(s, a, b);
  if (!p || BigInt(p.lpMine) === 0n) throw new Error('NO_LP');
  const burn = (BigInt(p.lpMine) * BigInt(Math.round(pct * 100))) / 10000n;
  const total = BigInt(p.lpTotal);
  const outRA = (burn * BigInt(p.reserveA)) / total, outRB = (burn * BigInt(p.reserveB)) / total;
  p.reserveA = (BigInt(p.reserveA) - outRA).toString();
  p.reserveB = (BigInt(p.reserveB) - outRB).toString();
  p.lpTotal = (total - burn).toString(); p.lpMine = (BigInt(p.lpMine) - burn).toString();
  const forward = p.a === a;
  const outA = forward ? outRA : outRB, outB = forward ? outRB : outRA;
  s.balances[a] = (BigInt(s.balances[a] ?? '0') + outA).toString();
  s.balances[b] = (BigInt(s.balances[b] ?? '0') + outB).toString();
  return { state: s, outA, outB };
}
export const FAUCET_COOLDOWN_MS = 24 * 60 * 60 * 1000; // exactly 24h per wallet
/** Simulated network fee shown/deducted for a faucet claim (ETH). */
export const FAUCET_EST_FEE_ETH = '0.00021';
export function demoFaucet(s0: DemoState, now = Date.now()): DemoState {
  if (s0.rewards.faucetPaused) throw new Error('FAUCET_PAUSED');
  if (s0.lastFaucetAt > 0 && now - s0.lastFaucetAt < FAUCET_COOLDOWN_MS) throw new Error('COOLDOWN');
  const s = clone(s0);
  for (const f of FAUCET_AMOUNTS) {
    const amt = BigInt(U(parseFloat(f.amount), f.symbol));
    s.balances[f.symbol] = (BigInt(s.balances[f.symbol] ?? '0') + amt).toString();
  }
  const gasFee = BigInt(U(parseFloat(FAUCET_EST_FEE_ETH), 'ETH'));
  if (BigInt(s.balances.ETH ?? '0') < gasFee) throw new Error('NO_GAS_ETH');
  s.balances.ETH = (BigInt(s.balances.ETH ?? '0') - gasFee).toString();
  s.lastFaucetAt = now;
  return s;
}

/* ---------------- Staking / points / check-in ---------------- */
export const codeHashOf = (code: string): string => keccak256(toBytes(code.trim().toUpperCase()));
const YEAR_SEC = 365 * 24 * 3600;
export function demoPendingRewards(p: DemoPosition, nowMs = Date.now()): bigint {
  if (!p.active) return 0n;
  const elapsed = Math.max(0, Math.floor(nowMs / 1000) - Math.floor(p.lastClaimTime / 1000));
  return (BigInt(p.amount) * BigInt(p.aprBps) * BigInt(elapsed)) / (10000n * BigInt(YEAR_SEC));
}
export function demoPendingPoints(p: DemoPosition, nowMs = Date.now()): number {
  if (!p.active) return 0;
  const elapsedDays = Math.max(0, (nowMs - p.lastPointsClaimTime) / 86400000);
  const soul = Number(BigInt(p.amount)) / 1e18;
  const mult = (STAKE_TIERS[p.tier]?.multiplierBps ?? 10000) / 10000;
  return Math.floor((soul / 100) * mult * elapsedDays);
}
export function demoStake(s0: DemoState, amount: bigint, tier: number): DemoState {
  if (BigInt(s0.balances.SOUL ?? '0') < amount) throw new Error('INSUFFICIENT');
  const meta = STAKE_TIERS[tier]; if (!meta) throw new Error('BAD_TIER');
  const s = clone(s0), now = Date.now();
  s.balances.SOUL = (BigInt(s.balances.SOUL ?? '0') - amount).toString();
  s.rewards.positions.push({
    id: s.rewards.positions.length, amount: amount.toString(), tier, startTime: now,
    unlockTime: now + meta.days * 86400000, aprBps: s.rewards.tierAprBps[tier] ?? meta.aprBps,
    lastClaimTime: now, lastPointsClaimTime: now, active: true,
  });
  return s;
}
export function demoUnstake(s0: DemoState, id: number) {
  const s = clone(s0), p = s.rewards.positions[id];
  if (!p || !p.active) throw new Error('NO_POSITION');
  const early = Date.now() < p.unlockTime;
  const principal = BigInt(p.amount);
  const penalty = early ? principal / 10n : 0n;
  const received = principal - penalty + (early ? 0n : demoPendingRewards(p));
  p.active = false;
  s.balances.SOUL = (BigInt(s.balances.SOUL ?? '0') + received).toString();
  return { state: s, received, penalty, early };
}
export function demoClaimRewards(s0: DemoState, id: number): DemoState {
  const s = clone(s0), p = s.rewards.positions[id];
  if (!p || !p.active) throw new Error('NO_POSITION');
  const amt = demoPendingRewards(p);
  p.lastClaimTime = Date.now();
  s.balances.SOUL = (BigInt(s.balances.SOUL ?? '0') + amt).toString();
  return s;
}
export function demoClaimStakingPoints(s0: DemoState, id: number): DemoState {
  const s = clone(s0), p = s.rewards.positions[id];
  if (!p || !p.active) throw new Error('NO_POSITION');
  const pts = demoPendingPoints(p);
  p.lastPointsClaimTime = Date.now();
  award(s, pts, 'staking');
  return s;
}
export const utcDay = (ms = Date.now()): number => Math.floor(ms / 86400000);
export function pointsForCycleDay(cycleDay: number, schedule: [number, number, number] = [10, 50, 100]): number {
  if (cycleDay === 30) return schedule[2];
  if (cycleDay === 7 || cycleDay === 15) return schedule[1];
  return schedule[0];
}
export const cycleDayOfStreak = (streak: number): number => (streak <= 0 ? 0 : ((streak - 1) % 30) + 1);
export function demoCheckIn(s0: DemoState) {
  const s = clone(s0), today = utcDay(), c = s.rewards.checkin;
  if (c.lastDay === today) throw new Error('ALREADY_CHECKED_IN');
  c.streak = c.lastDay === today - 1 ? c.streak + 1 : 1;
  c.lastDay = today; c.total += 1;
  c.history = [...c.history, today].slice(-90);
  const pts = pointsForCycleDay(cycleDayOfStreak(c.streak), s.rewards.schedule);
  award(s, pts, 'daily-checkin');
  return { state: s, points: pts, streak: c.streak };
}
export function demoSubmitSocial(s0: DemoState, handle: string): DemoState {
  const s = clone(s0);
  if (s.rewards.social.state === 2) throw new Error('ALREADY_APPROVED');
  s.rewards.social = { handle: handle.trim(), state: 1 };
  return s;
}
export function demoReviewSocial(s0: DemoState, approve: boolean): DemoState {
  const s = clone(s0);
  if (s.rewards.social.state !== 1) throw new Error('NO_PENDING_CLAIM');
  s.rewards.social.state = approve ? 2 : 3;
  if (approve) award(s, SOCIAL_POINTS, 'social-follow');
  return s;
}

export function demoSubmitDiscord(s0: DemoState, handle: string): DemoState {
  const s = clone(s0);
  s.rewards.discord ??= { handle: '', state: 0 };
  if (s.rewards.discord.state === 2) throw new Error('ALREADY_APPROVED');
  s.rewards.discord = { handle: handle.trim(), state: 1 };
  return s;
}
export function demoReviewDiscord(s0: DemoState, approve: boolean): DemoState {
  const s = clone(s0);
  s.rewards.discord ??= { handle: '', state: 0 };
  if (s.rewards.discord.state !== 1) throw new Error('NO_PENDING_CLAIM');
  s.rewards.discord.state = approve ? 2 : 3;
  if (approve) award(s, DISCORD_POINTS, 'discord-join');
  return s;
}
export function demoCreateCode(s0: DemoState, code: string, points: number, maxRedemptions: number, expiryDays: number): DemoState {
  const s = clone(s0), hash = codeHashOf(code);
  if (s.rewards.codes.some((c) => c.hash === hash)) throw new Error('CODE_EXISTS');
  s.rewards.codes.push({ hash, points, maxRedemptions, redeemedCount: 0, expiry: expiryDays > 0 ? Date.now() + expiryDays * 86400000 : 0, active: true, redeemedByMe: false });
  return s;
}
export function demoDeactivateCode(s0: DemoState, hash: string): DemoState {
  const s = clone(s0), c = s.rewards.codes.find((x) => x.hash === hash);
  if (!c) throw new Error('CODE_INVALID');
  c.active = false; return s;
}
export function demoRedeemCode(s0: DemoState, code: string) {
  const s = clone(s0);
  const c = s.rewards.codes.find((x) => x.hash === codeHashOf(code));
  if (!c) throw new Error('CODE_INVALID');
  if (!c.active) throw new Error('CODE_INACTIVE');
  if (c.expiry > 0 && Date.now() > c.expiry) throw new Error('CODE_EXPIRED');
  if (c.redeemedByMe) throw new Error('CODE_ALREADY');
  if (c.redeemedCount >= c.maxRedemptions) throw new Error('CODE_FULL');
  c.redeemedCount += 1; c.redeemedByMe = true;
  award(s, c.points, 'promo-code');
  return { state: s, points: c.points };
}
export function demoAwardManual(s0: DemoState, amount: number): DemoState {
  const s = clone(s0); award(s, amount, 'admin-award'); return s;
}
export function demoClaimReferral(s0: DemoState, myAddress: string, referrer: string): { state: DemoState; points: number } {
  const s = clone(s0); const r = s.rewards.referral;
  if (!referrer) throw new Error('REFERRAL_INVALID');
  if (myAddress && referrer.toLowerCase() === myAddress.toLowerCase()) throw new Error('REFERRAL_SELF');
  if (r.boundReferrer) throw new Error('REFERRAL_ALREADY');
  r.boundReferrer = referrer.toLowerCase();
  award(s, r.inviteePoints, 'referral-invitee');
  return { state: s, points: r.inviteePoints };
}
export function demoSetReferralPoints(s0: DemoState, referrerPoints: number, inviteePoints: number): DemoState {
  const s = clone(s0);
  s.rewards.referral.referrerPoints = Math.max(0, Math.min(100000, Math.floor(referrerPoints) || 0));
  s.rewards.referral.inviteePoints = Math.max(0, Math.min(100000, Math.floor(inviteePoints) || 0));
  return s;
}
export const demoTotalStaked = (s: DemoState): bigint =>
  s.rewards.positions.filter((p) => p.active).reduce((acc, p) => acc + BigInt(p.amount), 0n);

/* ---------------- منصة الإطلاق (demo) ---------------- */
export type PresaleStatus = 'live' | 'upcoming' | 'ended-ok' | 'ended-fail' | 'finalized' | 'cancelled';
export function presaleStatus(p: DemoPresale, now = Date.now()): PresaleStatus {
  if (p.cancelled) return 'cancelled';
  if (p.finalized) return 'finalized';
  if (now < p.startTime) return 'upcoming';
  if (now <= p.endTime) return 'live';
  return BigInt(p.raised) >= BigInt(p.softCap) ? 'ended-ok' : 'ended-fail';
}
export function demoCreateToken(s0: DemoState, name: string, symbol: string, totalSupply: bigint, description: string, logoUrl: string): DemoState {
  const s = clone(s0), sym = symbol.trim().toUpperCase();
  if (!sym || s.launch.tokens.some((x) => x.symbol === sym) || s.balances[sym] !== undefined) throw new Error('SYMBOL_TAKEN');
  const fee = BigInt(s.launch.creationFeeEth);
  if (BigInt(s.balances.ETH ?? '0') < fee) throw new Error('INSUFFICIENT');
  s.balances.ETH = (BigInt(s.balances.ETH ?? '0') - fee).toString();
  s.launch.feesCollectedEth = (BigInt(s.launch.feesCollectedEth) + fee).toString();
  s.launch.tokens.push({ symbol: sym, name: name.trim(), logoUrl, description, totalSupply: totalSupply.toString(), mine: true });
  s.balances[sym] = totalSupply.toString();
  return s;
}
export interface PresaleInput {
  symbol: string; tokensPerEth: bigint; listingTokensPerEth: bigint; softCap: bigint; hardCap: bigint;
  minContribution: bigint; maxContribution: bigint; startTime: number; endTime: number;
  liquidityBps: number; lockDays: number; description: string;
}
export function demoCreatePresale(s0: DemoState, input: PresaleInput): DemoState {
  const s = clone(s0);
  const tok = s.launch.tokens.find((x) => x.symbol === input.symbol);
  if (!tok) throw new Error('NO_TOKEN');
  // Escrow: hardCap worth of sale tokens + listing liquidity tokens.
  const escrow = (input.hardCap * input.tokensPerEth) / 10n ** 18n
    + ((input.hardCap * BigInt(input.liquidityBps) / 10000n) * input.listingTokensPerEth) / 10n ** 18n;
  if (BigInt(s.balances[input.symbol] ?? '0') < escrow) throw new Error('INSUFFICIENT_TOKENS');
  s.balances[input.symbol] = (BigInt(s.balances[input.symbol] ?? '0') - escrow).toString();
  s.launch.presales.push({
    id: s.launch.presales.length, symbol: input.symbol, name: tok.name, logoUrl: tok.logoUrl,
    description: input.description || tok.description, mine: true,
    tokensPerEth: input.tokensPerEth.toString(), listingTokensPerEth: input.listingTokensPerEth.toString(),
    softCap: input.softCap.toString(), hardCap: input.hardCap.toString(),
    minContribution: input.minContribution.toString(), maxContribution: input.maxContribution.toString(),
    startTime: input.startTime, endTime: input.endTime, liquidityBps: input.liquidityBps,
    lockDays: input.lockDays, raised: '0', participantsBase: 0, myContribution: '0',
    finalized: false, cancelled: false, claimed: false, refunded: false,
  });
  return s;
}
const getPresale = (s: DemoState, id: number): DemoPresale => {
  const p = s.launch.presales.find((x) => x.id === id);
  if (!p) throw new Error('NO_PRESALE');
  return p;
};
export function demoContribute(s0: DemoState, id: number, amountEth: bigint): DemoState {
  const s = clone(s0), p = getPresale(s, id);
  if (presaleStatus(p) !== 'live') throw new Error('NOT_LIVE');
  if (amountEth < BigInt(p.minContribution)) throw new Error('BELOW_MIN');
  if (BigInt(p.myContribution) + amountEth > BigInt(p.maxContribution)) throw new Error('ABOVE_MAX');
  if (BigInt(p.raised) + amountEth > BigInt(p.hardCap)) throw new Error('HARD_CAP');
  if (BigInt(s.balances.ETH ?? '0') < amountEth) throw new Error('INSUFFICIENT');
  s.balances.ETH = (BigInt(s.balances.ETH ?? '0') - amountEth).toString();
  p.raised = (BigInt(p.raised) + amountEth).toString();
  p.myContribution = (BigInt(p.myContribution) + amountEth).toString();
  return s;
}
export function demoFinalizePresale(s0: DemoState, id: number): DemoState {
  const s = clone(s0), p = getPresale(s, id);
  if (presaleStatus(p) !== 'ended-ok') throw new Error('CANNOT_FINALIZE');
  const raised = BigInt(p.raised);
  const fee = (raised * BigInt(s.launch.projectFeeBps)) / 10000n;
  s.launch.feesCollectedEth = (BigInt(s.launch.feesCollectedEth) + fee).toString();
  const liquidityEth = ((raised - fee) * BigInt(p.liquidityBps)) / 10000n;
  const liquidityTokens = (liquidityEth * BigInt(p.listingTokensPerEth)) / 10n ** 18n;
  // List token/WETH pool (merge if it exists).
  const existing = findPool(s, p.symbol, 'WETH');
  if (existing) {
    const fwd = existing.a === p.symbol;
    existing.reserveA = (BigInt(existing.reserveA) + (fwd ? liquidityTokens : liquidityEth)).toString();
    existing.reserveB = (BigInt(existing.reserveB) + (fwd ? liquidityEth : liquidityTokens)).toString();
  } else if (liquidityEth > 0n && liquidityTokens > 0n) {
    s.pools.push({
      a: p.symbol, b: 'WETH', reserveA: liquidityTokens.toString(), reserveB: liquidityEth.toString(),
      lpTotal: bigintSqrt(liquidityTokens * liquidityEth).toString(), lpMine: '0', feesUsd: 0, volumeUsd24h: 0,
    });
  }
  if (p.mine) {
    const creatorEth = raised - fee - liquidityEth;
    s.balances.ETH = (BigInt(s.balances.ETH ?? '0') + creatorEth).toString();
  }
  p.finalized = true;
  return s;
}
export function demoClaimPresale(s0: DemoState, id: number) {
  const s = clone(s0), p = getPresale(s, id);
  if (!p.finalized) throw new Error('NOT_FINALIZED');
  if (p.claimed || BigInt(p.myContribution) === 0n) throw new Error('NOTHING_TO_CLAIM');
  const tokens = (BigInt(p.myContribution) * BigInt(p.tokensPerEth)) / 10n ** 18n;
  p.claimed = true;
  s.balances[p.symbol] = (BigInt(s.balances[p.symbol] ?? '0') + tokens).toString();
  return { state: s, tokens };
}
export function demoRefundPresale(s0: DemoState, id: number) {
  const s = clone(s0), p = getPresale(s, id);
  const st = presaleStatus(p);
  if (st !== 'ended-fail' && st !== 'cancelled') throw new Error('NO_REFUND');
  if (p.refunded || BigInt(p.myContribution) === 0n) throw new Error('NOTHING_TO_REFUND');
  const amt = BigInt(p.myContribution);
  p.refunded = true;
  s.balances.ETH = (BigInt(s.balances.ETH ?? '0') + amt).toString();
  return { state: s, amount: amt };
}
export function demoCancelPresale(s0: DemoState, id: number): DemoState {
  const s = clone(s0), p = getPresale(s, id);
  if (!p.mine || p.finalized) throw new Error('CANNOT_CANCEL');
  p.cancelled = true;
  return s;
}
/** Simulated leaderboard (demo): seeded rivals + "you" inserted by points. */
export const DEMO_LEADERBOARD: { name: string; points: number }[] = [
  { name: '0x7f3a…c21e', points: 4820 }, { name: '0x19bd…88aa', points: 3950 },
  { name: '0xe552…0f77', points: 3110 }, { name: '0x44c1…9d02', points: 2640 },
  { name: '0xab90…31f5', points: 1980 }, { name: '0x02de…b6c9', points: 1540 },
  { name: '0x9c77…e410', points: 1120 }, { name: '0x5a18…72bd', points: 860 },
];

/* ---------------- Moderation + حساب الاحتجاز simulation (demo only) ---------------- */
const modRecord = (s: DemoState, address: string): DemoModRecord => {
  let r = s.moderation.records.find((x) => x.address.toLowerCase() === address.toLowerCase());
  if (!r) {
    r = { address, status: 0, warningCount: 0, lastReason: '', updatedAt: 0, actor: '', flagged: false };
    s.moderation.records.push(r);
  }
  return r;
};
const modLog = (s: DemoState, action: string, address: string, reason: string) => {
  s.moderation.history = [{ id: `${Date.now()}-${s.moderation.history.length}`, action, address, reason, at: Date.now() },
    ...s.moderation.history].slice(0, 100);
};
export const demoModRecordOf = (s: DemoState, address?: string | null): DemoModRecord | null =>
  address ? (s.moderation.records.find((x) => x.address.toLowerCase() === address.toLowerCase()) ?? null) : null;
export function demoModAction(s0: DemoState, action: 'warn' | 'ban' | 'unban' | 'clearWarnings',
  address: string, reason: string): DemoState {
  const s = clone(s0); const r = modRecord(s, address);
  if (action === 'warn') { r.warningCount += 1; if (r.status === 0) r.status = 1; }
  if (action === 'ban') r.status = 2;
  if (action === 'unban') r.status = r.warningCount > 0 ? 1 : 0;
  if (action === 'clearWarnings') { r.warningCount = 0; if (r.status === 1) r.status = 0; r.flagged = false; }
  r.lastReason = reason; r.updatedAt = Date.now(); r.actor = 'admin (demo)';
  modLog(s, action, address, reason);
  return s;
}
export const DEMO_APPEAL_WINDOW_MS = 7 * 86400000;
export const DEMO_GRACE_MS = 3 * 86400000;
/** Confiscation simulation: platform-custodied demo assets move into an
 *  حساب الاحتجاز case pending appeal — never straight to the project wallet, and
 *  external wallet assets are never touched. */
export function demoConfiscate(s0: DemoState, kind: 'points' | 'staking' | 'presale',
  address: string, reason: string, presaleId?: number): DemoState {
  const s = clone(s0);
  let points = 0; let soul = 0n; let eth = 0n;
  if (kind === 'points') { points = s.rewards.points; s.rewards.points = 0; }
  if (kind === 'staking') {
    for (const pos of s.rewards.positions) if (pos.active) {
      soul += BigInt(pos.amount); pos.active = false; pos.amount = '0';
    }
  }
  if (kind === 'presale') {
    const p = s.launch.presales.find((x) => x.id === presaleId);
    if (p) { eth = BigInt(p.myContribution); p.myContribution = '0'; p.claimed = true; }
  }
  const now = Date.now();
  const existing = s.moderation.cases.find((c) => c.user.toLowerCase() === address.toLowerCase() && c.status <= 1);
  if (existing) {
    existing.points += points;
    existing.soul = (BigInt(existing.soul) + soul).toString();
    existing.eth = (BigInt(existing.eth) + eth).toString();
    existing.reason = reason;
  } else {
    s.moderation.cases.push({
      id: s.moderation.cases.length, user: address, reason, createdAt: now,
      points, soul: soul.toString(), eth: eth.toString(), status: 0,
      appealDeadline: now + DEMO_APPEAL_WINDOW_MS,
      graceEndsAt: now + DEMO_APPEAL_WINDOW_MS + DEMO_GRACE_MS,
    });
  }
  modLog(s, `confiscate-${kind}-to-escrow`, address, reason);
  return s;
}
export const demoCaseOf = (s: DemoState, address?: string | null): DemoEscrowCase | null =>
  address ? ([...s.moderation.cases].reverse()
    .find((c) => c.user.toLowerCase() === address.toLowerCase()) ?? null) : null;
export function demoSubmitAppeal(s0: DemoState, caseId: number, text: string,
  evidenceURI: string, contact: string): DemoState {
  const s = clone(s0); const c = s.moderation.cases.find((x) => x.id === caseId);
  if (!c || c.status !== 0) throw new Error('CASE_NOT_APPEALABLE');
  if (Date.now() > c.appealDeadline) throw new Error('APPEAL_WINDOW_CLOSED');
  c.status = 1; c.appealText = text; c.evidenceURI = evidenceURI; c.contact = contact;
  modLog(s, 'appeal-submitted', c.user, text.slice(0, 120));
  return s;
}
export function demoEscrowAdmin(s0: DemoState, action: 'approve' | 'reject' | 'release',
  caseId: number, reason: string, unban: boolean): DemoState {
  const s = clone(s0); const c = s.moderation.cases.find((x) => x.id === caseId);
  if (!c) throw new Error('CASE_NOT_FOUND');
  if (action === 'approve') {
    if (c.status > 1) throw new Error('CASE_CLOSED');
    c.status = 2;
    s.rewards.points += c.points;
    s.balances.SOUL = (BigInt(s.balances.SOUL ?? '0') + BigInt(c.soul)).toString();
    s.balances.ETH = (BigInt(s.balances.ETH ?? '0') + BigInt(c.eth)).toString();
    if (unban) {
      const r = modRecord(s, c.user);
      r.status = r.warningCount > 0 ? 1 : 0; r.updatedAt = Date.now();
    }
  } else if (action === 'reject') {
    if (c.status !== 1) throw new Error('NO_APPEAL');
    c.status = 3; c.reason = reason || c.reason;
  } else {
    const releasable = c.status === 3 || (c.status === 0 && Date.now() > c.graceEndsAt);
    if (!releasable) throw new Error('RELEASE_LOCKED');
    c.status = 4;
  }
  modLog(s, `escrow-${action}`, c.user, reason);
  return s;
}
export function demoRecordInvalidCode(s0: DemoState): DemoState {
  const s = clone(s0); s.moderation.invalidCodeAttempts += 1; return s;
}

/* ---------------- Achievement badges (demo simulation) ----------------
 * Mirrors LuminaBadges (ERC1155, soulbound / non-transferable): 1-based ids.
 * ConditionType: 0 PointsReached, 1 StreakDays, 2 TradeVolume (tUSDC 6-dec
 * raw units), 3 StakeAmount (SOUL wei), 4 PresaleParticipation (count,
 * 0 = 1), 5 LeaderboardRank (whitelist), 6 ManualWhitelist, 7 FirstCheckIn.
 * claimStart/claimEnd are unix SECONDS (0 = open / no end); maxSupply '0' =
 * unlimited. This is a local simulation only — never real ownership. */
export interface DemoBadge {
  id: number; name: string; description: string; imageURI: string;
  conditionType: number; threshold: string; claimPriceWei: string;
  maxSupply: string; minted: number; claimStart: number; claimEnd: number;
  active: boolean; whitelist: string[];
}
export interface DemoBadges { list: DemoBadge[]; owned: number[]; feesCollectedEth: string; }
export interface BadgeParams {
  name: string; description: string; imageURI: string; conditionType: number;
  threshold: bigint; claimPriceWei: bigint; maxSupply: bigint;
  claimStart: bigint; claimEnd: bigint; active: boolean;
}
export const FIRST_DAY_BADGE_IMAGE = ''; // art is embedded (badgeArt), no static file
export function seedBadges(): DemoBadges {
  const mk = (p: Partial<DemoBadge> & Pick<DemoBadge, 'id' | 'name' | 'description' | 'conditionType'>): DemoBadge => ({
    imageURI: '', threshold: '0', claimPriceWei: '0', maxSupply: '0', minted: 0,
    claimStart: 0, claimEnd: 0, active: true, whitelist: [], ...p,
  });
  return {
    owned: [], feesCollectedEth: '0',
    list: [
      mk({
        id: 1, name: 'First Day / اليوم الأول', conditionType: 7,
        description: 'Awarded for your first daily check-in on LuminaSouls DEX (Robinhood Chain testnet). / تُمنح عند أول تسجيل دخول يومي في LuminaSouls DEX (شبكة Robinhood Chain التجريبية).',
        imageURI: FIRST_DAY_BADGE_IMAGE, claimPriceWei: (10n ** 15n).toString(), minted: 128,
      }),
      mk({
        id: 2, name: 'Points Pioneer / رائد النقاط (demo)', conditionType: 0, threshold: '500', minted: 37, maxSupply: '1000',
        description: 'Reach 500 points (demo example). / اجمع 500 نقطة (مثال تجريبي).',
      }),
      mk({
        id: 3, name: 'Seven-Day Flame / شعلة الأيام السبعة (demo)', conditionType: 1, threshold: '7',
        claimPriceWei: (2n * 10n ** 15n).toString(), minted: 12,
        description: 'Keep a 7-day check-in streak (demo example). / حافظ على سلسلة تسجيل 7 أيام (مثال تجريبي).',
      }),
      mk({
        id: 4, name: 'Soul Staker / مُستيِك الروح (demo)', conditionType: 3,
        threshold: (10n * 10n ** 18n).toString(), claimPriceWei: (2n * 10n ** 15n).toString(),
        minted: 9, maxSupply: '500',
        description: 'Stake at least 10 SOUL (demo example). / قم بتخزين 10 SOUL على الأقل (مثال تجريبي).',
      }),
      mk({
        id: 5, name: 'Volume Voyager / رحّالة الحجم (demo)', conditionType: 2,
        threshold: (10000n * 10n ** 6n).toString(), minted: 21, maxSupply: '2000',
        description: 'Reach 10,000 tUSDC trade volume (demo example). / حقق حجم تداول 10,000 tUSDC (مثال تجريبي).',
      }),
      mk({
        id: 6, name: 'Presale Supporter / داعم البيع المسبق (demo)', conditionType: 4, threshold: '1',
        claimPriceWei: (10n ** 15n).toString(), minted: 4, maxSupply: '300',
        description: 'Join at least 1 presale (demo example). / شارك في بيع مسبق واحد على الأقل (مثال تجريبي).',
      }),
    ],
  };
}
/** Stored demo JSON is untrusted: sanitize badges or reseed them. */
export function ensureBadges(p: DemoState): DemoBadges {
  const b = (p as DemoState).badges as DemoBadges | undefined;
  if (!b || !Array.isArray(b.list) || b.list.length > 200) return seedBadges();
  const seen = new Set<number>();
  const list: DemoBadge[] = [];
  for (const x of b.list) {
    if (!x || !Number.isInteger(x.id) || x.id <= 0 || seen.has(x.id)) continue;
    if (!Number.isInteger(x.conditionType) || x.conditionType < 0 || x.conditionType > 7) continue;
    if (!isRawAmount(x.threshold) || !isRawAmount(x.claimPriceWei) || !isRawAmount(x.maxSupply)) continue;
    seen.add(x.id);
    list.push({
      id: x.id,
      name: typeof x.name === 'string' ? x.name.slice(0, 120) : `Badge #${x.id}`,
      description: typeof x.description === 'string' ? x.description.slice(0, 400) : '',
      imageURI: typeof x.imageURI === 'string' ? x.imageURI.slice(0, 24000) : '',
      conditionType: x.conditionType, threshold: x.threshold,
      claimPriceWei: x.claimPriceWei, maxSupply: x.maxSupply,
      minted: Number.isInteger(x.minted) && x.minted >= 0 ? x.minted : 0,
      claimStart: Number.isFinite(x.claimStart) && x.claimStart >= 0 ? Math.floor(x.claimStart) : 0,
      claimEnd: Number.isFinite(x.claimEnd) && x.claimEnd >= 0 ? Math.floor(x.claimEnd) : 0,
      active: x.active !== false,
      whitelist: Array.isArray(x.whitelist)
        ? x.whitelist.filter((a) => typeof a === 'string' && /^0x[0-9a-fA-F]{40}$/.test(a))
          .map((a) => a.toLowerCase()).slice(0, 500)
        : [],
    });
  }
  if (!list.length) return seedBadges();
  return {
    list,
    owned: Array.isArray(b.owned)
      ? [...new Set(b.owned.filter((i) => Number.isInteger(i) && seen.has(i)))] : [],
    feesCollectedEth: isRawAmount(b.feesCollectedEth) ? b.feesCollectedEth : '0',
  };
}
export const demoPresaleCount = (s: DemoState): number =>
  s.launch.presales.filter((p) => BigInt(p.myContribution || '0') > 0n).length;
export function demoBadgeProgress(s: DemoState, b: DemoBadge): { current: bigint; target: bigint } | null {
  const target = BigInt(b.threshold || '0');
  switch (b.conditionType) {
    case 0: return { current: BigInt(Math.max(0, Math.floor(s.rewards.points))), target };
    case 1: {
      const c = s.rewards.checkin; const today = utcDay();
      const eff = c.lastDay === today || c.lastDay === today - 1 ? c.streak : 0;
      return { current: BigInt(eff), target };
    }
    case 2: return { current: BigInt(s.rewards.volumeTusdc || '0'), target };
    case 3: return { current: demoTotalStaked(s), target };
    case 4: return { current: BigInt(demoPresaleCount(s)), target: target === 0n ? 1n : target };
    case 7: return { current: BigInt(Math.max(1, s.rewards.checkin.total)), target: 1n }; // open from first check-in
    default: return null; // leaderboard / manual: whitelist decides
  }
}
export function demoBadgeEligible(s: DemoState, b: DemoBadge, address?: string | null): boolean {
  const p = demoBadgeProgress(s, b);
  if (p) return p.current >= p.target;
  return !!address && b.whitelist.includes(address.toLowerCase());
}
export function demoClaimBadge(s0: DemoState, id: number, address?: string | null): DemoState {
  const s = clone(s0);
  if (!s.badges) s.badges = seedBadges();
  const b = s.badges.list.find((x) => x.id === id);
  if (!b) throw new Error('BADGE_NOT_FOUND');
  if (s.badges.owned.includes(id)) throw new Error('BADGE_ALREADY');
  if (!b.active) throw new Error('BADGE_INACTIVE');
  const nowSec = Math.floor(Date.now() / 1000);
  if (b.claimStart > 0 && nowSec < b.claimStart) throw new Error('BADGE_NOT_STARTED');
  if (b.claimEnd > 0 && nowSec > b.claimEnd) throw new Error('BADGE_ENDED');
  if (BigInt(b.maxSupply) > 0n && BigInt(b.minted) >= BigInt(b.maxSupply)) throw new Error('BADGE_SOLD_OUT');
  if (!demoBadgeEligible(s, b, address)) throw new Error('BADGE_NOT_ELIGIBLE');
  const price = BigInt(b.claimPriceWei);
  if (BigInt(s.balances.ETH ?? '0') < price) throw new Error('INSUFFICIENT');
  s.balances.ETH = (BigInt(s.balances.ETH ?? '0') - price).toString();
  s.badges.feesCollectedEth = (BigInt(s.badges.feesCollectedEth || '0') + price).toString();
  b.minted += 1;
  s.badges.owned = [...s.badges.owned, id];
  return s;
}
const badgeFromParams = (id: number, p: BadgeParams, prev?: DemoBadge): DemoBadge => ({
  id, name: p.name, description: p.description, imageURI: p.imageURI,
  conditionType: p.conditionType, threshold: p.threshold.toString(),
  claimPriceWei: p.claimPriceWei.toString(), maxSupply: p.maxSupply.toString(),
  minted: prev?.minted ?? 0, claimStart: Number(p.claimStart), claimEnd: Number(p.claimEnd),
  active: p.active, whitelist: prev?.whitelist ?? [],
});
export function demoCreateBadge(s0: DemoState, p: BadgeParams): DemoState {
  const s = clone(s0);
  if (!s.badges) s.badges = seedBadges();
  const id = s.badges.list.reduce((m, x) => Math.max(m, x.id), 0) + 1;
  s.badges.list = [...s.badges.list, badgeFromParams(id, p)];
  return s;
}
export function demoUpdateBadge(s0: DemoState, id: number, p: BadgeParams): DemoState {
  const s = clone(s0);
  if (!s.badges) s.badges = seedBadges();
  const i = s.badges.list.findIndex((x) => x.id === id);
  if (i < 0) throw new Error('BADGE_NOT_FOUND');
  s.badges.list[i] = badgeFromParams(id, p, s.badges.list[i]);
  return s;
}
export function demoSetBadgeActive(s0: DemoState, id: number, active: boolean): DemoState {
  const s = clone(s0);
  if (!s.badges) s.badges = seedBadges();
  const b = s.badges.list.find((x) => x.id === id);
  if (!b) throw new Error('BADGE_NOT_FOUND');
  b.active = active;
  return s;
}
export function demoSetBadgeWhitelist(s0: DemoState, id: number, users: string[], allowed: boolean): DemoState {
  const s = clone(s0);
  if (!s.badges) s.badges = seedBadges();
  const b = s.badges.list.find((x) => x.id === id);
  if (!b) throw new Error('BADGE_NOT_FOUND');
  const clean = [...new Set(users.map((u) => u.trim().toLowerCase())
    .filter((u) => /^0x[0-9a-fA-F]{40}$/.test(u)))].slice(0, 200);
  b.whitelist = allowed
    ? [...new Set([...b.whitelist, ...clean])].slice(0, 500)
    : b.whitelist.filter((a) => !clean.includes(a));
  return s;
}
