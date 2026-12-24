/** LuminaFutures on-chain wiring (Robinhood Chain Testnet, deployed;
 *  addresses baked in src/config/contracts.ts, overridable via
 *  EXPO_PUBLIC_FUTURES_ADDRESS / EXPO_PUBLIC_FUSDT_ADDRESS).
 *  ABI mirrors contracts/contracts/LuminaFutures.sol. Money is fUSDT with
 *  6 decimals, prices carry 8 decimals. Writes follow the same pattern as
 *  the other mobile screens: walletClient(account).writeContract(...) and
 *  the returned hash goes through the TxConfirm sheet (waitTx + refresh). */
import type { Address, Hash, LocalAccount } from 'viem';
import { assertTradingChain } from '../config/chains';
import { CONTRACTS, ZERO } from '../config/contracts';
import { erc20Abi } from '../abi';
import { ensureAllowance, publicClient, walletClient } from '../chain/client';
import {
  FUTURES_MARKET_ORDER, FUTURES_MAX_LEVERAGE,
} from './math';
export * from './math';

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
  { type: 'function', name: 'deposit', stateMutability: 'nonpayable', inputs: [{ name: 'amount', type: 'uint256' }], outputs: [] },
  { type: 'function', name: 'withdraw', stateMutability: 'nonpayable', inputs: [{ name: 'amount', type: 'uint256' }], outputs: [] },
  { type: 'function', name: 'transferBalance', stateMutability: 'nonpayable', inputs: [{ name: 'to', type: 'address' }, { name: 'amount', type: 'uint256' }], outputs: [] },
  { type: 'function', name: 'balance', stateMutability: 'view', inputs: [{ name: 'user', type: 'address' }], outputs: [{ name: '', type: 'uint256' }] },
  { type: 'function', name: 'lastFaucetAt', stateMutability: 'view', inputs: [{ name: 'user', type: 'address' }], outputs: [{ name: '', type: 'uint256' }] },
  { type: 'function', name: 'cumulativeVolume', stateMutability: 'view', inputs: [{ name: 'user', type: 'address' }], outputs: [{ name: '', type: 'uint256' }] },
  { type: 'function', name: 'volumePoints', stateMutability: 'view', inputs: [{ name: 'user', type: 'address' }], outputs: [{ name: '', type: 'uint256' }] },
  { type: 'function', name: 'vaultReserve', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'int256' }] },
  { type: 'function', name: 'MAX_LEVERAGE', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'uint256' }] },
  { type: 'function', name: 'marketCount', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'uint256' }] },
  { type: 'function', name: 'positionCount', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'uint256' }] },
  { type: 'function', name: 'userPositionIds', stateMutability: 'view', inputs: [{ name: 'user', type: 'address' }], outputs: [{ name: '', type: 'uint256[]' }] },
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
] as const;

/** Market index in LuminaFutures constructor order (fallback labels; the
 *  live symbol is read from markets(i) itself). */
export const marketIdOf = (symbol: string): number => FUTURES_MARKET_ORDER.indexOf(symbol as never);
export const usdt6 = (n: number): bigint => BigInt(Math.round(n * 1e6));
export const price8 = (n: number | null): bigint => (n && n > 0 ? BigInt(Math.round(n * 1e8)) : 0n);
export const fromUsdt6 = (v: bigint): number => Number(v) / 1e6;
export const fromPrice8 = (v: bigint): number => Number(v) / 1e8;

const pc = () => publicClient(46630);
const needDeployed = () => {
  if (CONTRACTS.futures === ZERO) throw new Error('FUTURES_NOT_DEPLOYED');
};
const read = <T>(functionName: string, args: unknown[] = []): Promise<T> => {
  needDeployed();
  return pc().readContract({
    address: CONTRACTS.futures, abi: futuresAbi, functionName, args,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any) as Promise<T>;
};
const write = (account: LocalAccount, functionName: string, args: unknown[] = []): Promise<Hash> => {
  assertTradingChain(46630);
  needDeployed();
  return walletClient(account).writeContract({
    address: CONTRACTS.futures, abi: futuresAbi, functionName, args,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any);
};

/* ------------------------------- reads ------------------------------- */
export interface OnchainMarket {
  id: number; symbol: string; price: number; priceRaw: bigint; active: boolean;
  /** Last oracle sync (ms); null on v1 (no priceUpdatedAt). */
  priceUpdatedAtMs: number | null;
}
/** All 20 market prices straight from the contract (markets(i)). */
export async function fetchFuturesMarkets(): Promise<OnchainMarket[]> {
  const count = Number(await read<bigint>('marketCount'));
  const rows = await Promise.all(Array.from({ length: count }, async (_, i) => {
    const [row, updatedAt] = await Promise.all([
      read<readonly [string, bigint, boolean]>('markets', [BigInt(i)]),
      read<bigint>('priceUpdatedAt', [BigInt(i)]).catch(() => null),
    ]);
    return { row, updatedAt };
  }));
  return rows.map(({ row: [symbol, price, active], updatedAt }, id) => ({
    id, symbol: symbol || FUTURES_MARKET_ORDER[id] || `#${id}`,
    price: fromPrice8(price), priceRaw: price, active,
    priceUpdatedAtMs: updatedAt === null ? null : Number(updatedAt) * 1000,
  }));
}

export interface OnchainFuturesAccount {
  /** Available USDT inside the futures contract (human units + raw). */
  balance: number; balanceRaw: bigint;
  /** USDT already withdrawn to the wallet itself. */
  walletFusdt: number;
  lastFaucetAtMs: number; // 0 = never claimed
  cumulativeVolume: number; // USDT notional, open + close
  volumePoints: number;
}
export async function fetchFuturesAccount(address: Address): Promise<OnchainFuturesAccount> {
  const [balanceRaw, lastFaucetAt, cumulativeVolume, volumePoints, walletRaw] = await Promise.all([
    read<bigint>('balance', [address]),
    read<bigint>('lastFaucetAt', [address]),
    read<bigint>('cumulativeVolume', [address]),
    read<bigint>('volumePoints', [address]),
    CONTRACTS.fusdt !== ZERO
      ? pc().readContract({ address: CONTRACTS.fusdt, abi: erc20Abi, functionName: 'balanceOf', args: [address] }).catch(() => 0n)
      : Promise.resolve(0n),
  ]);
  return {
    balance: fromUsdt6(balanceRaw), balanceRaw,
    walletFusdt: fromUsdt6(walletRaw),
    lastFaucetAtMs: Number(lastFaucetAt) * 1000,
    cumulativeVolume: fromUsdt6(cumulativeVolume),
    volumePoints: Number(volumePoints),
  };
}

export interface OnchainPosition {
  id: bigint; owner: Address; marketId: number; symbol: string;
  isLong: boolean; margin: number; marginRaw: bigint; leverage: number;
  entryPrice: number; qtyRaw: bigint;
  stopLoss: number | null; takeProfit: number | null;
  openedAtMs: number; open: boolean;
  pnl: number; pnlRaw: bigint; liquidationPrice: number;
}
/** The wallet's OPEN positions with live PnL + liquidation price. */
export async function fetchFuturesPositions(
  address: Address, markets?: OnchainMarket[],
): Promise<OnchainPosition[]> {
  const ids = await read<readonly bigint[]>('userPositionIds', [address]);
  const rows = await Promise.all(ids.map(async (id): Promise<OnchainPosition | null> => {
    const p = await read<readonly [Address, bigint, boolean, bigint, bigint, bigint, bigint, bigint, bigint, bigint, boolean]>('positions', [id]);
    if (!p[10]) return null;
    const [pnlRaw, liqRaw] = await Promise.all([
      read<bigint>('pnlOf', [id]),
      read<bigint>('liquidationPrice', [id]),
    ]);
    const marketId = Number(p[1]);
    return {
      id, owner: p[0], marketId,
      symbol: markets?.[marketId]?.symbol ?? FUTURES_MARKET_ORDER[marketId] ?? `#${marketId}`,
      isLong: p[2], margin: fromUsdt6(p[3]), marginRaw: p[3],
      leverage: Number(p[4]), entryPrice: fromPrice8(p[5]), qtyRaw: p[6],
      stopLoss: p[7] > 0n ? fromPrice8(p[7]) : null,
      takeProfit: p[8] > 0n ? fromPrice8(p[8]) : null,
      openedAtMs: Number(p[9]) * 1000, open: p[10],
      pnl: fromUsdt6(pnlRaw), pnlRaw, liquidationPrice: fromPrice8(liqRaw),
    };
  }));
  return rows.filter((x): x is OnchainPosition => x !== null).reverse();
}

/** Whether triggerClose / liquidate would succeed at the current mark.
 *  Mirrors LuminaFutures.triggerClose + _isLiquidatable exactly. */
export function futuresTriggerState(
  p: Pick<OnchainPosition, 'isLong' | 'stopLoss' | 'takeProfit' | 'liquidationPrice'>,
  mark: number,
): { slTpCrossed: boolean; liquidatable: boolean } {
  const sl = p.stopLoss !== null && (p.isLong ? mark <= p.stopLoss : mark >= p.stopLoss);
  const tp = p.takeProfit !== null && (p.isLong ? mark >= p.takeProfit : mark <= p.takeProfit);
  return {
    slTpCrossed: sl || tp,
    liquidatable: p.isLong ? mark <= p.liquidationPrice : mark >= p.liquidationPrice,
  };
}

/* ------------------------------- writes ------------------------------ */
/** Every write returns the tx hash for the TxConfirm sheet (waitTx). */
export const claimFuturesFaucetOnChain = (account: LocalAccount): Promise<Hash> =>
  write(account, 'claimFaucet');

export interface OpenFuturesParams {
  marketId: number; isLong: boolean; marginUsdt: number; leverage: number;
  stopLoss: number | null; takeProfit: number | null;
}
export const openFuturesPositionOnChain = (
  account: LocalAccount, p: OpenFuturesParams,
): Promise<Hash> => write(account, 'openPosition', [
  BigInt(p.marketId), p.isLong, usdt6(p.marginUsdt), BigInt(p.leverage),
  price8(p.stopLoss), price8(p.takeProfit),
]);

export const closeFuturesPositionOnChain = (account: LocalAccount, id: bigint): Promise<Hash> =>
  write(account, 'closePosition', [id]);
/** Partial close (v2 contract): fractionBps settles, rest stays open. */
export const closeFuturesPositionPartialOnChain = (
  account: LocalAccount, id: bigint, fractionBps: number,
): Promise<Hash> => write(account, 'closePositionPartial', [id, BigInt(fractionBps)]);
/** Edit/clear SL/TP after opening (v2 contract; 0 clears a leg). */
export const setFuturesStopLossTakeProfitOnChain = (
  account: LocalAccount, id: bigint,
  stopLoss: number | null, takeProfit: number | null,
): Promise<Hash> => write(account, 'setStopLossTakeProfit', [
  id, price8(stopLoss), price8(takeProfit),
]);
/** Deployed contract version: 2 = partial close + SL/TP edit.
 *  The v1 deployment has no VERSION(), so the probe reverts -> 1. */
export async function fetchFuturesVersion(): Promise<number> {
  try {
    const v = Number(await read<bigint>('VERSION'));
    return Number.isFinite(v) && v >= 1 ? v : 1;
  } catch { return 1; }
}
export const triggerCloseFuturesOnChain = (account: LocalAccount, id: bigint): Promise<Hash> =>
  write(account, 'triggerClose', [id]);
export const liquidateFuturesOnChain = (account: LocalAccount, id: bigint): Promise<Hash> =>
  write(account, 'liquidate', [id]);
/** Deposit USDT from the wallet into the futures contract balance:
 *  approve on the USDT (fUSDT) token for the futures contract first
 *  (ensureAllowance waits for it), then deposit(amount) on-chain. */
export async function depositFuturesOnChain(
  account: LocalAccount, amountUsdt: number,
): Promise<Hash> {
  needDeployed();
  if (CONTRACTS.fusdt === ZERO) throw new Error('FUTURES_NOT_DEPLOYED');
  await ensureAllowance(account, CONTRACTS.fusdt, CONTRACTS.futures, usdt6(amountUsdt));
  return write(account, 'deposit', [usdt6(amountUsdt)]);
}
/** Withdraw available USDT from the contract balance to the wallet. */
export const withdrawFuturesOnChain = (account: LocalAccount, amountUsdt: number): Promise<Hash> =>
  write(account, 'withdraw', [usdt6(amountUsdt)]);
/** Free internal transfer to another account (withdraw by UID). */
export const transferFuturesBalanceOnChain = (
  account: LocalAccount, to: string, amountUsdt: number,
): Promise<Hash> => write(account, 'transferBalance', [to as Address, usdt6(amountUsdt)]);

/** Leverage cap of the DEPLOYED contract (50 first deployment, 150
 *  after the owner redeploys). UI caps at this to avoid reverts. */
export async function fetchFuturesMaxLeverage(): Promise<number> {
  const v = Number(await read<bigint>('MAX_LEVERAGE'));
  return Number.isFinite(v) && v >= 1 ? Math.min(v, FUTURES_MAX_LEVERAGE) : 50;
}
