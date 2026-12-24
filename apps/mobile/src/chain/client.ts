/** viem on-chain layer. Robinhood Chain Testnet trading only; mainnet client is read-only. */
import { createPublicClient, createWalletClient, http, type Address, type Hash, type LocalAccount } from 'viem';
import { robinhoodTestnet, mainnet } from 'viem/chains';
import { chainById, assertTradingChain, type ChainId } from '../config/chains';
import { ACTIVE_FAUCET, CONTRACTS, OWNER_ADDRESS, ZERO, faucetIsV2 } from '../config/contracts';
import { allTokens, tokenByAddress, tokenBySymbol, POOL_PAIRS, type TokenSymbol } from '../config/tokens';
import { erc20Abi, factoryAbi, pairAbi, routerAbi, faucetAbi, faucetV2Abi } from '../abi';
import { deadline } from '../utils/format';
import { sanitizeSymbol, sanitizeText } from '../utils/security';

const clients = new Map<ChainId, ReturnType<typeof createPublicClient>>();
// One cached client per chain, batched JSON-RPC + multicall + short cache:
// parallel reads collapse into a single request.
export const publicClient = (chainId: ChainId) => {
  let cl = clients.get(chainId);
  if (!cl) {
    cl = createPublicClient({
      chain: chainId === 1 ? mainnet : robinhoodTestnet,
      transport: http(chainById(chainId).rpcUrl, { batch: true }),
      batch: { multicall: true }, cacheTime: 4_000,
    });
    clients.set(chainId, cl);
  }
  return cl;
};

export async function fetchBalances(chainId: ChainId, address: Address): Promise<Record<string, bigint>> {
  const client = publicClient(chainId);
  // Per-token resilience: one failing ERC20 read must not wipe every
  // balance (incl. native ETH) back to the initial zeros — that
  // wrongly disabled the faucet for wallets that do hold ETH.
  const entries = await Promise.all(allTokens().map(async (t): Promise<[string, bigint]> => {
    try {
      if (t.native) return [t.symbol, await client.getBalance({ address })];
      if (t.address && t.address !== ZERO && chainId === 46630) {
        return [t.symbol, await client.readContract({ address: t.address, abi: erc20Abi, functionName: 'balanceOf', args: [address] })];
      }
    } catch { /* keep 0 for this token only; the rest still load */ }
    return [t.symbol, 0n];
  }));
  return Object.fromEntries(entries);
}
export interface OnChainPool { pair: Address; a: TokenSymbol; b: TokenSymbol; reserveA: bigint; reserveB: bigint; lpTotal: bigint; lpMine: bigint; aIsToken0: boolean; }
export async function fetchPools(address: Address | null): Promise<OnChainPool[]> {
  const client = publicClient(46630);
  // Parallel + per-pool resilience: previously one failing pair read threw
  // and refresh() discarded every pool, hiding real LP positions.
  // Configured pairs PLUS every pool actually created on the factory whose
  // tokens are known (e.g. a user-created SOUL/tDAI); otherwise the UI
  // treats an existing pool as new and add-liquidity reverts on ratio.
  const pairs: [TokenSymbol, TokenSymbol][] = [...POOL_PAIRS];
  try {
    const len = Number(await client.readContract({ address: CONTRACTS.factory, abi: factoryAbi, functionName: 'allPairsLength' }));
    const addrs = await Promise.all(Array.from({ length: Math.min(len, 64) }, (_, i) =>
      client.readContract({ address: CONTRACTS.factory, abi: factoryAbi, functionName: 'allPairs', args: [BigInt(i)] })));
    const discovered = await Promise.all(addrs.map(async (pair) => {
      try {
        const [t0, t1] = await Promise.all([
          client.readContract({ address: pair, abi: pairAbi, functionName: 'token0' }),
          client.readContract({ address: pair, abi: pairAbi, functionName: 'token1' }),
        ]);
        const s0 = tokenByAddress(t0)?.symbol, s1 = tokenByAddress(t1)?.symbol;
        return s0 && s1 ? [s0, s1] as [TokenSymbol, TokenSymbol] : null;
      } catch { return null; }
    }));
    for (const d of discovered) {
      if (d && !pairs.some(([x, y]) => (x === d[0] && y === d[1]) || (x === d[1] && y === d[0]))) pairs.push(d);
    }
  } catch { /* factory read failed: configured pairs still load */ }
  const rows = await Promise.all(pairs.map(async ([a, b]): Promise<OnChainPool | null> => {
    try {
      const ta = tokenBySymbol(a).address, tb = tokenBySymbol(b).address;
      if (!ta || !tb || ta === ZERO || tb === ZERO) return null;
      const pair = await client.readContract({ address: CONTRACTS.factory, abi: factoryAbi, functionName: 'getPair', args: [ta, tb] });
      if (pair === ZERO) return null;
      const [reserves, token0, lpTotal, lpMine] = await Promise.all([
        client.readContract({ address: pair, abi: pairAbi, functionName: 'getReserves' }),
        client.readContract({ address: pair, abi: pairAbi, functionName: 'token0' }),
        client.readContract({ address: pair, abi: pairAbi, functionName: 'totalSupply' }),
        address ? client.readContract({ address: pair, abi: pairAbi, functionName: 'balanceOf', args: [address] }) : Promise.resolve(0n),
      ]);
      const aIs0 = token0.toLowerCase() === ta.toLowerCase();
      return { pair, a, b, reserveA: aIs0 ? reserves[0] : reserves[1], reserveB: aIs0 ? reserves[1] : reserves[0], lpTotal, lpMine, aIsToken0: aIs0 };
    } catch { return null; }
  }));
  return rows.filter((x): x is OnChainPool => x !== null);
}
export interface ChainQuote {
  amountOut: bigint; route: TokenSymbol[]; feeSoul: bigint;
  reserveIn: bigint; priceImpactPct: number;
  recommendedMaxIn: bigint; hardMaxIn: bigint;
}
async function readReserveIn(from: TokenSymbol, to: TokenSymbol): Promise<bigint> {
  try {
    const c = publicClient(46630);
    const pair = await c.readContract({ address: CONTRACTS.factory, abi: factoryAbi, functionName: 'getPair',
      args: [pathAddr(from), pathAddr(to)] });
    if (!pair || pair === ZERO) return 0n;
    const [reserves, token0] = await Promise.all([
      c.readContract({ address: pair, abi: pairAbi, functionName: 'getReserves' }),
      c.readContract({ address: pair, abi: pairAbi, functionName: 'token0' }),
    ]);
    return token0.toLowerCase() === pathAddr(from).toLowerCase() ? reserves[0] : reserves[1];
  } catch { return 0n; }
}
/** Best of direct + hub routes (SOUL/tUSDC/WETH). Router getAmountsOut already
 * includes the 2.5% project fee, so quotes match execution. */
export async function onChainQuote(from: TokenSymbol, to: TokenSymbol, amountIn: bigint): Promise<ChainQuote> {
  const client = publicClient(46630);
  const norm = (x: TokenSymbol) => (x === 'ETH' ? 'WETH' : x);
  const f = norm(from), t = norm(to);
  if (f === t) return { amountOut: amountIn, route: [from, to], feeSoul: 0n, reserveIn: 0n, priceImpactPct: 0, recommendedMaxIn: 0n, hardMaxIn: 0n };
  const hubs: TokenSymbol[] = ['SOUL', 'tUSDC', 'WETH'];
  const routes: TokenSymbol[][] = [[f, t]];
  for (const h of hubs) if (h !== f && h !== t) routes.push([f, h, t]);
  for (const h1 of hubs) for (const h2 of hubs)
    if (h1 !== h2 && h1 !== f && h1 !== t && h2 !== f && h2 !== t) routes.push([f, h1, h2, t]);
  let best: ChainQuote | null = null;
  for (const route of routes) {
    try {
      const path = route.map(pathAddr);
      if (path.some((a) => !a || a === ZERO)) continue;
      const amounts = await client.readContract({ address: CONTRACTS.router, abi: routerAbi, functionName: 'getAmountsOut', args: [amountIn, path] });
      const out = amounts[amounts.length - 1] ?? 0n;
      if (out > 0n && (!best || out > best.amountOut)) {
        const feeSoul = await client.readContract({ address: CONTRACTS.router, abi: routerAbi, functionName: 'getSoulFeeExactIn', args: [amountIn, path] }).catch(() => 0n);
        const reserveIn = await readReserveIn(route[0]!, route[1]!);
        best = { amountOut: out, feeSoul,
          route: route.map((x, i) => (i === 0 ? from : i === route.length - 1 ? to : x)),
          reserveIn,
          priceImpactPct: reserveIn > 0n ? Number(amountIn * 10000n / (reserveIn + amountIn)) / 100 : 0,
          recommendedMaxIn: reserveIn / 20n, hardMaxIn: reserveIn / 10n };
      }
    } catch { /* route has no liquidity */ }
  }
  if (!best) throw new Error('NO_ROUTE');
  return best;
}
export async function fetchFeeBps(): Promise<number> {
  if (CONTRACTS.router === ZERO) return 250;
  const v = await publicClient(46630).readContract({ address: CONTRACTS.router, abi: routerAbi, functionName: 'feeBps' });
  return Number(v);
}
export async function readCustomToken(address: Address): Promise<{ symbol: string; name: string; decimals: number }> {
  const c = publicClient(46630);
  const [symbol, decimals] = await Promise.all([
    c.readContract({ address, abi: erc20Abi, functionName: 'symbol' }),
    c.readContract({ address, abi: erc20Abi, functionName: 'decimals' }),
  ]);
  let name = symbol;
  try {
    name = await c.readContract({ address, abi: [...erc20Abi, { type: 'function', name: 'name', stateMutability: 'view', inputs: [], outputs: [{ type: 'string' }] }] as const, functionName: 'name' });
  } catch { /* name optional */ }
  const dec = Number(decimals);
  if (!Number.isInteger(dec) || dec < 0 || dec > 36) throw new Error('TOKEN_DECIMALS');
  return { symbol: sanitizeSymbol(symbol), name: sanitizeText(name, 64), decimals: dec };
}
export interface FaucetTokenInfo { token: Address; amount: bigint; mintOnClaim: boolean; }
const activeFaucetAbi = () => (faucetIsV2 ? faucetV2Abi : faucetAbi);
export async function fetchFaucetTokens(): Promise<FaucetTokenInfo[] | null> {
  if (ACTIVE_FAUCET === ZERO) return null;
  try {
    if (faucetIsV2) {
      const [tokens, amounts, mintFlags] = await publicClient(46630).readContract({
        address: ACTIVE_FAUCET, abi: faucetV2Abi, functionName: 'getFaucetTokens' });
      return tokens.map((token, i) => ({ token, amount: amounts[i] ?? 0n, mintOnClaim: !!mintFlags[i] }));
    }
    const [tokens, amounts] = await publicClient(46630).readContract({
      address: ACTIVE_FAUCET, abi: faucetAbi, functionName: 'getFaucetTokens' });
    return tokens.map((token, i) => ({ token, amount: amounts[i] ?? 0n, mintOnClaim: false }));
  } catch { return null; }
}
export interface FaucetInventoryItem extends FaucetTokenInfo {
  symbol: string; faucetBalance: bigint; ownerBalance: bigint;
  claimsLeft: bigint | null; // null = mint-on-claim (unlimited)
}
export async function fetchFaucetInventory(): Promise<FaucetInventoryItem[]> {
  const infos = (await fetchFaucetTokens()) ?? [];
  const c = publicClient(46630);
  return Promise.all(infos.filter((x) => x.amount > 0n).map(async (info) => {
    const [faucetBalance, ownerBalance] = await Promise.all([
      // No catch: a failed read is "unknown", never a false "empty".
      c.readContract({ address: info.token, abi: erc20Abi, functionName: 'balanceOf', args: [ACTIVE_FAUCET] }),
      c.readContract({ address: info.token, abi: erc20Abi, functionName: 'balanceOf', args: [OWNER_ADDRESS] }).catch(() => 0n),
    ]);
    return { ...info, symbol: tokenByAddress(info.token)?.symbol ?? info.token.slice(0, 8),
      faucetBalance, ownerBalance,
      claimsLeft: info.mintOnClaim ? null : faucetBalance / info.amount };
  }));
}
const pathAddr = (s: TokenSymbol): Address => (s === 'ETH' ? CONTRACTS.weth : (tokenBySymbol(s).address as Address));
export const walletClient = (account: LocalAccount) =>
  createWalletClient({ account, chain: robinhoodTestnet, transport: http(chainById(46630).rpcUrl) });
export async function waitTx(hash: Hash): Promise<'success' | 'reverted'> {
  const receipt = await publicClient(46630).waitForTransactionReceipt({ hash, timeout: 120_000 });
  return receipt.status;
}
export async function ensureAllowance(account: LocalAccount, token: Address, spender: Address, amount: bigint): Promise<Hash | null> {
  assertTradingChain(46630);
  const c = publicClient(46630);
  const current = await c.readContract({ address: token, abi: erc20Abi, functionName: 'allowance', args: [account.address, spender] });
  if (current >= amount) return null;
  const hash = await walletClient(account).writeContract({ address: token, abi: erc20Abi, functionName: 'approve', args: [spender, amount] });
  if ((await waitTx(hash)) !== 'success') throw new Error('ALLOWANCE_FAILED');
  const after = await c.readContract({ address: token, abi: erc20Abi, functionName: 'allowance', args: [account.address, spender] });
  if (after < amount) throw new Error('ALLOWANCE_FAILED');
  return hash;
}
async function requireBalance(account: LocalAccount, sym: TokenSymbol, amount: bigint): Promise<void> {
  const c = publicClient(46630);
  const bal = sym === 'ETH'
    ? await c.getBalance({ address: account.address })
    : await c.readContract({ address: pathAddr(sym), abi: erc20Abi, functionName: 'balanceOf', args: [account.address] });
  if (bal < amount) throw new Error('TRANSFER_FROM_FAILED');
}
export async function swapOnChain(account: LocalAccount, from: TokenSymbol, to: TokenSymbol, amountIn: bigint, minOut: bigint, route?: TokenSymbol[], deadlineMin = 20): Promise<Hash> {
  assertTradingChain(46630);
  const w = walletClient(account);
  const dl = BigInt(Math.floor(Date.now() / 1000) + deadlineMin * 60);
  const path = (route && route.length >= 2 ? route : [from, to]).map(pathAddr);
  await requireBalance(account, from, amountIn);
  // Platform fee is collected in SOUL: when neither side is SOUL it is
  // charged on top from the SOUL balance, so approve SOUL to the router.
  if (from !== 'SOUL' && to !== 'SOUL') {
    const feeSoul = await publicClient(46630).readContract({ address: CONTRACTS.router, abi: routerAbi, functionName: 'getSoulFeeExactIn', args: [amountIn, path] });
    if (feeSoul > 0n) { await requireBalance(account, 'SOUL', feeSoul); await ensureAllowance(account, CONTRACTS.soul, CONTRACTS.router, feeSoul); }
  }
  if (from === 'ETH') return w.writeContract({ address: CONTRACTS.router, abi: routerAbi, functionName: 'swapExactETHForTokens', args: [minOut, path, account.address, dl], value: amountIn });
  await ensureAllowance(account, pathAddr(from), CONTRACTS.router, amountIn);
  if (to === 'ETH') return w.writeContract({ address: CONTRACTS.router, abi: routerAbi, functionName: 'swapExactTokensForETH', args: [amountIn, minOut, path, account.address, dl] });
  return w.writeContract({ address: CONTRACTS.router, abi: routerAbi, functionName: 'swapExactTokensForTokens', args: [amountIn, minOut, path, account.address, dl] });
}
/** Router-optimal deposit amounts for an existing pool (see web twin):
 *  mins off the desired amounts revert InsufficientAAmount/BAmount when
 *  the typed ratio differs from the pool ratio. New pool keeps desired. */
async function optimalAmounts(a: TokenSymbol, b: TokenSymbol, amtA: bigint, amtB: bigint): Promise<[bigint, bigint]> {
  try {
    const c = publicClient(46630);
    const pair = await c.readContract({ address: CONTRACTS.factory, abi: factoryAbi, functionName: 'getPair', args: [pathAddr(a), pathAddr(b)] });
    if (!pair || pair === ZERO) return [amtA, amtB];
    const [reserves, token0] = await Promise.all([
      c.readContract({ address: pair, abi: pairAbi, functionName: 'getReserves' }),
      c.readContract({ address: pair, abi: pairAbi, functionName: 'token0' }),
    ]);
    const aIs0 = token0.toLowerCase() === pathAddr(a).toLowerCase();
    const rA = aIs0 ? reserves[0] : reserves[1];
    const rB = aIs0 ? reserves[1] : reserves[0];
    if (rA === 0n || rB === 0n) return [amtA, amtB];
    const amtBOptimal = (amtA * rB) / rA;
    if (amtBOptimal <= amtB) return [amtA, amtBOptimal];
    return [(amtB * rA) / rB, amtB];
  } catch { return [amtA, amtB]; }
}
export async function addLiquidityOnChain(account: LocalAccount, a: TokenSymbol, b: TokenSymbol, amtA: bigint, amtB: bigint, slippagePct: number): Promise<Hash> {
  assertTradingChain(46630);
  const w = walletClient(account);
  const min = (v: bigint) => v * BigInt(Math.round((100 - slippagePct) * 100)) / 10000n;
  if (a === 'ETH' || b === 'ETH') {
    const token = a === 'ETH' ? b : a;
    const [amtToken, amtEth] = await optimalAmounts(token, 'WETH', a === 'ETH' ? amtB : amtA, a === 'ETH' ? amtA : amtB);
    if (amtToken <= 0n || amtEth <= 0n) throw new Error('INSUFFICIENT');
    await requireBalance(account, token, amtToken);
    await ensureAllowance(account, pathAddr(token), CONTRACTS.router, amtToken);
    return w.writeContract({ address: CONTRACTS.router, abi: routerAbi, functionName: 'addLiquidityETH', args: [pathAddr(token), amtToken, min(amtToken), min(amtEth), account.address, deadline()], value: amtEth });
  }
  const [optA, optB] = await optimalAmounts(a, b, amtA, amtB);
  if (optA <= 0n || optB <= 0n) throw new Error('INSUFFICIENT');
  await requireBalance(account, a, optA);
  await requireBalance(account, b, optB);
  await ensureAllowance(account, pathAddr(a), CONTRACTS.router, optA);
  await ensureAllowance(account, pathAddr(b), CONTRACTS.router, optB);
  return w.writeContract({ address: CONTRACTS.router, abi: routerAbi, functionName: 'addLiquidity', args: [pathAddr(a), pathAddr(b), optA, optB, min(optA), min(optB), account.address, deadline()] });
}
/** Admin liquidity top-up: same router path as addLiquidityOnChain
 *  (approve each token when needed, then addLiquidity / addLiquidityETH),
 *  but hard-gated to the owner wallet — no other wallet can sign it. */
export async function addAdminLiquidityOnChain(account: LocalAccount, a: TokenSymbol, b: TokenSymbol, amtA: bigint, amtB: bigint): Promise<Hash> {
  if (account.address.toLowerCase() !== OWNER_ADDRESS.toLowerCase()) throw new Error('OWNER_ONLY');
  return addLiquidityOnChain(account, a, b, amtA, amtB, 0.5);
}
/** Estimated network fee (wei) for approve(s) + addLiquidity at the
 *  current gas price; null when the gas price cannot be read. */
export async function estimateAddLiquidityFeeWei(
  account: Address, a: TokenSymbol, b: TokenSymbol, amtA: bigint, amtB: bigint,
): Promise<bigint | null> {
  try {
    const c = publicClient(46630);
    const gasPrice = await c.getGasPrice();
    let approvals = 0;
    for (const [sym, amt] of [[a, amtA], [b, amtB]] as const) {
      if (sym === 'ETH' || amt <= 0n) continue;
      const current = await c.readContract({ address: pathAddr(sym), abi: erc20Abi, functionName: 'allowance', args: [account, CONTRACTS.router] })
        .catch(() => 0n);
      if (current < amt) approvals += 1;
    }
    return gasPrice * BigInt(230000 + approvals * 55000);
  } catch { return null; }
}
export async function removeLiquidityOnChain(account: LocalAccount, pool: OnChainPool, pct: number): Promise<Hash> {
  assertTradingChain(46630);
  const liquidity = pool.lpMine * BigInt(Math.round(pct * 100)) / 10000n;
  await ensureAllowance(account, pool.pair, CONTRACTS.router, liquidity);
  const usesEth = pool.a === 'WETH' || pool.b === 'WETH';
  if (usesEth) {
    const token = pool.a === 'WETH' ? pool.b : pool.a;
    return walletClient(account).writeContract({ address: CONTRACTS.router, abi: routerAbi, functionName: 'removeLiquidityETH', args: [pathAddr(token), liquidity, 0n, 0n, account.address, deadline()] });
  }
  return walletClient(account).writeContract({ address: CONTRACTS.router, abi: routerAbi, functionName: 'removeLiquidity', args: [pathAddr(pool.a), pathAddr(pool.b), liquidity, 0n, 0n, account.address, deadline()] });
}
export async function createPairOnChain(account: LocalAccount, a: TokenSymbol, b: TokenSymbol): Promise<Hash> {
  assertTradingChain(46630);
  // Existing pair: createPair would revert PairExists — adding liquidity
  // to it is the correct flow, so report success without a transaction.
  const existing = await publicClient(46630).readContract({
    address: CONTRACTS.factory, abi: factoryAbi, functionName: 'getPair', args: [pathAddr(a), pathAddr(b)],
  }).catch(() => ZERO);
  if (existing && existing !== ZERO) return '0x0000000000000000000000000000000000000000000000000000000000000000' as Hash;
  return walletClient(account).writeContract({ address: CONTRACTS.factory, abi: factoryAbi, functionName: 'createPair', args: [pathAddr(a), pathAddr(b)] });
}
export async function faucetOnChain(account: LocalAccount): Promise<Hash> {
  assertTradingChain(46630);
  if (ACTIVE_FAUCET === ZERO) throw new Error('FAUCET_NOT_DEPLOYED');
  return walletClient(account).writeContract({ address: ACTIVE_FAUCET, abi: activeFaucetAbi(), functionName: 'claim' } as never);
}
/** Estimated network fee (wei) for a faucet claim tx on Robinhood Chain Testnet. */
/** Refill funded faucet tokens (SOUL) from the project wallet only. */
export async function refillFaucetOnChain(account: LocalAccount, items: { token: Address; amount: bigint }[]): Promise<Hash> {
  assertTradingChain(46630);
  if (account.address.toLowerCase() !== OWNER_ADDRESS.toLowerCase()) throw new Error('OWNER_ONLY');
  let last: Hash | null = null;
  for (const item of items) {
    if (item.amount <= 0n) continue;
    last = await walletClient(account).writeContract({
      address: item.token, abi: erc20Abi, functionName: 'transfer', args: [ACTIVE_FAUCET, item.amount] });
    if ((await waitTx(last)) !== 'success') throw new Error('TX_REVERTED');
  }
  if (!last) throw new Error('INVALID_AMOUNT');
  return last;
}
export async function estimateFaucetFeeWei(account: Address): Promise<bigint | null> {
  if (ACTIVE_FAUCET === ZERO) return null;
  try {
    const c = publicClient(46630);
    const [gas, gasPrice] = await Promise.all([
      c.estimateContractGas({ address: ACTIVE_FAUCET, abi: activeFaucetAbi(), functionName: 'claim', account } as never),
      c.getGasPrice(),
    ]);
    return gas * gasPrice;
  } catch { return null; }
}
export async function faucetStatus(address: Address): Promise<{ cooldownSec: bigint; lastClaimSec: bigint } | null> {
  if (ACTIVE_FAUCET === ZERO) return null;
  const c = publicClient(46630);
  const [cooldownSec, lastClaimSec] = await Promise.all([
    c.readContract({ address: ACTIVE_FAUCET, abi: activeFaucetAbi(), functionName: 'cooldown' } as never),
    c.readContract({ address: ACTIVE_FAUCET, abi: activeFaucetAbi(), functionName: 'lastClaimAt', args: [address] } as never),
  ]) as [bigint, bigint];
  return { cooldownSec, lastClaimSec };
}
export async function sendOnChain(account: LocalAccount, sym: TokenSymbol, to: Address, amount: bigint): Promise<Hash> {
  assertTradingChain(46630);
  if (!/^0x[0-9a-fA-F]{40}$/.test(to) || amount <= 0n) throw new Error('INVALID_RECIPIENT_OR_AMOUNT');
  if (sym === 'ETH') return walletClient(account).sendTransaction({ to, value: amount });
  return walletClient(account).writeContract({ address: pathAddr(sym), abi: erc20Abi, functionName: 'transfer', args: [to, amount] });
}

/** Recent Swap events across known pairs (on-chain recent-trades feed). */
export async function fetchRecentTrades(): Promise<{ pair: string; hash: string; blockNumber: bigint }[]> {
  const { getLogsChunked, topicOf } = await import('./rewards');
  const pools = await fetchPools(null).catch(() => []);
  if (!pools.length) return [];
  const logs = await getLogsChunked(pools.map((p) => p.pair), [topicOf('Swap(address,uint256,uint256,uint256,uint256,address)')]).catch(() => []);
  const label = new Map(pools.map((p) => [p.pair.toLowerCase(), `${p.a}/${p.b}`]));
  return logs.slice(-20).reverse().map((l) => ({
    pair: label.get(l.address.toLowerCase()) ?? 'pair', hash: l.transactionHash, blockNumber: l.blockNumber,
  }));
}
/** Price series from pair Sync(uint112,uint112) reserve snapshots. */
export async function fetchSyncPrices(pair: Address, aIsToken0: boolean, decA: number, decB: number): Promise<number[]> {
  const { getLogsChunked, topicOf } = await import('./rewards');
  const logs = await getLogsChunked([pair], [topicOf('Sync(uint112,uint112)')]).catch(() => []);
  return logs.slice(-60).map((l) => {
    const r0 = BigInt(`0x${l.data.slice(2, 66)}`), r1 = BigInt(`0x${l.data.slice(66, 130)}`);
    const rA = aIsToken0 ? r0 : r1, rB = aIsToken0 ? r1 : r0;
    return rA > 0n ? (Number(rB) / 10 ** decB) / (Number(rA) / 10 ** decA) : 0;
  }).filter((v) => v > 0);
}
