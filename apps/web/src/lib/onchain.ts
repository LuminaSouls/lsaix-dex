/** On-chain paths for the deployed Robinhood Chain Testnet contracts.
 *  Reads via viem public client; writes via the local wallet after
 *  requireTradingWallet() asserts Robinhood Chain (mainnet hard-locked). */
import { decodeEventLog, keccak256, toBytes, type Address, type Hash, type Hex } from 'viem';
import { ACTIVE_FAUCET, CONTRACTS, DEPLOYMENT_BLOCK, OWNER_ADDRESS, POOL_PAIRS, ZERO, faucetIsV2, tokenByAddress, tokenBySymbol, type TokenSymbol } from '../config';
import { referralReason, referrerFromCode, resolveShortReferralCode, type ReferralRecord } from './referral';
import { addressFromUid, isNumericUid } from './uid';
import {
  erc20Abi, factoryAbi, pairAbi, routerAbi, faucetAbi, faucetV2Abi, pointsAbi,
  stakingAbi, checkinAbi, tokenFactoryAbi, launchpadAbi,
  moderationAbi, pointsModerationAbi, stakingModerationAbi,
  launchpadModerationAbi, escrowAbi,
} from '../abi';
import { sanitizeSymbol, sanitizeText } from './security';
import { publicClient, getWalletClient, requireTradingWallet } from './wallet';

const deadline = () => BigInt(Math.floor(Date.now() / 1000) + 1200);
const addrOf = (sym: TokenSymbol): Address => {
  if (sym === 'ETH') return CONTRACTS.weth;
  const a = tokenBySymbol(sym).address;
  if (!a || a === ZERO) throw new Error(`TOKEN_NOT_CONFIGURED:${sym}`);
  return a;
};
async function write(address: Address, abi: never, functionName: string, args: unknown[], value?: bigint): Promise<Hash> {
  await requireTradingWallet();
  // Do NOT pass `account` here: requireTradingWallet returns the address
  // string, and viem treats a string account as a JSON-RPC (node-managed)
  // account, sending eth_sendTransaction to the public RPC, which rejects
  // it ("Invalid parameters"). The wallet client already carries the local
  // PrivateKeyAccount, so omitting it signs locally and broadcasts
  // eth_sendRawTransaction.
  return getWalletClient().writeContract({
    address, abi, functionName, args, value,
  } as never);
}
const read = <T>(address: Address, abi: never, functionName: string, args: unknown[] = []): Promise<T> =>
  publicClient.readContract({ address, abi, functionName, args } as never) as Promise<T>;

/* ---------------- Reads ---------------- */
export async function readBalances(account: Address): Promise<Record<string, bigint>> {
  const syms: TokenSymbol[] = ['SOUL', 'WETH', 'tUSDC', 'tUSDT', 'tDAI', 'tWBTC', 'tLINK', 'USDT'];
  const out: Record<string, bigint> = {};
  out.ETH = await publicClient.getBalance({ address: account });
  await Promise.all(syms.map(async (s) => {
    const a = tokenBySymbol(s).address;
    out[s] = a && a !== ZERO ? await read<bigint>(a, erc20Abi as never, 'balanceOf', [account]).catch(() => 0n) : 0n;
  }));
  return out;
}
export interface OnchainPool { pair: Address; token0: Address; token1: Address; reserve0: bigint; reserve1: bigint; }
export async function readPool(a: TokenSymbol, b: TokenSymbol): Promise<OnchainPool | null> {
  const pair = await read<Address>(CONTRACTS.factory, factoryAbi as never, 'getPair', [addrOf(a), addrOf(b)]);
  if (!pair || pair === ZERO) return null;
  const [reserves, token0, token1] = await Promise.all([
    read<readonly [bigint, bigint, number]>(pair, pairAbi as never, 'getReserves'),
    read<Address>(pair, pairAbi as never, 'token0'),
    read<Address>(pair, pairAbi as never, 'token1'),
  ]);
  return { pair, token0, token1, reserve0: reserves[0], reserve1: reserves[1] };
}
export async function readAllPairs(): Promise<Address[]> {
  const len = await read<bigint>(CONTRACTS.factory, factoryAbi as never, 'allPairsLength');
  const idx = Array.from({ length: Math.min(Number(len), 64) }, (_, i) => i);
  return Promise.all(idx.map((i) => read<Address>(CONTRACTS.factory, factoryAbi as never, 'allPairs', [BigInt(i)])));
}
export const readFeeBps = () => read<bigint>(CONTRACTS.router, routerAbi as never, 'feeBps');
export interface ChainQuote {
  amountOut: bigint; path: Address[]; feeSoul: bigint;
  reserveIn: bigint; reserveOut: bigint;
  /** Approx. price impact % from pool depth (amountIn vs reserveIn). */
  priceImpactPct: number;
  /** Recommended max input = 5% of reserveIn; hard max = 10%. */
  recommendedMaxIn: bigint; hardMaxIn: bigint;
}
export async function quoteOnchain(from: TokenSymbol, to: TokenSymbol, amountIn: bigint): Promise<ChainQuote> {
  const path = [addrOf(from), addrOf(to)];
  const [amounts, feeSoul, pool] = await Promise.all([
    read<readonly bigint[]>(CONTRACTS.router, routerAbi as never, 'getAmountsOut', [amountIn, path]),
    read<bigint>(CONTRACTS.router, routerAbi as never, 'getSoulFeeExactIn', [amountIn, path]).catch(() => 0n),
    readPool(from, to).catch(() => null),
  ]);
  let reserveIn = 0n; let reserveOut = 0n;
  if (pool) {
    const fromIs0 = pool.token0.toLowerCase() === path[0]!.toLowerCase();
    reserveIn = fromIs0 ? pool.reserve0 : pool.reserve1;
    reserveOut = fromIs0 ? pool.reserve1 : pool.reserve0;
  }
  const priceImpactPct = reserveIn > 0n
    ? Number(amountIn * 10000n / (reserveIn + amountIn)) / 100 : 0;
  return {
    amountOut: amounts[amounts.length - 1] ?? 0n, path, feeSoul,
    reserveIn, reserveOut, priceImpactPct,
    recommendedMaxIn: reserveIn / 20n, hardMaxIn: reserveIn / 10n,
  };
}
export const readPoints = async (user: Address) => {
  const [points, volume] = await Promise.all([
    read<bigint>(CONTRACTS.points, pointsAbi as never, 'points', [user]),
    read<bigint>(CONTRACTS.points, pointsAbi as never, 'cumulativeVolume', [user]),
  ]);
  return { points, volume };
};
export interface OnchainStakePosition {
  id: number; amount: bigint; startTime: number; unlockTime: number;
  tier: number; aprBps: number; active: boolean;
  pendingRewards: bigint; pendingPoints: bigint;
}
export interface OnchainStaking {
  count: bigint;
  /** null = read failed (unknown) — never display as a false 0. */
  totalStaked: bigint | null; rewardsPool: bigint | null;
  positions: OnchainStakePosition[];
  tiers: { tier: number; days: number; aprBps: number; multiplierBps: number }[];
}
export const readStaking = async (user: Address): Promise<OnchainStaking> => {
  const [count, totalStaked, rewardsPool, tiers] = await Promise.all([
    read<bigint>(CONTRACTS.staking, stakingAbi as never, 'positionCount', [user]),
    read<bigint>(CONTRACTS.staking, stakingAbi as never, 'totalStaked').catch(() => null),
    read<bigint>(CONTRACTS.staking, stakingAbi as never, 'rewardsPoolBalance').catch(() => null),
    Promise.all([0, 1, 2, 3, 4].map(async (tier) => {
      const [duration, aprBps, multiplierBps] = await Promise.all([
        read<bigint>(CONTRACTS.staking, stakingAbi as never, 'tierDuration', [tier]).catch(() => 0n),
        read<bigint>(CONTRACTS.staking, stakingAbi as never, 'tierAprBps', [tier]).catch(() => 0n),
        read<bigint>(CONTRACTS.staking, stakingAbi as never, 'tierMultiplierBps', [tier]).catch(() => 0n),
      ]);
      return { tier, days: Math.round(Number(duration) / 86400), aprBps: Number(aprBps), multiplierBps: Number(multiplierBps) };
    })),
  ]);
  const positions = await Promise.all(Array.from({ length: Math.min(Number(count), 50) }, async (_, i) => {
    const p = await read<readonly [bigint, bigint, bigint, number, bigint, bigint, boolean]>(
      CONTRACTS.staking, stakingAbi as never, 'getPosition', [user, BigInt(i)]);
    const [pendingRewards, pendingPoints] = await Promise.all([
      read<bigint>(CONTRACTS.staking, stakingAbi as never, 'pendingRewards', [user, BigInt(i)]).catch(() => 0n),
      read<bigint>(CONTRACTS.staking, stakingAbi as never, 'pendingStakingPoints', [user, BigInt(i)]).catch(() => 0n),
    ]);
    return {
      id: i, amount: p[0], startTime: Number(p[1]) * 1000, unlockTime: Number(p[2]) * 1000,
      tier: Number(p[3]), aprBps: Number(p[4]), active: !!p[6], pendingRewards, pendingPoints,
    };
  }));
  return { count, totalStaked, rewardsPool, positions, tiers };
};
export const readCheckin = async (user: Address) => {
  const [streak, can] = await Promise.all([
    read<bigint>(CONTRACTS.checkin, checkinAbi as never, 'currentStreak', [user]),
    read<boolean>(CONTRACTS.checkin, checkinAbi as never, 'canCheckInToday', [user]),
  ]);
  return { streak, canCheckInToday: can };
};
export const readLpBalance = (pair: Address, user: Address) =>
  read<bigint>(pair, pairAbi as never, 'balanceOf', [user]);
export interface OnchainPoolView {
  pair: Address; a: TokenSymbol; b: TokenSymbol;
  reserveA: bigint; reserveB: bigint; lpTotal: bigint; lpMine: bigint;
  /** True when `a` is the pair's token0 (Swap/Sync event argument order). */
  aIsToken0: boolean;
}
/** All configured pools with the user's LP balance. Per-pool resilience:
 *  one failing pair read must not hide every other position (the live UI
 *  a failing pool must not blank the whole list). */
export async function readPools(user: Address | null): Promise<OnchainPoolView[]> {
  // Configured pairs PLUS every pool actually created on the factory whose
  // tokens are known (e.g. a user-created SOUL/tDAI). Without discovery the
  // UI treated an existing pool as "create pool", never quoted its ratio,
  // and add-liquidity reverted InsufficientAAmount on mismatched amounts.
  const pairs: [TokenSymbol, TokenSymbol][] = [...POOL_PAIRS];
  try {
    const addrs = await readAllPairs();
    const discovered = await Promise.all(addrs.map(async (pair) => {
      try {
        const [t0, t1] = await Promise.all([
          read<Address>(pair, pairAbi as never, 'token0'),
          read<Address>(pair, pairAbi as never, 'token1'),
        ]);
        const s0 = tokenByAddress(t0)?.symbol, s1 = tokenByAddress(t1)?.symbol;
        return s0 && s1 ? [s0, s1] as [TokenSymbol, TokenSymbol] : null;
      } catch { return null; }
    }));
    for (const d of discovered) {
      if (d && !pairs.some(([x, y]) => (x === d[0] && y === d[1]) || (x === d[1] && y === d[0]))) pairs.push(d);
    }
  } catch { /* factory read failed: configured pairs still load */ }
  const rows = await Promise.all(pairs.map(async ([a, b]): Promise<OnchainPoolView | null> => {
    try {
      const info = await readPool(a, b);
      if (!info) return null;
      const [lpTotal, lpMine] = await Promise.all([
        read<bigint>(info.pair, pairAbi as never, 'totalSupply'),
        user ? readLpBalance(info.pair, user) : Promise.resolve(0n),
      ]);
      const aIs0 = info.token0.toLowerCase() === addrOf(a).toLowerCase();
      return {
        pair: info.pair, a, b,
        reserveA: aIs0 ? info.reserve0 : info.reserve1,
        reserveB: aIs0 ? info.reserve1 : info.reserve0,
        lpTotal, lpMine, aIsToken0: aIs0,
      };
    } catch { return null; }
  }));
  return rows.filter((x): x is OnchainPoolView => x !== null);
}
const activeFaucetAbi = () => (faucetIsV2 ? faucetV2Abi : faucetAbi) as never;
export interface FaucetTokenInfo { token: Address; amount: bigint; mintOnClaim: boolean; }
/** Configured faucet tokens. Legacy faucet tokens are all funded mode;
 *  FaucetV2 reports mint-on-claim per token (SOUL stays funded). */
export async function readFaucetTokens(): Promise<FaucetTokenInfo[]> {
  if (faucetIsV2) {
    const [tokens, amounts, mintFlags] = await read<readonly [readonly Address[], readonly bigint[], readonly boolean[]]>(
      ACTIVE_FAUCET, faucetV2Abi as never, 'getFaucetTokens');
    return tokens.map((token, i) => ({ token, amount: amounts[i] ?? 0n, mintOnClaim: !!mintFlags[i] }));
  }
  const [tokens, amounts] = await read<readonly [readonly Address[], readonly bigint[]]>(
    ACTIVE_FAUCET, faucetAbi as never, 'getFaucetTokens');
  return tokens.map((token, i) => ({ token, amount: amounts[i] ?? 0n, mintOnClaim: false }));
}
export async function readFaucetStatus(user: Address) {
  const [cooldownSec, lastClaimSec] = await Promise.all([
    read<bigint>(ACTIVE_FAUCET, activeFaucetAbi(), 'cooldown'),
    read<bigint>(ACTIVE_FAUCET, activeFaucetAbi(), 'lastClaimAt', [user]),
  ]);
  return {
    cooldownSec,
    lastClaimSec,
    readyAtMs: lastClaimSec > 0n ? Number(lastClaimSec + cooldownSec) * 1000 : 0,
  };
}
export interface FaucetInventoryItem extends FaucetTokenInfo {
  symbol: string; faucetBalance: bigint; ownerBalance: bigint;
  /** Claims the funded balance can still pay; null = mint-on-claim (unlimited). */
  claimsLeft: bigint | null;
}
/** Faucet inventory for the admin monitor: mint-on-claim tokens never run
 *  dry; funded tokens (SOUL) report how many claims remain. */
export async function readFaucetInventory(): Promise<FaucetInventoryItem[]> {
  const infos = await readFaucetTokens();
  return Promise.all(infos.filter((x) => x.amount > 0n).map(async (info) => {
    const [faucetBalance, ownerBalance] = await Promise.all([
      // No catch: a failed balance read must surface as "unknown",
      // never as a false "faucet empty" (0) for a funded faucet.
      read<bigint>(info.token, erc20Abi as never, 'balanceOf', [ACTIVE_FAUCET]),
      read<bigint>(info.token, erc20Abi as never, 'balanceOf', [OWNER_ADDRESS]).catch(() => 0n),
    ]);
    return {
      ...info,
      symbol: tokenByAddress(info.token)?.symbol ?? info.token.slice(0, 8),
      faucetBalance, ownerBalance,
      claimsLeft: info.mintOnClaim ? null : faucetBalance / info.amount,
    };
  }));
}
/** Wait until a submitted tx is mined; throws when it reverted. Used by
 *  claims whose confirmation form closes automatically on success, so the
 *  countdown is only shown after the claim really landed. */
export async function waitForTx(hash: Hash): Promise<void> {
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== 'success') throw new Error('TX_REVERTED');
}
export const readPresaleCount = () => read<bigint>(CONTRACTS.launchpad, launchpadAbi as never, 'presaleCount');
export const readPresale = (id: bigint) =>
  read<readonly unknown[]>(CONTRACTS.launchpad, launchpadAbi as never, 'getPresale', [id]);
export const readCreationFee = () => read<bigint>(CONTRACTS.tokenFactory, tokenFactoryAbi as never, 'creationFee');
export type PresaleStatus = 'live' | 'upcoming' | 'ended-ok' | 'ended-fail' | 'finalized' | 'cancelled';
export interface PresaleView {
  id: number; token: Address; creator: Address; symbol: string; name: string;
  description: string; logoUrl: string;
  tokensPerEth: bigint; softCap: bigint; hardCap: bigint; raised: bigint;
  startTime: number; endTime: number; finalized: boolean; cancelled: boolean;
  myContribution: bigint; mine: boolean; status: PresaleStatus;
}
export const presaleStatusOf = (
  p: { startTime: number; endTime: number; raised: bigint; softCap: bigint; finalized: boolean; cancelled: boolean },
  now = Date.now(),
): PresaleStatus => {
  if (p.cancelled) return 'cancelled';
  if (p.finalized) return 'finalized';
  if (now < p.startTime) return 'upcoming';
  if (now <= p.endTime) return 'live';
  return p.raised >= p.softCap ? 'ended-ok' : 'ended-fail';
};
/** All presales from the Launchpad contract (newest last), with the
 *  caller's contribution. Token symbol/name come from the token
 *  contract; description/logo from the presale metadata when present. */
export async function readPresales(user: Address | null): Promise<PresaleView[]> {
  const count = Number(await readPresaleCount().catch(() => 0n));
  const n = Math.min(Number.isFinite(count) ? count : 0, 200);
  const rows = await Promise.all(Array.from({ length: n }, async (_, id): Promise<PresaleView | null> => {
    try {
      const r = await readPresale(BigInt(id));
      const token = r[0] as Address; const creator = r[1] as Address;
      const [symbol, myContribution] = await Promise.all([
        read<string>(token, erc20Abi as never, 'symbol').catch(() => ''),
        user
          ? read<bigint>(CONTRACTS.launchpad, launchpadAbi as never, 'contributionOf', [BigInt(id), user]).catch(() => 0n)
          : Promise.resolve(0n),
      ]);
      const meta = typeof r[15] === 'string' ? r[15] : '';
      const base = {
        startTime: Number(r[8] as bigint) * 1000, endTime: Number(r[9] as bigint) * 1000,
        raised: r[12] as bigint, softCap: r[4] as bigint,
        finalized: r[13] === true, cancelled: r[14] === true,
      };
      return {
        id, token, creator,
        symbol: sanitizeText(symbol, 16) || token.slice(0, 8),
        name: sanitizeText(symbol, 16) || token.slice(0, 8),
        description: meta.startsWith('data:') || meta.startsWith('http') ? '' : sanitizeText(meta, 280),
        logoUrl: '',
        tokensPerEth: r[2] as bigint, hardCap: r[5] as bigint,
        myContribution,
        mine: !!user && creator.toLowerCase() === user.toLowerCase(),
        ...base, status: presaleStatusOf(base),
      };
    } catch { return null; }
  }));
  return rows.filter((x): x is PresaleView => x !== null);
}

/* ---------------- Writes (all Robinhood Chain-locked via requireTradingWallet) ---------------- */
export async function approveToken(sym: TokenSymbol, spender: Address, amount: bigint): Promise<Hash> {
  return write(addrOf(sym), erc20Abi as never, 'approve', [spender, amount]);
}
export async function ensureAllowance(sym: TokenSymbol, owner: Address, spender: Address, amount: bigint): Promise<Hash | null> {
  if (sym === 'ETH') return null;
  const current = await read<bigint>(addrOf(sym), erc20Abi as never, 'allowance', [owner, spender]);
  if (current >= amount) return null;
  const hash = await approveToken(sym, spender, amount);
  await waitForTx(hash); // throws TX_REVERTED if the approval failed
  // Re-read: a lagging RPC must not let the swap run with stale allowance
  // (that is exactly what produced TransferFromFailed 0x7939f424).
  const after = await read<bigint>(addrOf(sym), erc20Abi as never, 'allowance', [owner, spender]);
  if (after < amount) throw new Error('ALLOWANCE_FAILED');
  return hash;
}
async function requireBalance(sym: TokenSymbol, owner: Address, amount: bigint): Promise<void> {
  const bal = sym === 'ETH'
    ? await publicClient.getBalance({ address: owner })
    : await read<bigint>(addrOf(sym), erc20Abi as never, 'balanceOf', [owner]);
  if (bal < amount) throw new Error('TRANSFER_FROM_FAILED');
}
export async function swapOnchain(from: TokenSymbol, to: TokenSymbol, amountIn: bigint, minOut: bigint): Promise<Hash> {
  const account = await requireTradingWallet();
  const path = [addrOf(from), addrOf(to)];
  // Fresh balance preflight: never send a swap the wallet cannot fund
  // (stale cached balances caused TransferFromFailed reverts).
  await requireBalance(from, account, amountIn);
  // Platform fee is collected in SOUL (on top when neither side is SOUL).
  if (from !== 'SOUL' && to !== 'SOUL') {
    const feeSoul = await read<bigint>(CONTRACTS.router, routerAbi as never, 'getSoulFeeExactIn', [amountIn, path]);
    if (feeSoul > 0n) { await requireBalance('SOUL', account, feeSoul); await ensureAllowance('SOUL', account, CONTRACTS.router, feeSoul); }
  }
  if (from === 'ETH') {
    return write(CONTRACTS.router, routerAbi as never, 'swapExactETHForTokens', [minOut, path, account, deadline()], amountIn);
  }
  await ensureAllowance(from, account, CONTRACTS.router, amountIn);
  if (to === 'ETH') {
    return write(CONTRACTS.router, routerAbi as never, 'swapExactTokensForETH', [amountIn, minOut, path, account, deadline()]);
  }
  return write(CONTRACTS.router, routerAbi as never, 'swapExactTokensForTokens', [amountIn, minOut, path, account, deadline()]);
}
/** Router-optimal deposit amounts for an existing pool: the router only
 *  pulls the proportional side, and mins of 99% of the *desired* amounts
 *  revert InsufficientAAmount/BAmount whenever the typed ratio differs
 *  from the pool ratio (exactly the SOUL/tDAI failure). Quote the optimal
 *  pair from live reserves first; a brand-new pool keeps desired amounts. */
async function optimalAmounts(a: TokenSymbol, b: TokenSymbol, amtA: bigint, amtB: bigint): Promise<[bigint, bigint]> {
  try {
    const info = await readPool(a, b);
    if (!info) return [amtA, amtB];
    const aIs0 = info.token0.toLowerCase() === addrOf(a).toLowerCase();
    const rA = aIs0 ? info.reserve0 : info.reserve1;
    const rB = aIs0 ? info.reserve1 : info.reserve0;
    if (rA === 0n || rB === 0n) return [amtA, amtB];
    const amtBOptimal = (amtA * rB) / rA;
    if (amtBOptimal <= amtB) return [amtA, amtBOptimal];
    return [(amtB * rA) / rB, amtB];
  } catch { return [amtA, amtB]; }
}
export async function addLiquidityOnchain(a: TokenSymbol, b: TokenSymbol, amtA: bigint, amtB: bigint): Promise<Hash> {
  const account = await requireTradingWallet();
  if (a === 'ETH' || b === 'ETH') {
    const token = a === 'ETH' ? b : a;
    const [amtToken, amtEth] = await optimalAmounts(token, 'WETH',
      a === 'ETH' ? amtB : amtA, a === 'ETH' ? amtA : amtB);
    if (amtToken <= 0n || amtEth <= 0n) throw new Error('INSUFFICIENT');
    await requireBalance(token, account, amtToken);
    await ensureAllowance(token, account, CONTRACTS.router, amtToken);
    return write(CONTRACTS.router, routerAbi as never, 'addLiquidityETH',
      [addrOf(token), amtToken, (amtToken * 99n) / 100n, (amtEth * 99n) / 100n, account, deadline()], amtEth);
  }
  const [optA, optB] = await optimalAmounts(a, b, amtA, amtB);
  if (optA <= 0n || optB <= 0n) throw new Error('INSUFFICIENT');
  await requireBalance(a, account, optA);
  await requireBalance(b, account, optB);
  await ensureAllowance(a, account, CONTRACTS.router, optA);
  await ensureAllowance(b, account, CONTRACTS.router, optB);
  return write(CONTRACTS.router, routerAbi as never, 'addLiquidity',
    [addrOf(a), addrOf(b), optA, optB, (optA * 99n) / 100n, (optB * 99n) / 100n, account, deadline()]);
}
/** Admin liquidity top-up: same router path as addLiquidityOnchain
 *  (approve each token when needed, then addLiquidity / addLiquidityETH),
 *  but hard-gated to the owner wallet — no other wallet can sign it. */
export async function addAdminLiquidityOnchain(a: TokenSymbol, b: TokenSymbol, amtA: bigint, amtB: bigint): Promise<Hash> {
  const account = await requireTradingWallet();
  if (account.toLowerCase() !== OWNER_ADDRESS.toLowerCase()) throw new Error('OWNER_ONLY');
  return addLiquidityOnchain(a, b, amtA, amtB);
}
/** Estimated network fee (wei) for approve(s) + addLiquidity at the
 *  current gas price; null when the gas price cannot be read. */
export async function estimateAddLiquidityFeeWei(
  account: Address, a: TokenSymbol, b: TokenSymbol, amtA: bigint, amtB: bigint,
): Promise<bigint | null> {
  try {
    const gasPrice = await publicClient.getGasPrice();
    let approvals = 0;
    for (const [sym, amt] of [[a, amtA], [b, amtB]] as const) {
      if (sym === 'ETH' || amt <= 0n) continue;
      const current = await read<bigint>(addrOf(sym), erc20Abi as never, 'allowance', [account, CONTRACTS.router])
        .catch(() => 0n);
      if (current < amt) approvals += 1;
    }
    return gasPrice * BigInt(230000 + approvals * 55000);
  } catch { return null; }
}
export async function removeLiquidityOnchain(a: TokenSymbol, b: TokenSymbol, liquidity: bigint): Promise<Hash> {
  const account = await requireTradingWallet();
  const poolInfo = await readPool(a, b);
  if (!poolInfo) throw new Error('NO_POOL');
  await ensureAllowancePair(poolInfo.pair, account, CONTRACTS.router, liquidity);
  if (a === 'ETH' || b === 'ETH') {
    const token = a === 'ETH' ? b : a;
    return write(CONTRACTS.router, routerAbi as never, 'removeLiquidityETH', [addrOf(token), liquidity, 0n, 0n, account, deadline()]);
  }
  return write(CONTRACTS.router, routerAbi as never, 'removeLiquidity', [addrOf(a), addrOf(b), liquidity, 0n, 0n, account, deadline()]);
}
async function ensureAllowancePair(pair: Address, owner: Address, spender: Address, amount: bigint): Promise<void> {
  const current = await read<bigint>(pair, pairAbi as never, 'allowance', [owner, spender]);
  if (current >= amount) return;
  const hash = await write(pair, pairAbi as never, 'approve', [spender, amount]);
  await publicClient.waitForTransactionReceipt({ hash });
}
export const claimFaucetOnchain = () => write(ACTIVE_FAUCET, activeFaucetAbi(), 'claim', []);
/** Refill funded faucet tokens (SOUL) from the project wallet. Only the
 *  project wallet itself can sign this — the admin UI alerts and prepares
 *  the amounts; nobody else's funds are ever moved. */
export async function refillFaucetOnchain(items: { token: Address; amount: bigint }[]): Promise<Hash> {
  const account = await requireTradingWallet();
  if (account.toLowerCase() !== OWNER_ADDRESS.toLowerCase()) throw new Error('OWNER_ONLY');
  let last: Hash | null = null;
  for (const item of items) {
    if (item.amount <= 0n) continue;
    last = await write(item.token, erc20Abi as never, 'transfer', [ACTIVE_FAUCET, item.amount]);
    await waitForTx(last);
  }
  if (!last) throw new Error('INVALID_AMOUNT');
  return last;
}
/** Plain wallet send (Wallet page): native ETH via sendTransaction,
 *  ERC-20 via transfer. Like write(), never pass `account` as an address
 *  string — the wallet client already carries the local account, so viem
 *  signs locally (eth_sendRawTransaction) instead of asking the public RPC
 *  to send from a node-managed account it does not hold. */
export async function sendOnchain(sym: TokenSymbol, to: Address, amount: bigint): Promise<Hash> {
  await requireTradingWallet();
  if (amount <= 0n) throw new Error('INVALID_AMOUNT');
  if (sym === 'ETH') return getWalletClient().sendTransaction({ to, value: amount } as never);
  return getWalletClient().writeContract({
    address: addrOf(sym), abi: erc20Abi as never, functionName: 'transfer', args: [to, amount],
  } as never);
}
export async function stakeOnchain(amount: bigint, tier: number): Promise<Hash> {
  const account = await requireTradingWallet();
  await ensureAllowance('SOUL', account, CONTRACTS.staking, amount);
  return write(CONTRACTS.staking, stakingAbi as never, 'stake', [amount, tier]);
}
export const unstakeOnchain = (id: number, acceptEarlyPenalty: boolean) =>
  write(CONTRACTS.staking, stakingAbi as never, 'unstake', [BigInt(id), acceptEarlyPenalty]);
export const claimStakingRewardsOnchain = (id: number) =>
  write(CONTRACTS.staking, stakingAbi as never, 'claimRewards', [BigInt(id)]);
export const claimStakingPointsOnchain = (id: number) =>
  write(CONTRACTS.staking, stakingAbi as never, 'claimStakingPoints', [BigInt(id)]);
export const checkInOnchain = () => write(CONTRACTS.checkin, checkinAbi as never, 'checkIn', []);
export const redeemCodeOnchain = (code: string) =>
  write(CONTRACTS.points, pointsAbi as never, 'redeemCode', [code.trim().toUpperCase()]);
export const submitSocialOnchain = (handle: string) =>
  write(CONTRACTS.points, pointsAbi as never, 'submitSocialClaim', [handle.trim()]);
export const submitDiscordOnchain = (discordId: string) =>
  write(CONTRACTS.points, pointsAbi as never, 'submitDiscordClaim', [discordId.trim()]);
export const createCodeOnchain = (code: string, points: number, maxRedemptions: number, expiryDays: number) =>
  write(CONTRACTS.points, pointsAbi as never, 'createCode', [
    keccak256(toBytes(code.trim().toUpperCase())), BigInt(points), BigInt(maxRedemptions),
    expiryDays > 0 ? BigInt(Math.floor(Date.now() / 1000) + expiryDays * 86400) : 0n,
  ]);
export const setFeeBpsOnchain = (bps: number) =>
  write(CONTRACTS.router, routerAbi as never, 'setFeeBps', [BigInt(bps)]);
export interface CreatedTokenRecord {
  creator: Address; token: Address; name: string; symbol: string;
  totalSupply: bigint; hash: Hash; blockNumber: bigint;
}
const TOKEN_CREATED_TOPIC = keccak256(toBytes('TokenCreated(address,address,string,string,uint256,string)'));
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
/** Creation history for one wallet, straight from TokenCreated events
 *  on the factory — survives device changes and logout. Newest first. */
export async function readCreatedTokens(user: Address | null): Promise<CreatedTokenRecord[]> {
  if (!user || CONTRACTS.tokenFactory === ZERO) return [];
  const logs = await logsChunked(CONTRACTS.tokenFactory, TOKEN_CREATED_TOPIC);
  const me = user.toLowerCase();
  return logs
    .filter((l) => `0x${(l.topics[1] ?? '').slice(-40)}`.toLowerCase() === me)
    .map(decodeCreatedToken)
    .filter((x): x is CreatedTokenRecord => x !== null && !!x.name)
    .reverse();
}
export async function createTokenOnchain(name: string, symbol: string, totalSupply: bigint, metadataURI: string): Promise<{ hash: Hash; created: CreatedTokenRecord }> {
  const fee = await readCreationFee().catch(() => 0n);
  const hash = await write(CONTRACTS.tokenFactory, tokenFactoryAbi as never, 'createToken', [name, symbol, totalSupply, metadataURI], fee);
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== 'success') throw new Error('TX_REVERTED');
  const log = receipt.logs.find((l) =>
    l.address.toLowerCase() === CONTRACTS.tokenFactory.toLowerCase()
    && (l.topics[0] ?? '').toLowerCase() === TOKEN_CREATED_TOPIC.toLowerCase());
  const created = log ? decodeCreatedToken(log) : null;
  if (!created) throw new Error('TOKEN_CREATED_NOT_FOUND');
  return { hash, created };
}
export async function createPresaleOnchain(args: unknown[], token: Address, escrow: bigint): Promise<Hash> {
  const account = await requireTradingWallet();
  const current = await read<bigint>(token, erc20Abi as never, 'allowance', [account, CONTRACTS.launchpad]);
  if (current < escrow) {
    const h = await write(token, erc20Abi as never, 'approve', [CONTRACTS.launchpad, escrow]);
    await publicClient.waitForTransactionReceipt({ hash: h });
  }
  return write(CONTRACTS.launchpad, launchpadAbi as never, 'createPresale', args);
}
export const contributeOnchain = (id: number, amountEth: bigint) =>
  write(CONTRACTS.launchpad, launchpadAbi as never, 'contribute', [BigInt(id)], amountEth);
export const claimPresaleOnchain = (id: number) =>
  write(CONTRACTS.launchpad, launchpadAbi as never, 'claim', [BigInt(id)]);
export const refundPresaleOnchain = (id: number) =>
  write(CONTRACTS.launchpad, launchpadAbi as never, 'refund', [BigInt(id)]);
export const finalizePresaleOnchain = (id: number) =>
  write(CONTRACTS.launchpad, launchpadAbi as never, 'finalize', [BigInt(id)]);
export const cancelPresaleOnchain = (id: number) =>
  write(CONTRACTS.launchpad, launchpadAbi as never, 'cancelPresale', [BigInt(id)]);

/* ---------------- Moderation + حساب الاحتجاز (Robinhood Chain-locked writes) ---------------- */
export type ModStatus = 0 | 1 | 2;
export interface ModRecord {
  address: string; status: ModStatus; warningCount: number;
  lastReason: string; updatedAt: number; actor: string; flagged: boolean;
}
export type EscrowStatus = 0 | 1 | 2 | 3 | 4;
export interface EscrowCase {
  id: number; user: string; reason: string; createdAt: number;
  points: number; soul: bigint; eth: bigint; status: EscrowStatus;
  appealDeadline: number; graceEndsAt: number;
  appealText?: string; evidenceURI?: string; contact?: string;
}
export async function readModRecord(user: Address): Promise<ModRecord | null> {
  if (CONTRACTS.moderation === ZERO) return null;
  const r = await read<readonly [number, bigint, string, bigint, Address]>(
    CONTRACTS.moderation, moderationAbi as never, 'getRecord', [user]);
  const status = (Number(r[0]) === 2 ? 2 : Number(r[0]) === 1 ? 1 : 0) as ModStatus;
  return {
    address: user, status, warningCount: Number(r[1]),
    lastReason: sanitizeText(r[2], 280), updatedAt: Number(r[3]) * 1000,
    actor: r[4], flagged: status !== 0,
  };
}
export const warnOnchain = (user: Address, reason: string) =>
  write(CONTRACTS.moderation, moderationAbi as never, 'warn', [user, reason]);
export const banOnchain = (user: Address, reason: string) =>
  write(CONTRACTS.moderation, moderationAbi as never, 'ban', [user, reason]);
export const unbanOnchain = (user: Address) =>
  write(CONTRACTS.moderation, moderationAbi as never, 'unban', [user]);
export const clearWarningsOnchain = (user: Address) =>
  write(CONTRACTS.moderation, moderationAbi as never, 'clearWarnings', [user]);
export const confiscatePointsOnchain = (user: Address, reason: string) =>
  write(CONTRACTS.points, pointsModerationAbi as never, 'confiscatePoints', [user, reason]);
export const confiscateStakingOnchain = (user: Address, reason: string) =>
  write(CONTRACTS.staking, stakingModerationAbi as never, 'confiscate', [user, reason]);
export const confiscatePresaleOnchain = (id: number, user: Address, reason: string) =>
  write(CONTRACTS.launchpad, launchpadModerationAbi as never, 'confiscatePresale', [BigInt(id), user, reason]);
export const readInvalidCodeAttempts = async (user: Address): Promise<number> => {
  if (CONTRACTS.points === ZERO) return 0;
  return Number(await read<bigint>(CONTRACTS.points, pointsModerationAbi as never,
    'invalidCodeAttempts', [user]).catch(() => 0n));
};
/** Redeem via tryRedeemCode: simulate for the boolean, then send the tx
 *  either way so invalid attempts are recorded on-chain (anti-abuse). */
export async function tryRedeemCodeOnchain(code: string): Promise<{ hash: Hash; ok: boolean }> {
  const account = await requireTradingWallet();
  let ok = false;
  try {
    const sim = await publicClient.simulateContract({
      address: CONTRACTS.points, abi: pointsModerationAbi, functionName: 'tryRedeemCode',
      args: [code], account,
    } as never);
    ok = !!(sim as { result?: boolean }).result;
  } catch { ok = false; }
  const hash = await write(CONTRACTS.points, pointsModerationAbi as never, 'tryRedeemCode', [code]);
  return { hash, ok };
}
type CaseTuple = readonly [Address, string, bigint, number, bigint, bigint, bigint, bigint, bigint, bigint];
const toCase = (id: number, r: CaseTuple): EscrowCase => ({
  id, user: r[0], reason: sanitizeText(r[1], 280), createdAt: Number(r[2]) * 1000,
  status: Math.min(4, Math.max(0, Number(r[3]))) as EscrowStatus,
  appealDeadline: Number(r[4]) * 1000, graceEndsAt: Number(r[5]) * 1000,
  points: Number(r[6]), soul: r[7], eth: r[8],
});
export async function readEscrowCase(id: number): Promise<EscrowCase | null> {
  if (CONTRACTS.escrow === ZERO) return null;
  return toCase(id, await read<CaseTuple>(CONTRACTS.escrow, escrowAbi as never, 'getCase', [BigInt(id)]));
}
export async function readEscrowCaseOf(user: Address): Promise<EscrowCase | null> {
  if (CONTRACTS.escrow === ZERO) return null;
  const r = await read<readonly [bigint, boolean]>(CONTRACTS.escrow, escrowAbi as never, 'caseOf', [user]).catch(() => null);
  if (!r || !r[1]) return null;
  return readEscrowCase(Number(r[0]));
}
export function submitAppealOnchain(caseId: number, explanation: string,
  evidenceURI: string, contact: string): Promise<Hash> {
  const text = sanitizeText(explanation, 2000);
  const uri = evidenceURI
    || `data:text/plain;base64,${btoa(unescape(encodeURIComponent(text.slice(0, 1500))))}`;
  const evidenceHash = keccak256(toBytes(`${text}\n${evidenceURI}\n${contact}`));
  return write(CONTRACTS.escrow, escrowAbi as never, 'submitAppeal',
    [BigInt(caseId), uri, evidenceHash, sanitizeText(contact, 120)]);
}
export const approveAppealOnchain = (caseId: number, unban: boolean) =>
  write(CONTRACTS.escrow, escrowAbi as never, 'approveAppeal', [BigInt(caseId), unban]);
export const rejectAppealOnchain = (caseId: number, reason: string) =>
  write(CONTRACTS.escrow, escrowAbi as never, 'rejectAppeal', [BigInt(caseId), sanitizeText(reason, 280)]);
export const releaseToProjectOnchain = (caseId: number) =>
  write(CONTRACTS.escrow, escrowAbi as never, 'releaseToProject', [BigInt(caseId)]);
/** Leaderboard from the Points contract itself: every holder returned by
 *  pointsHolders() with their current points() balance (so confiscations and
 *  restorations are reflected). The current user is always included, even
 *  with zero points, so their rank is known outside the displayed top 150. */
export async function readLeaderboard(currentAddress?: string | null): Promise<{ address: string; points: number }[]> {
  if (CONTRACTS.points === ZERO) return [];
  const holders = await read<readonly string[]>(CONTRACTS.points, pointsAbi as never, 'pointsHolders').catch(() => [] as readonly string[]);
  const addresses = [...new Set(holders.map((a) => a.toLowerCase()))];
  if (currentAddress && !addresses.includes(currentAddress.toLowerCase())) addresses.push(currentAddress.toLowerCase());
  const out: { address: string; points: number }[] = [];
  for (let i = 0; i < addresses.length; i += 100) {
    const batch = addresses.slice(i, i + 100);
    const balances = await Promise.all(batch.map((a) =>
      read<bigint>(CONTRACTS.points, pointsAbi as never, 'points', [a]).catch(() => 0n)));
    batch.forEach((address, j) => out.push({ address, points: Number(balances[j] ?? 0n) }));
  }
  return out.sort((a, b) => b.points - a.points || a.address.localeCompare(b.address));
}


/* ---------------- referrals (no new contract) ---------------- */
type RawLog = { topics: string[]; data: string; transactionHash: Hash; blockNumber: bigint };
async function logsChunked(address: Address, topic: string): Promise<RawLog[]> {
  const latest = await publicClient.getBlockNumber(); const out: RawLog[] = [];
  for (let start = DEPLOYMENT_BLOCK; start <= latest; start += 5000n) {
    const end = start + 4999n > latest ? latest : start + 4999n;
    const logs = await publicClient.getLogs({ address, fromBlock: start, toBlock: end, topics: [topic] } as never) as unknown as RawLog[];
    // viem getLogs has no `topics` param — it is silently ignored and
    // returns every log of the address. Filter topic0 ourselves so
    // Approval/other events are never decoded as the wanted event.
    out.push(...logs.filter((l) => (l.topics[0] ?? '').toLowerCase() === topic.toLowerCase()));
  }
  return out;
}
const word = (data: string, i: number): bigint => BigInt(`0x${data.slice(2 + i * 64, 2 + (i + 1) * 64) || '0'}`);
function decodeReason(data: string): string {
  try {
    const off = Number(word(data, 1)); const len = Number(BigInt(`0x${data.slice(2 + off * 2, 2 + off * 2 + 64) || '0'}`));
    const hex = data.slice(2 + off * 2 + 64, 2 + off * 2 + 64 + len * 2);
    return new TextDecoder().decode(Uint8Array.from(hex.match(/../g) ?? [], (h) => parseInt(h, 16)));
  } catch { return ''; }
}
export async function readReferrals(): Promise<ReferralRecord[]> {
  if (CONTRACTS.soul === ZERO) return [];
  const [transfers, awards] = await Promise.all([
    logsChunked(CONTRACTS.soul, keccak256(toBytes('Transfer(address,address,uint256)'))),
    CONTRACTS.points === ZERO ? Promise.resolve([] as RawLog[])
      : logsChunked(CONTRACTS.points, keccak256(toBytes('PointsAwarded(address,uint256,string)'))),
  ]);
  const awardMap = new Map<string, number>();
  for (const l of awards) {
    const reason = decodeReason(l.data);
    if (reason.startsWith('referral:'))
      awardMap.set(`0x${(l.topics[1] ?? '').slice(-40)}:${reason}`.toLowerCase(), Number(word(l.data, 0)));
  }
  const seen = new Set<string>(); const out: ReferralRecord[] = [];
  for (const l of transfers) {
    if (word(l.data, 0) !== 0n) continue;
    const invitee = `0x${(l.topics[1] ?? '').slice(-40)}`.toLowerCase();
    const referrer = `0x${(l.topics[2] ?? '').slice(-40)}`.toLowerCase();
    if (invitee.length !== 42 || referrer.length !== 42 || invitee === referrer || seen.has(invitee)) continue;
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
export async function readReferralRegistry(): Promise<string[]> {
  if (CONTRACTS.soul === ZERO || CONTRACTS.points === ZERO) return [];
  const transfers = await logsChunked(CONTRACTS.soul, keccak256(toBytes('Transfer(address,address,uint256)')));
  const sink = CONTRACTS.points.toLowerCase(); const out = new Set<string>();
  for (const l of transfers) {
    if (word(l.data, 0) !== 0n) continue;
    if (`0x${(l.topics[2] ?? '').slice(-40)}`.toLowerCase() === sink)
      out.add(`0x${(l.topics[1] ?? '').slice(-40)}`.toLowerCase());
  }
  return [...out];
}
/** Candidate platform addresses for numeric-UID resolution: every
 *  SOUL / fUSDT transfer participant + points holders. */
export async function readUidCandidates(): Promise<string[]> {
  const topic = keccak256(toBytes('Transfer(address,address,uint256)'));
  const tokens = [CONTRACTS.soul, CONTRACTS.fusdt].filter((a) => a !== ZERO);
  const out = new Set<string>();
  const batches = await Promise.all(tokens.map((a) =>
    logsChunked(a, topic).catch(() => [] as RawLog[])));
  for (const logs of batches) for (const l of logs) {
    for (const t of [l.topics[1], l.topics[2]]) {
      const a = `0x${(t ?? '').slice(-40)}`.toLowerCase();
      if (/^0x[0-9a-f]{40}$/.test(a) && a !== ZERO) out.add(a);
    }
  }
  if (CONTRACTS.points !== ZERO) {
    const holders = await read<readonly string[]>(CONTRACTS.points, pointsAbi as never, 'pointsHolders').catch(() => [] as readonly string[]);
    for (const a of holders) out.add(a.toLowerCase());
  }
  return [...out];
}
/** Resolve a small numeric UID (or legacy long UID) to its wallet. */
export async function resolveUidOnchain(uid: string): Promise<string | null> {
  const direct = addressFromUid(uid);
  if (direct) return direct;
  if (!isNumericUid(uid)) return null;
  return addressFromUid(uid, await readUidCandidates().catch(() => [] as string[]));
}
export const registerReferralCodeOnchain = (): Promise<Hash> =>
  write(CONTRACTS.soul, erc20Abi as never, 'transfer', [CONTRACTS.points, 0n]);
/** True once the wallet's UID resolves on-chain (it has platform
 *  activity or did the 0-SOUL activation transfer). The Activate
 *  UID button hides then — activation is once, forever. */
export async function isUidActivatedOnchain(address: string): Promise<boolean> {
  const candidates = await readUidCandidates().catch(() => [] as string[]);
  return candidates.includes(address.toLowerCase());
}
/** Resolve any referral code: legacy long / raw address offline, short
 *  LS-XXXXXX against registry senders + known referrers. */
export async function resolveReferrerCode(input: string): Promise<Address | null> {
  const direct = referrerFromCode(input);
  if (direct) return direct;
  const [registry, records] = await Promise.all([
    readReferralRegistry().catch(() => [] as string[]),
    readReferrals().catch(() => [] as ReferralRecord[]),
  ]);
  return resolveShortReferralCode(input, [...registry, ...records.map((r) => r.referrer)]);
}
export async function claimReferralOnchain(referrer: Address): Promise<Hash> {
  const account = await requireTradingWallet();
  if (referrer.toLowerCase() === account.toLowerCase()) throw new Error('REFERRAL_SELF');
  const existing = await readReferrals().catch(() => [] as ReferralRecord[]);
  if (existing.some((r) => r.invitee === account.toLowerCase())) throw new Error('REFERRAL_ALREADY');
  return write(CONTRACTS.soul, erc20Abi as never, 'transfer', [referrer, 0n]);
}
export const awardPointsOnchain = (user: Address, amount: number, reason = 'manual') =>
  write(CONTRACTS.points, pointsAbi as never, 'awardPoints', [user, BigInt(amount), reason]);
export async function approveReferralOnchain(rec: ReferralRecord, referrerPoints: number, inviteePoints: number): Promise<Hash> {
  let hash: Hash | null = null;
  if (rec.referrerPoints <= 0 && referrerPoints > 0)
    hash = await awardPointsOnchain(rec.referrer as Address, referrerPoints, referralReason(rec.invitee, 'referrer'));
  if (rec.inviteePoints <= 0 && inviteePoints > 0)
    hash = await awardPointsOnchain(rec.invitee as Address, inviteePoints, referralReason(rec.invitee, 'invitee'));
  if (!hash) throw new Error('REFERRAL_ALREADY');
  return hash;
}
