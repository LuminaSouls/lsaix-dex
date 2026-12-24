/** On-chain moderation layer (Robinhood Chain Testnet only; mainnet locked for writes).
 *  Interface: Moderation.statusOf/isBanned/warningCount/getRecord/warn/ban/
 *  unban/clearWarnings + confiscation entry points on Points/Staking/
 *  منصة الإطلاق. Confiscation only moves platform-custodied assets to the
 *  project wallet — external wallet assets cannot be seized. */
import type { Address, Hash, LocalAccount } from 'viem';
import { assertTradingChain } from '../config/chains';
import { CONTRACTS, ZERO } from '../config/contracts';
import {
  moderationAbi, pointsModerationAbi, stakingModerationAbi, launchpadModerationAbi,
} from '../abi';
import { publicClient, walletClient } from './client';
import { getLogsChunked, topicOf } from './rewards';
import { sanitizeText } from '../utils/security';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const MA = moderationAbi as any; const PM = pointsModerationAbi as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const SM = stakingModerationAbi as any; const LM = launchpadModerationAbi as any;
const pc = () => publicClient(46630);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const read = (address: Address, abi: unknown, functionName: string, args: unknown[] = []): Promise<any> =>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  pc().readContract({ address, abi: abi as any, functionName, args } as any) as Promise<any>;
const write = (account: LocalAccount, address: Address, abi: unknown, functionName: string, args: unknown[] = []): Promise<Hash> => {
  assertTradingChain(46630);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return walletClient(account).writeContract({ address, abi: abi as any, functionName, args } as any);
};
const need = (a: Address, name: string) => { if (a === ZERO) throw new Error(`${name}_NOT_DEPLOYED`); };

export type ModStatus = 0 | 1 | 2; // 0 none 1 warned 2 banned
export interface ModRecord {
  address: Address; status: ModStatus; warningCount: number;
  lastReason: string; updatedAt: number; actor: string; flagged: boolean;
}
export async function fetchModRecord(user: Address): Promise<ModRecord | null> {
  if (CONTRACTS.moderation === ZERO) return null;
  const r = await read(CONTRACTS.moderation, MA, 'getRecord', [user]);
  const status = (Number(r[0]) === 2 ? 2 : Number(r[0]) === 1 ? 1 : 0) as ModStatus;
  return {
    address: user, status, warningCount: Number(r[1]),
    lastReason: sanitizeText(String(r[2] ?? ''), 280),
    updatedAt: Number(r[3]) * 1000, actor: String(r[4] ?? ''), flagged: status !== 0,
  };
}
export const warnOnChain = (a: LocalAccount, user: Address, reason: string) => {
  need(CONTRACTS.moderation, 'MODERATION');
  return write(a, CONTRACTS.moderation, MA, 'warn', [user, reason]);
};
export const banOnChain = (a: LocalAccount, user: Address, reason: string) => {
  need(CONTRACTS.moderation, 'MODERATION');
  return write(a, CONTRACTS.moderation, MA, 'ban', [user, reason]);
};
export const unbanOnChain = (a: LocalAccount, user: Address) => {
  need(CONTRACTS.moderation, 'MODERATION');
  return write(a, CONTRACTS.moderation, MA, 'unban', [user]);
};
export const clearWarningsOnChain = (a: LocalAccount, user: Address) => {
  need(CONTRACTS.moderation, 'MODERATION');
  return write(a, CONTRACTS.moderation, MA, 'clearWarnings', [user]);
};
export const confiscatePointsOnChain = (a: LocalAccount, user: Address, reason: string) => {
  need(CONTRACTS.points, 'POINTS');
  return write(a, CONTRACTS.points, PM, 'confiscatePoints', [user, reason]);
};
export const confiscateStakingOnChain = (a: LocalAccount, user: Address, reason: string) => {
  need(CONTRACTS.staking, 'STAKING');
  return write(a, CONTRACTS.staking, SM, 'confiscate', [user, reason]);
};
export const confiscatePresaleOnChain = (a: LocalAccount, id: number, user: Address, reason: string) => {
  need(CONTRACTS.launchpad, 'LAUNCHPAD');
  return write(a, CONTRACTS.launchpad, LM, 'confiscatePresale', [BigInt(id), user, reason]);
};
export const invalidCodeAttemptsOnChain = async (user: Address): Promise<number> => {
  if (CONTRACTS.points === ZERO) return 0;
  return Number(await read(CONTRACTS.points, PM, 'invalidCodeAttempts', [user]).catch(() => 0n));
};
/** Redeem via tryRedeemCode: simulate first for the boolean result, then
 *  send the real tx either way so an invalid attempt is recorded on-chain
 *  (anti-abuse counter). Returns whether the code was accepted. */
export async function tryRedeemCodeOnChain(account: LocalAccount, code: string): Promise<{ hash: Hash; ok: boolean }> {
  need(CONTRACTS.points, 'POINTS');
  assertTradingChain(46630);
  let ok = false;
  try {
    const sim = await pc().simulateContract({
      address: CONTRACTS.points, abi: PM, functionName: 'tryRedeemCode',
      args: [code], account: account.address,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
    ok = !!(sim as { result?: boolean }).result;
  } catch { ok = false; }
  const hash = await write(account, CONTRACTS.points, PM, 'tryRedeemCode', [code]);
  return { hash, ok };
}
/** Warned/banned/flagged lists + history from Moderation events.
 *  Event names are the agreed interface assumption; unknown signatures
 *  simply yield no logs. Current status is re-read per address. */
export interface ModHistoryEntry { action: string; address: string; at: number; hash: string; }
const MOD_EVENTS: [string, string][] = [
  ['UserWarned(address,string,address)', 'warn'],
  ['UserBanned(address,string,address)', 'ban'],
  ['UserUnbanned(address,address)', 'unban'],
  ['WarningsCleared(address,address)', 'clearWarnings'],
];
export async function fetchModLists(): Promise<{ records: ModRecord[]; history: ModHistoryEntry[] }> {
  if (CONTRACTS.moderation === ZERO) return { records: [], history: [] };
  const logs = await getLogsChunked(
    [CONTRACTS.moderation], MOD_EVENTS.map(([sig]) => topicOf(sig)),
  ).catch(() => []);
  const byTopic = new Map(MOD_EVENTS.map(([sig, action]) => [topicOf(sig), action]));
  const history: ModHistoryEntry[] = [];
  const users = new Set<string>();
  for (const l of logs.slice(-200)) {
    const user = `0x${(l.topics[1] ?? '').slice(-40)}` as Address;
    if (user.length !== 42) continue;
    users.add(user.toLowerCase());
    history.push({
      action: byTopic.get(l.topics[0]!) ?? 'moderation', address: user,
      at: 0, hash: l.transactionHash,
    });
  }
  const records: ModRecord[] = [];
  for (const u of Array.from(users).slice(0, 100)) {
    const rec = await fetchModRecord(u as Address).catch(() => null);
    if (rec && (rec.status !== 0 || rec.warningCount > 0)) records.push(rec);
  }
  return { records, history: history.reverse() };
}
