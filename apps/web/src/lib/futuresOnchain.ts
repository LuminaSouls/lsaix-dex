/** LuminaFutures on-chain wiring (Robinhood Chain testnet).
 *  The contract is deployed (address baked into config, env can
 *  override), so the Futures page reads prices / balances / positions
 *  from the contract and sends real transactions. Reads go through
 *  the batched public client; writes go through the local wallet
 *  after requireTradingWallet() asserts Robinhood Chain (mainnet hard-locked),
 *  same pattern as lib/badges.ts. Amounts: USDT margin/balance/volume
 *  are 6-decimal, prices are 8-decimal, qty is 18-decimal. */
import type { Address, Hash } from 'viem';
import { CONTRACTS, ZERO } from '../config';
import { publicClient, getWalletClient, requireTradingWallet } from './wallet';

export const futuresAbi = [
  // Contract errors: without these viem cannot decode the revert and
  // the UI can only show a generic "حدث خطأ" (e.g. StalePrice when the
  // keeper price sync lags — the exact open/close failure of 2026-12-24).
  { type: 'error', name: 'StalePrice', inputs: [{ name: 'marketId', type: 'uint256' }, { name: 'updatedAt', type: 'uint256' }] },
  { type: 'error', name: 'InsufficientBalance', inputs: [] },
  { type: 'error', name: 'BadSlTp', inputs: [] },
  { type: 'error', name: 'BadLeverage', inputs: [] },
  { type: 'error', name: 'BadMarket', inputs: [] },
  { type: 'error', name: 'FaucetCooldown', inputs: [{ name: 'readyAt', type: 'uint256' }] },
  { type: 'error', name: 'PositionNotOpen', inputs: [] },
  { type: 'error', name: 'NotPositionOwner', inputs: [] },
  { type: 'error', name: 'TriggerNotCrossed', inputs: [] },
  { type: 'error', name: 'NotLiquidatable', inputs: [] },
  { type: 'error', name: 'BadFraction', inputs: [] },
  { type: 'error', name: 'ZeroAmount', inputs: [] },
  { type: 'function', name: 'claimFaucet', stateMutability: 'nonpayable', inputs: [], outputs: [] },
  { type: 'function', name: 'deposit', stateMutability: 'nonpayable', inputs: [{ name: 'amount', type: 'uint256' }], outputs: [] },
  { type: 'function', name: 'withdraw', stateMutability: 'nonpayable', inputs: [{ name: 'amount', type: 'uint256' }], outputs: [] },
  { type: 'function', name: 'transferBalance', stateMutability: 'nonpayable', inputs: [{ name: 'to', type: 'address' }, { name: 'amount', type: 'uint256' }], outputs: [] },
  { type: 'function', name: 'openPosition', stateMutability: 'nonpayable',
    inputs: [{ name: 'marketId', type: 'uint256' }, { name: 'isLong', type: 'bool' }, { name: 'margin', type: 'uint256' }, { name: 'leverage', type: 'uint256' }, { name: 'stopLoss', type: 'uint256' }, { name: 'takeProfit', type: 'uint256' }],
    outputs: [{ name: 'id', type: 'uint256' }] },
  { type: 'function', name: 'closePosition', stateMutability: 'nonpayable', inputs: [{ name: 'id', type: 'uint256' }], outputs: [] },
  { type: 'function', name: 'closePositionPartial', stateMutability: 'nonpayable', inputs: [{ name: 'id', type: 'uint256' }, { name: 'fractionBps', type: 'uint256' }], outputs: [] },
  { type: 'function', name: 'setStopLossTakeProfit', stateMutability: 'nonpayable', inputs: [{ name: 'id', type: 'uint256' }, { name: 'stopLoss', type: 'uint256' }, { name: 'takeProfit', type: 'uint256' }], outputs: [] },
  { type: 'function', name: 'VERSION', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'uint256' }] },
  { type: 'function', name: 'priceUpdatedAt', stateMutability: 'view', inputs: [{ name: '', type: 'uint256' }], outputs: [{ name: '', type: 'uint256' }] },
  { type: 'function', name: 'maxPriceAge', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'uint256' }] },
  { type: 'function', name: 'triggerClose', stateMutability: 'nonpayable', inputs: [{ name: 'id', type: 'uint256' }], outputs: [] },
  { type: 'function', name: 'liquidate', stateMutability: 'nonpayable', inputs: [{ name: 'id', type: 'uint256' }], outputs: [] },
  { type: 'function', name: 'markets', stateMutability: 'view', inputs: [{ name: '', type: 'uint256' }],
    outputs: [{ name: 'symbol', type: 'string' }, { name: 'price', type: 'uint256' }, { name: 'active', type: 'bool' }] },
  { type: 'function', name: 'positions', stateMutability: 'view', inputs: [{ name: '', type: 'uint256' }],
    outputs: [
      { name: 'owner', type: 'address' }, { name: 'marketId', type: 'uint256' },
      { name: 'isLong', type: 'bool' }, { name: 'margin', type: 'uint256' },
      { name: 'leverage', type: 'uint256' }, { name: 'entryPrice', type: 'uint256' },
      { name: 'qty', type: 'uint256' }, { name: 'stopLoss', type: 'uint256' },
      { name: 'takeProfit', type: 'uint256' }, { name: 'openedAt', type: 'uint256' },
      { name: 'open', type: 'bool' },
    ] },
  { type: 'function', name: 'pnlOf', stateMutability: 'view', inputs: [{ name: 'id', type: 'uint256' }], outputs: [{ name: '', type: 'int256' }] },
  { type: 'function', name: 'liquidationPrice', stateMutability: 'view', inputs: [{ name: 'id', type: 'uint256' }], outputs: [{ name: '', type: 'uint256' }] },
  { type: 'function', name: 'balance', stateMutability: 'view', inputs: [{ name: 'user', type: 'address' }], outputs: [{ name: '', type: 'uint256' }] },
  { type: 'function', name: 'lastFaucetAt', stateMutability: 'view', inputs: [{ name: 'user', type: 'address' }], outputs: [{ name: '', type: 'uint256' }] },
  { type: 'function', name: 'cumulativeVolume', stateMutability: 'view', inputs: [{ name: 'user', type: 'address' }], outputs: [{ name: '', type: 'uint256' }] },
  { type: 'function', name: 'volumePoints', stateMutability: 'view', inputs: [{ name: 'user', type: 'address' }], outputs: [{ name: '', type: 'uint256' }] },
  { type: 'function', name: 'vaultReserve', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'int256' }] },
  { type: 'function', name: 'MAX_LEVERAGE', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'uint256' }] },
  { type: 'function', name: 'marketCount', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'uint256' }] },
  { type: 'function', name: 'positionCount', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'uint256' }] },
  { type: 'function', name: 'userPositionIds', stateMutability: 'view', inputs: [{ name: 'user', type: 'address' }], outputs: [{ name: '', type: 'uint256[]' }] },
] as const;

/** Market index in LuminaFutures constructor order. */
export const FUTURES_MARKET_ORDER = ['BTC', 'ETH', 'XAU', 'SOL', 'XRP', 'DOGE', 'ADA', 'LINK', 'AVAX', 'DOT', 'POL', 'LTC', 'BCH', 'NEAR', 'UNI', 'ATOM', 'XLM', 'FIL', 'ARB', 'OP'] as const;
export const marketIdOf = (symbol: string): number => FUTURES_MARKET_ORDER.indexOf(symbol as never);
export const usdt6 = (n: number): bigint => BigInt(Math.round(n * 1e6));
export const price8 = (n: number | null): bigint => n && n > 0 ? BigInt(Math.round(n * 1e8)) : 0n;
/** Raw 6-decimal USDT -> number (display / local math only). */
export const fromUsdt6 = (v: bigint): number => Number(v) / 1e6;
/** Raw 8-decimal price -> number. */
export const fromPrice8 = (v: bigint): number => Number(v) / 1e8;

export interface FuturesMarket {
  id: number; symbol: string; price: number; active: boolean;
  /** Last oracle sync (ms); null on the v1 deployment, which has no
   *  priceUpdatedAt — the UI then guards on live-vs-contract
   *  divergence instead of price age. */
  priceUpdatedAtMs: number | null;
}
export interface OnchainPosition {
  id: bigint;
  owner: Address;
  marketId: number;
  symbol: string;
  isLong: boolean;
  /** USDT numbers decoded from the raw on-chain values. */
  margin: number;
  leverage: number;
  entryPrice: number;
  qty: number;
  stopLoss: number | null;
  takeProfit: number | null;
  openedAt: number; // ms
  open: boolean;
  /** Unrealized PnL (USDT) and liquidation price from the contract. */
  pnl: number;
  liquidationPrice: number;
}
export interface FuturesAccount {
  balance: number;
  lastFaucetAt: number; // ms, 0 = never claimed
  cumulativeVolume: number;
  volumePoints: number;
  vaultReserve: number;
  positions: OnchainPosition[]; // open only, newest first
}

const read = <T>(functionName: string, args: unknown[] = []): Promise<T> =>
  publicClient.readContract({
    address: CONTRACTS.futures, abi: futuresAbi as never, functionName, args,
  } as never) as Promise<T>;

async function write(functionName: string, args: unknown[]): Promise<Hash> {
  if (CONTRACTS.futures === ZERO) throw new Error('FUTURES_UNAVAILABLE');
  await requireTradingWallet();
  // Omit `account`: the wallet client already carries the local
  // account, so viem signs locally (see lib/badges.ts).
  return getWalletClient().writeContract({
    address: CONTRACTS.futures, abi: futuresAbi as never, functionName, args,
  } as never);
}

/** All market reference prices from the contract (markets(i)). */
export async function fetchFuturesMarkets(): Promise<FuturesMarket[]> {
  if (CONTRACTS.futures === ZERO) throw new Error('FUTURES_UNAVAILABLE');
  const count = Number(await read<bigint>('marketCount'));
  const n = Math.min(Number.isFinite(count) ? count : 0, 64);
  const rows = await Promise.all(Array.from({ length: n }, async (_, i) => {
    const [r, updatedAt] = await Promise.all([
      read<readonly [string, bigint, boolean]>('markets', [BigInt(i)]),
      read<bigint>('priceUpdatedAt', [BigInt(i)]).catch(() => null),
    ]);
    return {
      id: i, symbol: r[0], price: fromPrice8(r[1]), active: r[2] === true,
      priceUpdatedAtMs: updatedAt === null ? null : Number(updatedAt) * 1000,
    };
  }));
  return rows.filter((m) => m.symbol && m.price > 0);
}

/** One open position decoded from positions(id) + pnlOf +
 *  liquidationPrice. Returns null for closed / unreadable ids. */
async function fetchPosition(id: bigint): Promise<OnchainPosition | null> {
  try {
    const p = await read<readonly [Address, bigint, boolean, bigint, bigint, bigint, bigint, bigint, bigint, bigint, boolean]>(
      'positions', [id]);
    if (p[10] !== true) return null;
    const [pnl, liq] = await Promise.all([
      read<bigint>('pnlOf', [id]).catch(() => 0n),
      read<bigint>('liquidationPrice', [id]).catch(() => 0n),
    ]);
    const marketId = Number(p[1]);
    return {
      id, owner: p[0], marketId,
      symbol: FUTURES_MARKET_ORDER[marketId] ?? `#${marketId}`,
      isLong: p[2] === true,
      margin: fromUsdt6(p[3]),
      leverage: Number(p[4]),
      entryPrice: fromPrice8(p[5]),
      qty: Number(p[6]) / 1e18,
      stopLoss: p[7] > 0n ? fromPrice8(p[7]) : null,
      takeProfit: p[8] > 0n ? fromPrice8(p[8]) : null,
      openedAt: Number(p[9]) * 1000,
      open: true,
      pnl: fromUsdt6(pnl),
      liquidationPrice: fromPrice8(liq),
    };
  } catch { return null; }
}

/** Balance, faucet clock, volume points, vault reserve and the
 *  user's open positions — all from the contract. */
export async function fetchFuturesAccount(user: Address): Promise<FuturesAccount> {
  if (CONTRACTS.futures === ZERO) throw new Error('FUTURES_UNAVAILABLE');
  const [balance, lastFaucetAt, cumulativeVolume, volumePoints, vaultReserve, ids] =
    await Promise.all([
      read<bigint>('balance', [user]),
      read<bigint>('lastFaucetAt', [user]),
      read<bigint>('cumulativeVolume', [user]),
      read<bigint>('volumePoints', [user]),
      read<bigint>('vaultReserve').catch(() => 0n),
      read<readonly bigint[]>('userPositionIds', [user]).catch(() => [] as const),
    ]);
  const positions = (await Promise.all([...ids].map(fetchPosition)))
    .filter((p): p is OnchainPosition => p !== null)
    .sort((a, b) => (a.id < b.id ? 1 : -1));
  return {
    balance: fromUsdt6(balance),
    lastFaucetAt: Number(lastFaucetAt) * 1000,
    cumulativeVolume: fromUsdt6(cumulativeVolume),
    volumePoints: Number(volumePoints),
    vaultReserve: fromUsdt6(vaultReserve),
    positions,
  };
}

/* ---- Writes (each returns the transaction hash) ---- */
/** Futures faucet terms (mirror LuminaFutures FAUCET_AMOUNT /
 *  FAUCET_COOLDOWN): 1,000 USDT credited to the INTERNAL futures
 *  balance every 24h; withdraw() then moves it to the wallet as
 *  fUSDT (the wallet's USDT row). */
export const FUTURES_FAUCET_AMOUNT_USDT = 1000;
export const FUTURES_FAUCET_COOLDOWN_MS = 24 * 3600 * 1000;
/** Faucet clock + internal balance only (no positions), for the
 *  combined wallet faucet flow outside the Futures page. */
export async function fetchFuturesFaucetStatus(user: Address): Promise<{
  lastFaucetAtMs: number; readyAtMs: number; balanceUsdt: number;
}> {
  if (CONTRACTS.futures === ZERO) throw new Error('FUTURES_UNAVAILABLE');
  const [lastFaucetAt, balance] = await Promise.all([
    read<bigint>('lastFaucetAt', [user]),
    read<bigint>('balance', [user]),
  ]);
  const lastFaucetAtMs = Number(lastFaucetAt) * 1000;
  return {
    lastFaucetAtMs,
    readyAtMs: lastFaucetAtMs > 0 ? lastFaucetAtMs + FUTURES_FAUCET_COOLDOWN_MS : 0,
    balanceUsdt: fromUsdt6(balance),
  };
}
export const claimFuturesFaucetOnchain = (): Promise<Hash> => write('claimFaucet', []);
export const openFuturesPositionOnchain = (a: {
  symbol: string; isLong: boolean; margin: number; leverage: number;
  stopLoss: number | null; takeProfit: number | null;
}): Promise<Hash> => {
  const marketId = marketIdOf(a.symbol);
  if (marketId < 0) throw new Error('BAD_MARKET');
  return write('openPosition', [
    BigInt(marketId), a.isLong, usdt6(a.margin), BigInt(a.leverage),
    price8(a.stopLoss), price8(a.takeProfit),
  ]);
};
export const closeFuturesPositionOnchain = (id: bigint): Promise<Hash> =>
  write('closePosition', [id]);
/** Partial close (v2 contract): fractionBps of the position settles,
 *  the rest stays open. 2500 = quarter, 5000 = half. */
export const closeFuturesPositionPartialOnchain = (
  id: bigint, fractionBps: number,
): Promise<Hash> => write('closePositionPartial', [id, BigInt(fractionBps)]);
/** Edit/clear SL/TP after opening (v2 contract; 0 clears a leg). */
export const setFuturesStopLossTakeProfitOnchain = (
  id: bigint, stopLoss: number | null, takeProfit: number | null,
): Promise<Hash> => write('setStopLossTakeProfit', [
  id, price8(stopLoss), price8(takeProfit),
]);
/** Deployed contract version: 2 = partial close + SL/TP edit.
 *  The v1 deployment has no VERSION(), so the probe reverts -> 1. */
export async function fetchFuturesVersion(): Promise<number> {
  if (CONTRACTS.futures === ZERO) return 1;
  try {
    const v = Number(await read<bigint>('VERSION'));
    return Number.isFinite(v) && v >= 1 ? v : 1;
  } catch { return 1; }
}
/** Execute a crossed stop-loss / take-profit (anyone may call). */
export const triggerCloseOnchain = (id: bigint): Promise<Hash> =>
  write('triggerClose', [id]);
/** Liquidate a position whose losses reached maintenance margin. */
export const liquidateOnchain = (id: bigint): Promise<Hash> =>
  write('liquidate', [id]);
/** Withdraw available balance to the wallet as fUSDT. */
export const withdrawFuturesOnchain = (amount: number): Promise<Hash> =>
  write('withdraw', [usdt6(amount)]);
/** Free internal transfer to another account (withdraw by UID):
 *  no platform fee, instant, balance stays inside the platform. */
export const transferFuturesBalanceOnchain = (to: string, amount: number): Promise<Hash> =>
  write('transferBalance', [to as Address, usdt6(amount)]);
/** Deposit fUSDT from the wallet into the futures balance
 *  (needs an ERC20 allowance to the futures contract first). */
export const depositFuturesOnchain = (amount: number): Promise<Hash> =>
  write('deposit', [usdt6(amount)]);

/** Leverage cap of the DEPLOYED contract (50 on the first deployment,
 *  150 after the owner redeploys the updated contract). The UI caps
 *  its slider at this so it never sends a transaction that reverts. */
export async function fetchFuturesMaxLeverage(): Promise<number> {
  if (CONTRACTS.futures === ZERO) return 150;
  const v = Number(await read<bigint>('MAX_LEVERAGE'));
  return Number.isFinite(v) && v >= 1 ? Math.min(v, 150) : 50;
}
