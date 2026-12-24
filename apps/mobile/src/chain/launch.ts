/** On-chain TokenFactory / منصة الإطلاق layer. Robinhood Chain Testnet only (mainnet locked). */
import { decodeEventLog, type Address, type Hash, type Hex, type LocalAccount } from 'viem';
import { assertTradingChain } from '../config/chains';
import { CONTRACTS, ZERO } from '../config/contracts';
import { tokenFactoryAbi, launchpadAbi, erc20Abi } from '../abi';
import { publicClient, walletClient, ensureAllowance } from './client';
import { getLogsChunked, topicOf } from './rewards';
import type { Token } from '../config/tokens';
import { safeHttpsUrl, sanitizeSymbol, sanitizeText } from '../utils/security';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const TF = tokenFactoryAbi as any; const LP = launchpadAbi as any;
const pc = () => publicClient(46630);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const read = (address: Address, abi: unknown, functionName: string, args: unknown[] = []) =>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  pc().readContract({ address, abi: abi as any, functionName, args } as any) as Promise<any>;
const write = (account: LocalAccount, address: Address, abi: unknown, functionName: string, args: unknown[] = [], value?: bigint): Promise<Hash> => {
  assertTradingChain(46630);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return walletClient(account).writeContract({ address, abi: abi as any, functionName, args, value } as any);
};
const need = (a: Address, name: string) => { if (a === ZERO) throw new Error(`${name}_NOT_DEPLOYED`); };

/** Presale creation parameters (mirrors the Launchpad contract). */
export interface PresaleParams {
  symbol: string; tokensPerEth: bigint; listingTokensPerEth: bigint; softCap: bigint; hardCap: bigint;
  minContribution: bigint; maxContribution: bigint; startTime: number; endTime: number;
  liquidityBps: number; lockDays: number;
}
/** Tokens the creator must supply: sale allocation + listing liquidity. */
export function presaleTokensRequired(hardCap: bigint, tokensPerEth: bigint, listingTokensPerEth: bigint, liquidityBps: number): bigint {
  const sale = hardCap * tokensPerEth / 10n ** 18n;
  const liqEth = hardCap * BigInt(liquidityBps) / 10000n;
  const liq = liqEth * listingTokensPerEth / 10n ** 18n;
  return sale + liq;
}

export interface TokenMeta { name?: string; symbol?: string; logoUrl?: string; description?: string; }
export const buildMetadataURI = (meta: TokenMeta): string =>
  `data:application/json;base64,${btoa(unescape(encodeURIComponent(JSON.stringify(meta))))}`;
/** Metadata URIs come from arbitrary token creators (untrusted): cap size,
 *  https-only fetch with timeout (no http tracking / local-network probing),
 *  and sanitize every field before it reaches the UI. */
function cleanMeta(raw: unknown): TokenMeta {
  const m = (raw ?? {}) as Record<string, unknown>;
  return {
    name: sanitizeText(m.name, 64) || undefined,
    symbol: sanitizeSymbol(m.symbol) || undefined,
    logoUrl: safeHttpsUrl(m.logoUrl) || undefined,
    description: sanitizeText(m.description, 280) || undefined,
  };
}
export async function parseMetadataURI(uri: string): Promise<TokenMeta> {
  try {
    if (typeof uri !== 'string' || uri.length > 8192) return {};
    if (uri.startsWith('data:application/json;base64,')) {
      return cleanMeta(JSON.parse(decodeURIComponent(escape(atob(uri.slice(29))))));
    }
    if (uri.startsWith('data:application/json,')) {
      return cleanMeta(JSON.parse(decodeURIComponent(uri.slice(22))));
    }
    const url = safeHttpsUrl(uri, 1024);
    if (url) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 5000);
      try {
        const r = await fetch(url, { signal: ctrl.signal, redirect: 'error' });
        if (!r.ok) return {};
        const text = (await r.text()).slice(0, 65_536);
        return cleanMeta(JSON.parse(text));
      } finally { clearTimeout(timer); }
    }
  } catch { /* metadata optional */ }
  return {};
}

export interface PresaleView {
  id: number; token: Address; creator: Address; symbol: string; name: string;
  logoUrl: string; description: string;
  tokensPerEth: bigint; listingTokensPerEth: bigint; softCap: bigint; hardCap: bigint;
  minContribution: bigint; maxContribution: bigint; startTime: number; endTime: number;
  liquidityBps: number; lockDays: number; raised: bigint; state: number;
  myContribution: bigint; participants: number;
}
export async function fetchPresales(me: Address | null): Promise<PresaleView[]> {
  need(CONTRACTS.launchpad, 'LAUNCHPAD');
  const count = Number(await read(CONTRACTS.launchpad, LP, 'presaleCount'));
  const out: PresaleView[] = [];
  for (let id = 0; id < Math.min(count, 100); id++) {
    const p = await read(CONTRACTS.launchpad, LP, 'getPresale', [BigInt(id)]);
    const [state, myContribution, symbol] = await Promise.all([
      read(CONTRACTS.launchpad, LP, 'presaleState', [BigInt(id)]).then(Number).catch(() => 0),
      me ? read(CONTRACTS.launchpad, LP, 'contributionOf', [BigInt(id), me]).catch(() => 0n) : 0n,
      read(p[0], erc20Abi, 'symbol').catch(() => 'TOKEN'),
    ]);
    const meta = await parseMetadataURI(String(p[15] ?? ''));
    out.push({
      id, token: p[0], creator: p[1], symbol: sanitizeSymbol(symbol) || 'TOKEN', name: meta.name ?? sanitizeSymbol(symbol),
      logoUrl: meta.logoUrl ?? '', description: meta.description ?? '',
      tokensPerEth: p[2], listingTokensPerEth: p[3], softCap: p[4], hardCap: p[5],
      minContribution: p[6], maxContribution: p[7],
      startTime: Number(p[8]) * 1000, endTime: Number(p[9]) * 1000,
      liquidityBps: Number(p[10]), lockDays: Math.round(Number(p[11]) / 86400),
      raised: p[12], state, myContribution, participants: 0,
    });
  }
  // Participants from Contributed events (unique users per presale).
  try {
    const logs = await getLogsChunked([CONTRACTS.launchpad], [topicOf('Contributed(uint256,address,uint256)')]);
    const byId = new Map<number, Set<string>>();
    for (const l of logs) {
      const id = Number(BigInt(l.topics[1] ?? '0x0'));
      const user = (l.topics[2] ?? '').toLowerCase();
      if (!byId.has(id)) byId.set(id, new Set());
      byId.get(id)!.add(user);
    }
    for (const p of out) p.participants = byId.get(p.id)?.size ?? 0;
  } catch { /* participants optional */ }
  return out.reverse();
}
/** Launched-token registry from TokenCreated events (for Swap picker / Pools). */
export async function fetchLaunchedTokens(): Promise<Token[]> {
  if (CONTRACTS.tokenFactory === ZERO) return [];
  const logs = await getLogsChunked([CONTRACTS.tokenFactory], [topicOf('TokenCreated(address,address,string,string,uint256,string)')]);
  const tokens: Token[] = [];
  for (const l of logs.slice(-100)) {
    const tokenAddr = `0x${(l.topics[2] ?? '').slice(-40)}` as Address;
    try {
      const [symbol, decimals] = await Promise.all([
        read(tokenAddr, erc20Abi, 'symbol'), read(tokenAddr, erc20Abi, 'decimals'),
      ]);
      const sym = sanitizeSymbol(symbol);
      const dec = Number(decimals);
      if (!sym || !Number.isInteger(dec) || dec < 0 || dec > 36) continue;
      tokens.push({ symbol: sym, name: `${sym} (launched)`, decimals: dec, address: tokenAddr, color: '#ffd27a', glyph: '🚀', custom: true });
    } catch { /* skip */ }
  }
  return tokens;
}
export interface LaunchStats { tokensCreated: bigint; presales: bigint; totalRaised: bigint; totalFees: bigint; projectFeeBps: number; creationFee: bigint; }
export async function fetchLaunchStats(): Promise<LaunchStats> {
  const [tokensCreated, presales, totalRaised, totalFees, projectFeeBps, creationFee] = await Promise.all([
    CONTRACTS.tokenFactory !== ZERO ? read(CONTRACTS.tokenFactory, TF, 'tokensCreated').catch(() => 0n) : 0n,
    CONTRACTS.launchpad !== ZERO ? read(CONTRACTS.launchpad, LP, 'presaleCount').catch(() => 0n) : 0n,
    CONTRACTS.launchpad !== ZERO ? read(CONTRACTS.launchpad, LP, 'totalRaisedAll').catch(() => 0n) : 0n,
    CONTRACTS.launchpad !== ZERO ? read(CONTRACTS.launchpad, LP, 'totalFeesCollected').catch(() => 0n) : 0n,
    CONTRACTS.launchpad !== ZERO ? read(CONTRACTS.launchpad, LP, 'projectFeeBps').then(Number).catch(() => 0) : 0,
    CONTRACTS.tokenFactory !== ZERO ? read(CONTRACTS.tokenFactory, TF, 'creationFee').catch(() => 0n) : 0n,
  ]);
  return { tokensCreated, presales, totalRaised, totalFees, projectFeeBps, creationFee };
}
export const fetchCreationFee = async (): Promise<bigint> =>
  CONTRACTS.tokenFactory === ZERO ? 0n : read(CONTRACTS.tokenFactory, TF, 'creationFee').catch(() => 0n);

export interface CreatedTokenRecord {
  creator: Address; token: Address; name: string; symbol: string;
  totalSupply: bigint; hash: Hash; blockNumber: bigint;
}
function decodeCreatedToken(log: { topics: readonly string[]; data: string; transactionHash: Hash; blockNumber: bigint }): CreatedTokenRecord | null {
  try {
    const decoded = decodeEventLog({
      abi: tokenFactoryAbi, eventName: 'TokenCreated',
      topics: log.topics as [Hex, ...Hex[]], data: log.data as Hex,
    });
    const a = decoded.args as unknown as {
      creator: Address; token: Address; name: string; symbol: string; totalSupply: bigint;
    };
    return {
      creator: a.creator, token: a.token,
      name: sanitizeText(a.name, 64), symbol: sanitizeSymbol(a.symbol).toUpperCase(),
      totalSupply: a.totalSupply, hash: log.transactionHash, blockNumber: log.blockNumber,
    };
  } catch { return null; }
}
/** Creation history for one wallet from TokenCreated events. Newest first. */
export async function fetchCreatedTokens(user: Address | null): Promise<CreatedTokenRecord[]> {
  if (!user || CONTRACTS.tokenFactory === ZERO) return [];
  const logs = await getLogsChunked(
    [CONTRACTS.tokenFactory], [topicOf('TokenCreated(address,address,string,string,uint256,string)')]);
  const me = user.toLowerCase();
  return logs
    .filter((l) => `0x${(l.topics[1] ?? '').slice(-40)}`.toLowerCase() === me)
    .map(decodeCreatedToken)
    .filter((x): x is CreatedTokenRecord => x !== null && !!x.name)
    .reverse();
}
/** The created token contract from a creation tx receipt. */
export async function fetchCreatedTokenByHash(hash: Hash): Promise<CreatedTokenRecord> {
  const receipt = await pc().waitForTransactionReceipt({ hash });
  if (receipt.status !== 'success') throw new Error('TX_REVERTED');
  const topic = topicOf('TokenCreated(address,address,string,string,uint256,string)').toLowerCase();
  const log = receipt.logs.find((l) =>
    l.address.toLowerCase() === CONTRACTS.tokenFactory.toLowerCase()
    && (l.topics[0] ?? '').toLowerCase() === topic);
  const created = log ? decodeCreatedToken(log) : null;
  if (!created) throw new Error('TOKEN_CREATED_NOT_FOUND');
  return created;
}
export async function createTokenOnChain(account: LocalAccount, name: string, symbol: string, totalSupply: bigint, metadataURI: string): Promise<Hash> {
  need(CONTRACTS.tokenFactory, 'TOKEN_FACTORY');
  const fee = await fetchCreationFee();
  return write(account, CONTRACTS.tokenFactory, TF, 'createToken', [name, symbol, totalSupply, metadataURI], fee);
}
export interface CreatePresaleArgs {
  token: Address; tokensPerEth: bigint; listingTokensPerEth: bigint; softCap: bigint; hardCap: bigint;
  minContribution: bigint; maxContribution: bigint; startTime: number; endTime: number;
  liquidityBps: number; lockDays: number; metadataURI: string; tokensRequired: bigint;
}
export async function createPresaleOnChain(account: LocalAccount, a: CreatePresaleArgs): Promise<Hash> {
  need(CONTRACTS.launchpad, 'LAUNCHPAD');
  await ensureAllowance(account, a.token, CONTRACTS.launchpad, a.tokensRequired);
  return write(account, CONTRACTS.launchpad, LP, 'createPresale', [
    a.token, a.tokensPerEth, a.listingTokensPerEth, a.softCap, a.hardCap,
    a.minContribution, a.maxContribution, BigInt(Math.floor(a.startTime / 1000)),
    BigInt(Math.floor(a.endTime / 1000)), BigInt(a.liquidityBps), BigInt(a.lockDays * 86400), a.metadataURI,
  ]);
}
export const contributeOnChain = (a: LocalAccount, id: number, amountEth: bigint) =>
  write(a, CONTRACTS.launchpad, LP, 'contribute', [BigInt(id)], amountEth);
export const claimPresaleOnChain = (a: LocalAccount, id: number) => write(a, CONTRACTS.launchpad, LP, 'claim', [BigInt(id)]);
export const refundPresaleOnChain = (a: LocalAccount, id: number) => write(a, CONTRACTS.launchpad, LP, 'refund', [BigInt(id)]);
export const finalizePresaleOnChain = (a: LocalAccount, id: number) => write(a, CONTRACTS.launchpad, LP, 'finalize', [BigInt(id)]);
export const cancelPresaleOnChain = (a: LocalAccount, id: number) => write(a, CONTRACTS.launchpad, LP, 'cancelPresale', [BigInt(id)]);
export const pauseLaunchpadOnChain = (a: LocalAccount, pause: boolean) => write(a, CONTRACTS.launchpad, LP, pause ? 'pause' : 'unpause');
export const setProjectFeeBpsOnChain = (a: LocalAccount, bps: number) => write(a, CONTRACTS.launchpad, LP, 'setProjectFeeBps', [BigInt(bps)]);
export const setCreationFeeOnChain = (a: LocalAccount, feeWei: bigint) => write(a, CONTRACTS.tokenFactory, TF, 'setCreationFee', [feeWei]);
