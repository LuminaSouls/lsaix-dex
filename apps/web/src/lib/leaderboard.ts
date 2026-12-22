/** Leaderboard reward tiers + provably-fair random draw (pure, unit-testable).
 *
 * Tiers by points rank: 1–100 OG (guaranteed OG mint), 101–250 WL,
 * 251–500 FCFS priority, plus 200 random winners drawn from eligible
 * addresses ranked below the top 500.
 * Eligibility (owner-configurable): points >= minPoints AND check-ins >=
 * minCheckIns; banned and unresolved-escrow addresses are excluded.
 *
 * Fair draw protocol:
 *  1. Freeze snapshot (block/date + ranked list), filter eligible, sort
 *     addresses ascending, publish listHash = keccak256(addresses joined).
 *  2. Publish seedCommitment = keccak256(seed) BEFORE revealing the seed.
 *  3. Reveal seed; shuffle = Fisher–Yates driven by a mulberry32 PRNG seeded
 *     from the first 4 bytes of keccak256(seed + listHash). Anyone can
 *     recompute the exact winners from (eligible list, seed). */
import { keccak256, toBytes } from 'viem';

export type Tier = 'OG' | 'WL' | 'FCFS' | 'RANDOM' | null;
export interface LeaderboardEntry {
  address: string; points: number; checkIns: number;
  banned?: boolean; escrowUnresolved?: boolean; demo?: boolean;
}
export interface EligibilityConfig { minPoints: number; minCheckIns: number; }
export const DEFAULT_ELIGIBILITY: EligibilityConfig = { minPoints: 100, minCheckIns: 1 };
export const RANDOM_WINNERS = 200;

export const tierForRank = (rank: number): Tier =>
  rank >= 1 && rank <= 100 ? 'OG'
    : rank <= 250 ? 'WL'
      : rank <= 500 ? 'FCFS' : null;

export const isEligible = (e: LeaderboardEntry, cfg: EligibilityConfig): boolean =>
  e.points >= cfg.minPoints && e.checkIns >= cfg.minCheckIns
  && !e.banned && !e.escrowUnresolved;

/** Ranked copy: points desc, address asc as deterministic tiebreak. */
export const rankEntries = (entries: LeaderboardEntry[]): (LeaderboardEntry & { rank: number; tier: Tier })[] =>
  [...entries]
    .sort((a, b) => b.points - a.points || a.address.toLowerCase().localeCompare(b.address.toLowerCase()))
    .map((e, i) => ({ ...e, rank: i + 1, tier: tierForRank(i + 1) }));

export const eligibleBelowTop500 = (
  ranked: (LeaderboardEntry & { rank: number })[], cfg: EligibilityConfig,
): LeaderboardEntry[] =>
  ranked.filter((e) => e.rank > 500 && isEligible(e, cfg));

/** keccak256 of the sorted (ascending, lowercase) eligible address list. */
export const listHashOf = (addresses: string[]): string =>
  keccak256(toBytes([...addresses].map((a) => a.toLowerCase()).sort().join('\n')));

export const seedCommitmentOf = (seed: string): string => keccak256(toBytes(seed));

/** mulberry32 PRNG seeded from keccak256(seed + listHash). */
export function seededRandom(seed: string, listHash: string): () => number {
  const h = keccak256(toBytes(`${seed}:${listHash}`));
  let state = parseInt(h.slice(2, 10), 16) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Deterministic Fisher–Yates shuffle of a copy. */
export function deterministicShuffle<T>(items: T[], seed: string, listHash: string): T[] {
  const out = [...items];
  const rand = seededRandom(seed, listHash);
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

export function drawRandomWinners(
  eligible: LeaderboardEntry[], seed: string, count = RANDOM_WINNERS,
): { winners: LeaderboardEntry[]; listHash: string } {
  const sorted = [...eligible].sort(
    (a, b) => a.address.toLowerCase().localeCompare(b.address.toLowerCase()));
  const listHash = listHashOf(sorted.map((e) => e.address));
  const winners = deterministicShuffle(sorted, seed, listHash).slice(0, count);
  return { winners, listHash };
}

export const toCsv = (rows: { rank?: number; address: string; points: number; tier: string }[]): string =>
  ['rank,address,points,tier',
    ...rows.map((r) => `${r.rank ?? ''},${r.address},${r.points},${r.tier}`)].join('\n');

/** Deterministic simulated leaderboard (demo only, labeled as such):
 *  850 entries so all tiers + the random pool are demonstrable. */
export function demoLeaderboard(myAddress: string | null, myPoints: number, myCheckIns: number): LeaderboardEntry[] {
  const rand = seededRandom('lumina-demo-leaderboard', 'demo');
  const out: LeaderboardEntry[] = [];
  for (let i = 0; i < 850; i++) {
    const addr = `0x${(i + 1).toString(16).padStart(40, '0')}`;
    out.push({
      address: addr,
      points: Math.max(0, Math.round(20000 * Math.exp(-i / 230) + rand() * 300)),
      checkIns: Math.max(0, Math.round(30 * Math.exp(-i / 300) + rand() * 5)),
      banned: i === 17, escrowUnresolved: i === 42, demo: true,
    });
  }
  if (myAddress) {
    out.push({ address: myAddress, points: myPoints, checkIns: myCheckIns, demo: true });
  }
  return out;
}

export const LB_CONFIG_KEY = 'lsaix.leaderboardConfig.v1';
export interface LeaderboardConfig extends EligibilityConfig { snapshotDate: string; }
export const DEFAULT_LB_CONFIG: LeaderboardConfig = { ...DEFAULT_ELIGIBILITY, snapshotDate: '' };
