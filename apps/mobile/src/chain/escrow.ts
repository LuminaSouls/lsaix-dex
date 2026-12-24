/** ConfiscationEscrow layer (Robinhood Chain Testnet only). Seized platform-custodied assets
 *  are held in حساب الاحتجاز pending appeal: returned in full if the ban was wrong,
 *  released to the project only after a rejected appeal or expired window. */
import { keccak256, toBytes, type Address, type Hash, type LocalAccount } from 'viem';
import { assertTradingChain } from '../config/chains';
import { CONTRACTS, ZERO } from '../config/contracts';
import { escrowAbi } from '../abi';
import { publicClient, walletClient } from './client';
import { getLogsChunked, topicOf } from './rewards';
import { sanitizeText } from '../utils/security';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const EA = escrowAbi as any;
const pc = () => publicClient(46630);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const read = (functionName: string, args: unknown[] = []): Promise<any> =>
  pc().readContract({ address: CONTRACTS.escrow, abi: EA, functionName, args } as never) as Promise<unknown>;
const write = (account: LocalAccount, functionName: string, args: unknown[] = []): Promise<Hash> => {
  assertTradingChain(46630);
  return walletClient(account).writeContract(
    { address: CONTRACTS.escrow, abi: EA, functionName, args } as never);
};
const need = () => { if (CONTRACTS.escrow === ZERO) throw new Error('ESCROW_NOT_DEPLOYED'); };

export type EscrowStatus = 0 | 1 | 2 | 3 | 4; // seized/appeal/returned/rejected/released
export interface EscrowCase {
  id: number; user: Address; reason: string; createdAt: number;
  points: number; soul: bigint; eth: bigint; status: EscrowStatus;
  appealDeadline: number; graceEndsAt: number;
  appealText?: string; evidenceURI?: string; contact?: string;
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const toCase = (id: number, r: any): EscrowCase => ({
  id, user: r[0], reason: sanitizeText(String(r[1] ?? ''), 280),
  createdAt: Number(r[2]) * 1000,
  status: (Math.min(4, Math.max(0, Number(r[3])))) as EscrowStatus,
  appealDeadline: Number(r[4]) * 1000, graceEndsAt: Number(r[5]) * 1000,
  points: Number(r[6]), soul: BigInt(r[7]), eth: BigInt(r[8]),
});
export async function fetchEscrowCase(id: number): Promise<EscrowCase | null> {
  if (CONTRACTS.escrow === ZERO) return null;
  return toCase(id, await read('getCase', [BigInt(id)]));
}
export async function fetchEscrowCaseOf(user: Address): Promise<EscrowCase | null> {
  if (CONTRACTS.escrow === ZERO) return null;
  const r = await read('caseOf', [user]).catch(() => null);
  if (!r || !r[1]) return null;
  return fetchEscrowCase(Number(r[0]));
}
/** Case queue from creation events (names are interface assumptions;
 *  unknown signatures yield an empty queue rather than an error). */
const CASE_EVENTS = [
  'CaseOpened(uint256,address,string,uint256,uint256)',
  'CaseAppended(uint256,address,address,uint256,uint256,uint256)',
];
export async function fetchEscrowCases(): Promise<EscrowCase[]> {
  if (CONTRACTS.escrow === ZERO) return [];
  const logs = await getLogsChunked([CONTRACTS.escrow], CASE_EVENTS.map(topicOf)).catch(() => []);
  const ids = new Set<number>();
  for (const l of logs) {
    const id = Number(BigInt(l.topics[1] ?? '0x0'));
    if (Number.isInteger(id) && id >= 0 && id < 100000) ids.add(id);
  }
  const out: EscrowCase[] = [];
  for (const id of Array.from(ids).slice(-100)) {
    const c = await fetchEscrowCase(id).catch(() => null);
    if (c) out.push(c);
  }
  return out.reverse();
}
export function submitAppealOnChain(
  account: LocalAccount, caseId: number, explanation: string,
  evidenceURI: string, contact: string,
): Promise<Hash> {
  need();
  const text = sanitizeText(explanation, 2000);
  const uri = evidenceURI || `data:text/plain;base64,${btoa(unescape(encodeURIComponent(text.slice(0, 1500))))}`;
  const evidenceHash = keccak256(toBytes(`${text}\n${evidenceURI}\n${contact}`));
  return write(account, 'submitAppeal', [BigInt(caseId), uri, evidenceHash, sanitizeText(contact, 120)]);
}
export const approveAppealOnChain = (a: LocalAccount, caseId: number, unban: boolean) => {
  need(); return write(a, 'approveAppeal', [BigInt(caseId), unban]);
};
export const rejectAppealOnChain = (a: LocalAccount, caseId: number, reason: string) => {
  need(); return write(a, 'rejectAppeal', [BigInt(caseId), sanitizeText(reason, 280)]);
};
export const releaseToProjectOnChain = (a: LocalAccount, caseId: number) => {
  need(); return write(a, 'releaseToProject', [BigInt(caseId)]);
};
