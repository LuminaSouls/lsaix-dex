/** On-chain layer for LuminaPoints / LuminaStaking / DailyCheckIn + admin stats.
 * Robinhood Chain Testnet only: every write asserts the trading chain (mainnet locked). */
import { keccak256, toBytes, type Address, type Hash, type Hex, type LocalAccount } from 'viem';
import { assertTradingChain } from '../config/chains';
import { ACTIVE_FAUCET, CONTRACTS, ZERO, DEPLOYMENT_BLOCK, faucetIsV2 } from '../config/contracts';
import { pointsAbi, stakingAbi, checkinAbi, faucetAbi, faucetV2Abi, factoryAbi, pairAbi, routerAbi, erc20Abi } from '../abi';
import { publicClient, walletClient, ensureAllowance, waitTx } from './client';
import { tokenByAddress } from '../config/tokens';
import { addressFromUid, isNumericUid } from '../wallet/uid';

// The ABI helper-built arrays lose literal inference; treat them as generic ABIs.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const PA = pointsAbi as any; const SA = stakingAbi as any; const CA = checkinAbi as any;
const pc = () => publicClient(46630);
const read = (address: Address, abi: unknown, functionName: string, args: unknown[] = []) =>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  pc().readContract({ address, abi: abi as any, functionName, args } as any) as Promise<any>;
const write = (account: LocalAccount, address: Address, abi: unknown, functionName: string, args: unknown[] = []): Promise<Hash> => {
  assertTradingChain(46630);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return walletClient(account).writeContract({ address, abi: abi as any, functionName, args } as any);
};
const need = (a: Address, name: string) => { if (a === ZERO) throw new Error(`${name}_NOT_DEPLOYED`); };

/** Contract-mirroring constants (display/fallback values; the contracts
 *  on Robinhood Chain Testnet are the source of truth when read). */
export const STAKE_TIERS = [
  { tier: 0, days: 0, aprBps: 500, multiplierBps: 10000 },
  { tier: 1, days: 30, aprBps: 1200, multiplierBps: 15000 },
  { tier: 2, days: 60, aprBps: 2000, multiplierBps: 20000 },
  { tier: 3, days: 90, aprBps: 3000, multiplierBps: 30000 },
  { tier: 4, days: 120, aprBps: 4500, multiplierBps: 40000 },
] as const;
export const VOLUME_THRESHOLD_TUSDC = 10000; // tUSDC (human units)
export const POINTS_PER_THRESHOLD = 10;
export const SOCIAL_POINTS = 50;
export const DISCORD_POINTS = 50;
/** Faucet cooldown: exactly 24h per wallet (contract-enforced). */
export const FAUCET_COOLDOWN_MS = 24 * 60 * 60 * 1000;
/** Estimated network fee shown for a faucet claim (ETH, testnet). */
export const FAUCET_EST_FEE_ETH = '0.00021';
export const codeHashOf = (code: string): string => keccak256(toBytes(code.trim().toUpperCase()));
export const utcDay = (ms = Date.now()): number => Math.floor(ms / 86400000);
export function pointsForCycleDay(cycleDay: number, schedule: [number, number, number] = [10, 50, 100]): number {
  if (cycleDay === 30) return schedule[2];
  if (cycleDay === 7 || cycleDay === 15) return schedule[1];
  return schedule[0];
}
export const cycleDayOfStreak = (streak: number): number => (streak <= 0 ? 0 : ((streak - 1) % 30) + 1);

/* ---------------- chunked eth_getLogs ---------------- */
export interface RawLog { address: Address; topics: Hex[]; data: Hex; transactionHash: Hash; blockNumber: bigint; }
const CHUNK = 5000n;
export async function getLogsChunked(addresses: Address[], topic0s: Hex[]): Promise<RawLog[]> {
  const client = pc();
  const latest = await client.getBlockNumber();
  // Without a configured deployment block, scan a bounded recent window.
  const from = DEPLOYMENT_BLOCK > 0n ? DEPLOYMENT_BLOCK : (latest > 100000n ? latest - 100000n : 0n);
  const out: RawLog[] = [];
  for (let start = from; start <= latest; start += CHUNK) {
    const end = start + CHUNK - 1n > latest ? latest : start + CHUNK - 1n;
    const logs = await client.getLogs({
      address: addresses.length === 1 ? addresses[0] : addresses,
      fromBlock: start, toBlock: end,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      topics: [topic0s] as any,
    } as never);
    // viem getLogs has no `topics` param — silently ignored, returns
    // every log. Filter topic0 ourselves (Approval etc. must never
    // be decoded as Transfer/points events).
    const wanted = new Set(topic0s.map((x) => x.toLowerCase()));
    for (const l of logs as unknown as RawLog[])
      if (wanted.has((l.topics[0] ?? '').toLowerCase())) out.push(l);
  }
  return out;
}
export const topicOf = (sig: string): Hex => keccak256(toBytes(sig));
const wordAt = (data: Hex, i: number): bigint => {
  const hex = data.slice(2 + i * 64, 2 + (i + 1) * 64);
  return hex ? BigInt(`0x${hex}`) : 0n;
};
const addrFromTopic = (t?: Hex): string => (t ? `0x${t.slice(-40)}`.toLowerCase() : '');
const addrFromWord = (data: Hex, i: number): string =>
  `0x${data.slice(2 + i * 64 + 24, 2 + (i + 1) * 64)}`.toLowerCase();

/* PointsAwarded candidate signatures (reason type unconfirmed in interface). */
const POINTS_SIGS = [
  'PointsAwarded(address,uint256,string)',
  'PointsAwarded(address,uint256,bytes32)',
  'PointsAwarded(address,uint256,uint8)',
  'PointsAwarded(address,uint256)',
];
export interface PointsEvent { user: string; amount: bigint; blockNumber: bigint; hash: Hash; }
export async function fetchPointsEvents(): Promise<PointsEvent[]> {
  if (CONTRACTS.points === ZERO) return [];
  const logs = await getLogsChunked([CONTRACTS.points], POINTS_SIGS.map(topicOf));
  return logs.map((l) => {
    const indexed = l.topics.length > 1;
    return {
      user: indexed ? addrFromTopic(l.topics[1]) : addrFromWord(l.data, 0),
      amount: wordAt(l.data, indexed ? 0 : 1),
      blockNumber: l.blockNumber, hash: l.transactionHash,
    };
  }).filter((e) => e.user && e.amount > 0n);
}

/* ---------------- rewards reads ---------------- */
export interface RewardsData {
  points: bigint; volume: bigint; threshold: bigint; perThreshold: bigint;
  socialPoints: bigint; socialState: number;
  discordPoints: bigint; discordState: number;
  streak: bigint; lastCheckInDay: bigint; totalCheckIns: bigint;
  canCheckIn: boolean; nextReward: bigint;
  history: PointsEvent[]; leaderboard: { user: string; points: bigint }[];
}
export async function fetchRewards(address: Address): Promise<RewardsData> {
  need(CONTRACTS.points, 'POINTS');
  const [points, volume, threshold, perThreshold, socialPoints, socialState, discordPoints, discordState] = await Promise.all([
    read(CONTRACTS.points, PA, 'points', [address]),
    read(CONTRACTS.points, PA, 'cumulativeVolume', [address]),
    read(CONTRACTS.points, PA, 'volumeThreshold'),
    read(CONTRACTS.points, PA, 'pointsPerThreshold'),
    read(CONTRACTS.points, PA, 'socialPoints'),
    read(CONTRACTS.points, PA, 'socialClaimState', [address]),
    read(CONTRACTS.points, PA, 'discordPoints').catch(() => 50n),
    read(CONTRACTS.points, PA, 'discordClaimState', [address]).catch(() => 0),
  ]);
  let streak = 0n, lastCheckInDay = 0n, totalCheckIns = 0n, canCheckIn = false, nextReward = 0n;
  if (CONTRACTS.checkin !== ZERO) {
    [streak, lastCheckInDay, totalCheckIns, canCheckIn, nextReward] = await Promise.all([
      read(CONTRACTS.checkin, CA, 'currentStreak', [address]),
      read(CONTRACTS.checkin, CA, 'lastCheckInDay', [address]),
      read(CONTRACTS.checkin, CA, 'totalCheckIns', [address]),
      read(CONTRACTS.checkin, CA, 'canCheckInToday', [address]),
      read(CONTRACTS.checkin, CA, 'nextReward', [address]),
    ]);
  }
  const events = await fetchPointsEvents().catch(() => [] as PointsEvent[]);
  const me = address.toLowerCase();
  // Actual current balances for every holder (confiscations/restorations
  // included), plus the current user even at zero so their full rank is
  // known outside the displayed top 150.
  const holders = await read(CONTRACTS.points, PA, 'pointsHolders').catch(() => [] as string[]);
  const addresses = [...new Set((holders as string[]).map((a) => a.toLowerCase()))];
  if (!addresses.includes(me)) addresses.push(me);
  const leaderboard: { user: string; points: bigint }[] = [];
  for (let i = 0; i < addresses.length; i += 100) {
    const batch = addresses.slice(i, i + 100);
    const balances = await Promise.all(batch.map((a) =>
      a === me ? Promise.resolve(points) : read(CONTRACTS.points, PA, 'points', [a]).catch(() => 0n)));
    batch.forEach((user, j) => leaderboard.push({ user, points: balances[j] as bigint }));
  }
  leaderboard.sort((a, b) => (b.points > a.points ? 1 : b.points < a.points ? -1 : a.user.localeCompare(b.user)));
  return {
    points, volume, threshold, perThreshold, socialPoints, socialState: Number(socialState),
    discordPoints: BigInt(discordPoints as bigint), discordState: Number(discordState),
    streak, lastCheckInDay, totalCheckIns, canCheckIn: !!canCheckIn, nextReward,
    history: events.filter((e) => e.user === me).reverse(),
    leaderboard,
  };
}

/* ---------------- staking reads ---------------- */
export interface StakePositionView {
  id: number; amount: bigint; startTime: number; unlockTime: number; tier: number;
  aprBps: number; active: boolean; pendingRewards: bigint; pendingPoints: bigint;
}
export interface StakeData {
  positions: StakePositionView[];
  /** null = read failed (unknown) — never display as a false 0. */
  totalStaked: bigint | null; rewardsPool: bigint | null;
  tiers: { tier: number; durationSec: number; aprBps: number; multiplierBps: number }[];
}
export async function fetchStaking(address: Address): Promise<StakeData> {
  need(CONTRACTS.staking, 'STAKING');
  const [count, totalStaked, rewardsPool] = await Promise.all([
    read(CONTRACTS.staking, SA, 'positionCount', [address]),
    read(CONTRACTS.staking, SA, 'totalStaked').catch(() => null),
    read(CONTRACTS.staking, SA, 'rewardsPoolBalance').catch(() => null),
  ]);
  const tiers = await Promise.all([0, 1, 2, 3, 4].map(async (tier) => {
    const [d, a, m] = await Promise.all([
      read(CONTRACTS.staking, SA, 'tierDuration', [tier]).catch(() => 0n),
      read(CONTRACTS.staking, SA, 'tierAprBps', [tier]).catch(() => 0n),
      read(CONTRACTS.staking, SA, 'tierMultiplierBps', [tier]).catch(() => 0n),
    ]);
    return { tier, durationSec: Number(d), aprBps: Number(a), multiplierBps: Number(m) };
  }));
  const positions = await Promise.all(
    Array.from({ length: Math.min(Number(count), 50) }, async (_, i): Promise<StakePositionView> => {
      const p = await read(CONTRACTS.staking, SA, 'getPosition', [address, BigInt(i)]);
      const [pr, pp] = await Promise.all([
        read(CONTRACTS.staking, SA, 'pendingRewards', [address, BigInt(i)]).catch(() => 0n),
        read(CONTRACTS.staking, SA, 'pendingStakingPoints', [address, BigInt(i)]).catch(() => 0n),
      ]);
      return {
        id: i, amount: p[0], startTime: Number(p[1]) * 1000, unlockTime: Number(p[2]) * 1000,
        tier: Number(p[3]), aprBps: Number(p[4]), active: !!p[6],
        pendingRewards: pr, pendingPoints: pp,
      };
    }),
  );
  return { positions, totalStaked, rewardsPool, tiers };
}

/* ---------------- writes (user) ---------------- */
export async function stakeOnChain(account: LocalAccount, amount: bigint, tier: number): Promise<Hash> {
  need(CONTRACTS.staking, 'STAKING'); need(CONTRACTS.soul, 'SOUL');
  await ensureAllowance(account, CONTRACTS.soul, CONTRACTS.staking, amount);
  return write(account, CONTRACTS.staking, SA, 'stake', [amount, tier]);
}
export const unstakeOnChain = (a: LocalAccount, id: number, early: boolean) =>
  write(a, CONTRACTS.staking, SA, 'unstake', [BigInt(id), early]);
export const claimRewardsOnChain = (a: LocalAccount, id: number) =>
  write(a, CONTRACTS.staking, SA, 'claimRewards', [BigInt(id)]);
export const claimStakingPointsOnChain = (a: LocalAccount, id: number) =>
  write(a, CONTRACTS.staking, SA, 'claimStakingPoints', [BigInt(id)]);
export const checkInOnChain = (a: LocalAccount) => write(a, CONTRACTS.checkin, CA, 'checkIn');
export const submitSocialOnChain = (a: LocalAccount, handle: string) =>
  write(a, CONTRACTS.points, PA, 'submitSocialClaim', [handle]);
export const submitDiscordOnChain = (a: LocalAccount, discordId: string) =>
  write(a, CONTRACTS.points, PA, 'submitDiscordClaim', [discordId]);
export async function redeemCodeOnChain(account: LocalAccount, code: string): Promise<Hash> {
  need(CONTRACTS.points, 'POINTS');
  // Pre-checks give precise UI errors instead of a bare revert.
  const hash = keccak256(toBytes(code.trim().toUpperCase()));
  const c = await read(CONTRACTS.points, PA, 'getCode', [hash]);
  const [, maxRedemptions, redeemedCount, expiry, active, exists] = c as [bigint, bigint, bigint, bigint, boolean, boolean];
  if (!exists) throw new Error('CODE_INVALID');
  if (!active) throw new Error('CODE_INACTIVE');
  if (expiry > 0n && BigInt(Math.floor(Date.now() / 1000)) > expiry) throw new Error('CODE_EXPIRED');
  if (redeemedCount >= maxRedemptions) throw new Error('CODE_FULL');
  const already = await read(CONTRACTS.points, PA, 'hasRedeemed', [hash, account.address]).catch(() => false);
  if (already) throw new Error('CODE_ALREADY');
  return write(account, CONTRACTS.points, PA, 'redeemCode', [code.trim().toUpperCase()]);
}

/* ---------------- admin ---------------- */
export interface AdminStats {
  uniqueUsers: number; txCount: number; totalVolume: bigint; poolsCount: number;
  tvlTusdc: bigint; totalPointsIssued: bigint;
  totalStaked: bigint | null; rewardsPool: bigint | null;
  codesCreated: bigint; codesRedeemed: bigint; checkInsAll: bigint; checkInsToday: number;
  faucetPaused: boolean | null; feeTo: string; feeBps: number;
  feesByToken: { token: string; symbol: string; amount: bigint }[];
  poolRows: { pair: string; a: string; b: string; reserveA: bigint; reserveB: bigint }[];
}
const USER_EVENT_SIGS = [
  'Swap(address,uint256,uint256,uint256,uint256,address)',
  'Mint(address,uint256,uint256)', 'Burn(address,uint256,uint256,address)',
  'TradeReported(address,uint256)', 'TradeReported(address,uint256,uint256)',
  'Staked(address,uint256,uint8)', 'Staked(address,uint256)',
  'CheckedIn(address,uint256,uint256)', 'CheckedIn(address,uint256)',
];
export async function fetchAdminStats(): Promise<AdminStats> {
  const client = pc();
  // Pools via factory
  const poolRows: AdminStats['poolRows'] = [];
  let tvlTusdc = 0n;
  const pairAddrs: Address[] = [];
  if (CONTRACTS.factory !== ZERO) {
    const len = Number(await read(CONTRACTS.factory, factoryAbi, 'allPairsLength').catch(() => 0n));
    for (let i = 0; i < Math.min(len, 50); i++) {
      const pair = await read(CONTRACTS.factory, factoryAbi, 'allPairs', [BigInt(i)]) as Address;
      pairAddrs.push(pair);
      try {
        const [reserves, t0, t1] = await Promise.all([
          read(pair, pairAbi, 'getReserves'), read(pair, pairAbi, 'token0'), read(pair, pairAbi, 'token1'),
        ]);
        const symA = tokenByAddress(t0)?.symbol ?? t0.slice(0, 8);
        const symB = tokenByAddress(t1)?.symbol ?? t1.slice(0, 8);
        poolRows.push({ pair, a: symA, b: symB, reserveA: reserves[0], reserveB: reserves[1] });
        if (symA === 'tUSDC') tvlTusdc += reserves[0] * 2n;
        if (symB === 'tUSDC') tvlTusdc += reserves[1] * 2n;
      } catch { /* skip unreadable pair */ }
    }
  }
  // Event aggregation: unique users + tx count
  const watchAddrs = [...pairAddrs, CONTRACTS.points, CONTRACTS.staking, CONTRACTS.checkin]
    .filter((a) => a !== ZERO) as Address[];
  let uniqueUsers = 0, txCount = 0, checkInsToday = 0;
  if (watchAddrs.length) {
    const logs = await getLogsChunked(watchAddrs, USER_EVENT_SIGS.map(topicOf)).catch(() => [] as RawLog[]);
    const users = new Set<string>(); const txs = new Set<string>();
    const todayStartBlockApprox = Math.floor(Date.now() / 86400000);
    void todayStartBlockApprox;
    const checkedTopic = topicOf('CheckedIn(address,uint256,uint256)');
    const checkedTopic2 = topicOf('CheckedIn(address,uint256)');
    // "Today" check-ins approximated by scanning block timestamps of CheckedIn logs.
    const checkinLogs = logs.filter((l) => l.topics[0] === checkedTopic || l.topics[0] === checkedTopic2);
    const blocks = [...new Set(checkinLogs.map((l) => l.blockNumber))].slice(-200);
    const dayStart = Math.floor(Date.now() / 86400000) * 86400;
    const todayBlocks = new Set<string>();
    await Promise.all(blocks.map(async (bn) => {
      try {
        const b = await client.getBlock({ blockNumber: bn });
        if (Number(b.timestamp) >= dayStart) todayBlocks.add(bn.toString());
      } catch { /* ignore */ }
    }));
    checkInsToday = checkinLogs.filter((l) => todayBlocks.has(l.blockNumber.toString())).length;
    for (const l of logs) {
      txs.add(l.transactionHash);
      const u = l.topics.length > 1 ? addrFromTopic(l.topics[1]) : addrFromWord(l.data, 0);
      if (u && u !== ZERO) users.add(u);
    }
    uniqueUsers = users.size; txCount = txs.size;
  }
  const [totalPointsIssued, totalVolume, codesCreated, codesRedeemed, totalStaked, rewardsPool, checkInsAll, faucetPaused, feeTo, feeBps] = await Promise.all([
    CONTRACTS.points !== ZERO ? read(CONTRACTS.points, PA, 'totalPointsIssued').catch(() => 0n) : 0n,
    CONTRACTS.points !== ZERO ? read(CONTRACTS.points, PA, 'totalVolume').catch(() => 0n) : 0n,
    CONTRACTS.points !== ZERO ? read(CONTRACTS.points, PA, 'totalCodesCreated').catch(() => 0n) : 0n,
    CONTRACTS.points !== ZERO ? read(CONTRACTS.points, PA, 'totalCodeRedemptions').catch(() => 0n) : 0n,
    CONTRACTS.staking !== ZERO ? read(CONTRACTS.staking, SA, 'totalStaked').catch(() => null) : null,
    CONTRACTS.staking !== ZERO ? read(CONTRACTS.staking, SA, 'rewardsPoolBalance').catch(() => null) : null,
    CONTRACTS.checkin !== ZERO ? read(CONTRACTS.checkin, CA, 'totalCheckInsAll').catch(() => 0n) : 0n,
    ACTIVE_FAUCET !== ZERO ? read(ACTIVE_FAUCET, faucetIsV2 ? faucetV2Abi : faucetAbi, 'paused').catch(() => null) : null,
    CONTRACTS.factory !== ZERO ? read(CONTRACTS.factory, factoryAbi, 'feeTo').catch(() => '') : '',
    CONTRACTS.router !== ZERO ? read(CONTRACTS.router, routerAbi, 'feeBps').then(Number).catch(() => 250) : 250,
  ]);
  // Fees collected per token
  const feesByToken: AdminStats['feesByToken'] = [];
  if (CONTRACTS.router !== ZERO) {
    const feeLogs = await getLogsChunked([CONTRACTS.router], [topicOf('FeeCollected(address,uint256,address)')]).catch(() => [] as RawLog[]);
    const byToken = new Map<string, bigint>();
    for (const l of feeLogs) {
      const token = l.topics.length > 1 ? addrFromTopic(l.topics[1]) : addrFromWord(l.data, 0);
      const amount = wordAt(l.data, l.topics.length > 1 ? 0 : 1);
      byToken.set(token, (byToken.get(token) ?? 0n) + amount);
    }
    for (const [token, amount] of byToken)
      feesByToken.push({ token, symbol: tokenByAddress(token)?.symbol ?? token.slice(0, 8), amount });
  }
  return {
    uniqueUsers, txCount, totalVolume, poolsCount: poolRows.length, tvlTusdc,
    totalPointsIssued, totalStaked, rewardsPool, codesCreated, codesRedeemed,
    checkInsAll, checkInsToday, faucetPaused, feeTo: String(feeTo), feeBps, feesByToken, poolRows,
  };
}
export async function fetchPendingSocial(): Promise<Address[]> {
  if (CONTRACTS.points === ZERO) return [];
  return read(CONTRACTS.points, PA, 'pendingSocialClaims').catch(() => []);
}
export async function fetchPendingDiscord(): Promise<Address[]> {
  if (CONTRACTS.points === ZERO) return [];
  return read(CONTRACTS.points, PA, 'pendingDiscordClaims').catch(() => []);
}
export async function fetchCodeOnChain(hash: string) {
  const c = await read(CONTRACTS.points, PA, 'getCode', [hash]);
  return { points: c[0] as bigint, maxRedemptions: c[1] as bigint, redeemedCount: c[2] as bigint, expiry: c[3] as bigint, active: !!c[4], exists: !!c[5] };
}
export const approveSocialOnChain = (a: LocalAccount, user: Address) => write(a, CONTRACTS.points, PA, 'approveSocialClaim', [user]);
export const rejectSocialOnChain = (a: LocalAccount, user: Address) => write(a, CONTRACTS.points, PA, 'rejectSocialClaim', [user]);
export const approveDiscordOnChain = (a: LocalAccount, user: Address) => write(a, CONTRACTS.points, PA, 'approveDiscordClaim', [user]);
export const rejectDiscordOnChain = (a: LocalAccount, user: Address) => write(a, CONTRACTS.points, PA, 'rejectDiscordClaim', [user]);
export const createCodeOnChain = (a: LocalAccount, hash: string, points: number, maxUsers: number, expirySec: number) =>
  write(a, CONTRACTS.points, PA, 'createCode', [hash, BigInt(points), BigInt(maxUsers), BigInt(expirySec)]);
export const deactivateCodeOnChain = (a: LocalAccount, hash: string) => write(a, CONTRACTS.points, PA, 'deactivateCode', [hash]);
export const awardPointsOnChain = (a: LocalAccount, user: Address, amount: number, reason = 'manual') =>
  write(a, CONTRACTS.points, PA, 'awardPoints', [user, BigInt(amount), reason]);
export const faucetPauseOnChain = (a: LocalAccount, pause: boolean) =>
  write(a, ACTIVE_FAUCET, faucetIsV2 ? faucetV2Abi : faucetAbi, pause ? 'pause' : 'unpause');
export async function faucetSetAmountsOnChain(a: LocalAccount, soulWei: bigint, usdcRaw: bigint): Promise<Hash> {
  if (!faucetIsV2) return write(a, ACTIVE_FAUCET, faucetAbi, 'setAmounts', [soulWei, usdcRaw]);
  // FaucetV2 is SOUL-only by owner decision: configure SOUL (funded mode)
  // and never add another token, whatever legacy amount was passed in.
  void usdcRaw;
  return write(a, ACTIVE_FAUCET, faucetV2Abi, 'setToken', [CONTRACTS.soul, soulWei, false]);
}
export const faucetSetCooldownOnChain = (a: LocalAccount, cooldownSec: number) =>
  write(a, ACTIVE_FAUCET, faucetIsV2 ? faucetV2Abi : faucetAbi, 'setCooldown', [BigInt(cooldownSec)]);
export const setFeeToOnChain = (a: LocalAccount, feeTo: Address) =>
  write(a, CONTRACTS.factory, factoryAbi, 'setFeeTo', [feeTo]);
export const setFeeBpsOnChain = (a: LocalAccount, bps: number) => {
  if (bps < 0 || bps > 500) throw new Error('FEE_BPS_CAP_500');
  return write(a, CONTRACTS.router, routerAbi, 'setFeeBps', [BigInt(bps)]);
};
export const setScheduleOnChain = (a: LocalAccount, base: number, milestone: number, cycleEnd: number) =>
  write(a, CONTRACTS.checkin, CA, 'setSchedule', [BigInt(base), BigInt(milestone), BigInt(cycleEnd)]);
export const setTierAprOnChain = (a: LocalAccount, tier: number, aprBps: number) =>
  write(a, CONTRACTS.staking, SA, 'setTierApr', [tier, BigInt(aprBps)]);
export { waitTx, erc20Abi };

/* ---------------- referrals (no new contract) ----------------
 * Registration = 0-SOUL Transfer invitee -> referrer (claim record).
 * Owner approval awards both sides via existing awardPoints(reason). */
import type { ReferralRecord } from './referral';
import { referralReason, referrerFromCode, resolveShortReferralCode } from './referral';
const TRANSFER_TOPIC = topicOf('Transfer(address,address,uint256)');
function decodeReason(data: Hex): string {
  try {
    const off = Number(wordAt(data, 1)); const len = Number(BigInt(`0x${data.slice(2 + off * 2, 2 + off * 2 + 64) || '0'}`));
    const hex = data.slice(2 + off * 2 + 64, 2 + off * 2 + 64 + len * 2);
    return new TextDecoder().decode(Uint8Array.from(hex.match(/../g) ?? [], (h) => parseInt(h, 16)));
  } catch { return ''; }
}
export async function fetchReferrals(): Promise<ReferralRecord[]> {
  if (CONTRACTS.soul === ZERO) return [];
  const [transfers, awards] = await Promise.all([
    getLogsChunked([CONTRACTS.soul], [TRANSFER_TOPIC]),
    CONTRACTS.points === ZERO ? Promise.resolve([] as RawLog[])
      : getLogsChunked([CONTRACTS.points], [topicOf('PointsAwarded(address,uint256,string)')]),
  ]);
  const awardMap = new Map<string, number>();
  for (const l of awards) {
    const reason = decodeReason(l.data);
    if (reason.startsWith('referral:')) awardMap.set(`${addrFromTopic(l.topics[1])}:${reason}`, Number(wordAt(l.data, 0)));
  }
  const seen = new Set<string>(); const out: ReferralRecord[] = [];
  for (const l of transfers) {
    if (wordAt(l.data, 0) !== 0n) continue;
    const invitee = addrFromTopic(l.topics[1]); const referrer = addrFromTopic(l.topics[2]);
    if (!invitee || !referrer || invitee === referrer || seen.has(invitee)) continue;
    if (referrer === CONTRACTS.points.toLowerCase()) continue; // short-code registry activation
    seen.add(invitee);
    const rp = awardMap.get(`${referrer}:${referralReason(invitee, 'referrer')}`) ?? 0;
    const ip = awardMap.get(`${invitee}:${referralReason(invitee, 'invitee')}`) ?? 0;
    out.push({ invitee, referrer, blockNumber: l.blockNumber.toString(), hash: l.transactionHash,
      status: rp > 0 && ip > 0 ? 'approved' : 'pending', referrerPoints: rp, inviteePoints: ip });
  }
  return out.reverse();
}
/** Short-code registry: referrers activate LS-XXXXXX once with a 0-SOUL
 *  transfer to the points contract; senders are the candidate set. */
export async function fetchReferralRegistry(): Promise<string[]> {
  if (CONTRACTS.soul === ZERO || CONTRACTS.points === ZERO) return [];
  const transfers = await getLogsChunked([CONTRACTS.soul], [TRANSFER_TOPIC]);
  const sink = CONTRACTS.points.toLowerCase(); const out = new Set<string>();
  for (const l of transfers) {
    if (wordAt(l.data, 0) !== 0n) continue;
    if (addrFromTopic(l.topics[2]) === sink) out.add(addrFromTopic(l.topics[1]));
  }
  return [...out];
}
/** Candidate platform addresses for numeric-UID resolution: every
 *  SOUL / fUSDT transfer participant + points holders. */
export async function fetchUidCandidates(): Promise<string[]> {
  const tokens = [CONTRACTS.soul, CONTRACTS.fusdt].filter((a) => a !== ZERO);
  const out = new Set<string>();
  const batches = await Promise.all(tokens.map((a) =>
    getLogsChunked([a], [TRANSFER_TOPIC]).catch(() => [] as RawLog[])));
  for (const logs of batches) for (const l of logs) {
    for (const t of [l.topics[1], l.topics[2]]) {
      const a = addrFromTopic(t);
      if (/^0x[0-9a-f]{40}$/.test(a) && a !== ZERO) out.add(a);
    }
  }
  if (CONTRACTS.points !== ZERO) {
    const holders = await read(CONTRACTS.points, PA, 'pointsHolders').catch(() => [] as string[]);
    for (const a of holders as string[]) out.add(a.toLowerCase());
  }
  return [...out];
}
/** Resolve a small numeric UID (or legacy long UID) to its wallet. */
export async function resolveUidOnChain(uid: string): Promise<string | null> {
  const direct = addressFromUid(uid);
  if (direct) return direct;
  if (!isNumericUid(uid)) return null;
  return addressFromUid(uid, await fetchUidCandidates().catch(() => [] as string[]));
}
/** True once the wallet's UID resolves on-chain (platform activity
 *  or the 0-SOUL activation transfer). The Activate UID button
 *  hides then — activation is once, forever. */
export async function isUidActivatedOnChain(address: string): Promise<boolean> {
  const candidates = await fetchUidCandidates().catch(() => [] as string[]);
  return candidates.includes(address.toLowerCase());
}
export const registerReferralCodeOnChain = (account: LocalAccount): Promise<Hash> => {
  need(CONTRACTS.soul, 'SOUL'); need(CONTRACTS.points, 'POINTS');
  return write(account, CONTRACTS.soul, erc20Abi, 'transfer', [CONTRACTS.points, 0n]);
};
/** Resolve any referral code: legacy long / raw address offline, short
 *  LS-XXXXXX against registry senders + known referrers. */
export async function resolveReferrerCode(input: string): Promise<Address | null> {
  const direct = referrerFromCode(input);
  if (direct) return direct;
  const [registry, records] = await Promise.all([
    fetchReferralRegistry().catch(() => [] as string[]),
    fetchReferrals().catch(() => [] as ReferralRecord[]),
  ]);
  return resolveShortReferralCode(input, [...registry, ...records.map((r) => r.referrer)]);
}
export async function claimReferralOnChain(account: LocalAccount, referrer: Address): Promise<Hash> {
  need(CONTRACTS.soul, 'SOUL');
  if (referrer.toLowerCase() === account.address.toLowerCase()) throw new Error('REFERRAL_SELF');
  const existing = await fetchReferrals().catch(() => [] as ReferralRecord[]);
  if (existing.some((r) => r.invitee === account.address.toLowerCase())) throw new Error('REFERRAL_ALREADY');
  return write(account, CONTRACTS.soul, erc20Abi, 'transfer', [referrer, 0n]);
}
export async function approveReferralOnChain(
  account: LocalAccount, rec: ReferralRecord, referrerPoints: number, inviteePoints: number,
): Promise<Hash> {
  let hash: Hash | null = null;
  if (rec.referrerPoints <= 0 && referrerPoints > 0)
    hash = await awardPointsOnChain(account, rec.referrer as Address, referrerPoints, referralReason(rec.invitee, 'referrer'));
  if (rec.inviteePoints <= 0 && inviteePoints > 0)
    hash = await awardPointsOnChain(account, rec.invitee as Address, inviteePoints, referralReason(rec.invitee, 'invitee'));
  if (!hash) throw new Error('REFERRAL_ALREADY');
  return hash;
}
