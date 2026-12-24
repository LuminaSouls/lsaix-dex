/** LuminaFutures on-chain wiring (Robinhood Chain Testnet).
 *  Not deployed there yet: addresses come only from EXPO_PUBLIC_FUTURES_ADDRESS
 *  / EXPO_PUBLIC_FUSDT_ADDRESS (empty by default), so futuresDeployed=false
 *  and the Futures screen stays on the labeled local simulation until the
 *  Robinhood deployment addresses are configured.
 *  ABI mirrors contracts/contracts/LuminaFutures.sol. Money is fUSDT with
 *  6 decimals, prices carry 8 decimals. Writes follow the same pattern as
 *  the other mobile screens: walletClient(account).writeContract(...) and
 *  the returned hash goes through the TxConfirm sheet (waitTx + refresh). */
import type { Address, Hash, LocalAccount } from 'viem';
import { assertTradingChain } from '../config/chains';
import { CONTRACTS, ZERO } from '../config/contracts';
import { erc20Abi } from '../abi';
import { ensureAllowance, publicClient, walletClient } from '../chain/client';

export const futuresAbi = [
  { type: 'function', name: 'claimFaucet', stateMutability: 'nonpayable', inputs: [], outputs: [] },
  { type: 'function', name: 'openPosition', stateMutability: 'nonpayable',
    inputs: [{ name: 'marketId', type: 'uint256' }, { name: 'isLong', type: 'bool' }, { name: 'margin', type: 'uint256' }, { name: 'leverage', type: 'uint256' }, { name: 'stopLoss', type: 'uint256' }, { name: 'takeProfit', type: 'uint256' }],
    outputs: [{ name: 'id', type: 'uint256' }] },
  { type: 'function', name: 'closePosition', stateMutability: 'nonpayable', inputs: [{ name: 'id', type: 'uint256' }], outputs: [] },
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
export const FUTURES_MARKET_ORDER = ['BTC', 'ETH', 'XAU', 'SOL', 'XRP', 'DOGE', 'ADA', 'LINK', 'AVAX', 'DOT', 'POL', 'LTC', 'BCH', 'NEAR', 'UNI', 'ATOM', 'XLM', 'FIL', 'ARB', 'OP'] as const;
export const marketIdOf = (symbol: string): number => FUTURES_MARKET_ORDER.indexOf(symbol as never);
export const usdt6 = (n: number): bigint => BigInt(Math.round(n * 1e6));
export const price8 = (n: number | null): bigint => (n && n > 0 ? BigInt(Math.round(n * 1e8)) : 0n);
export const fromUsdt6 = (v: bigint): number => Number(v) / 1e6;
export const fromPrice8 = (v: bigint): number => Number(v) / 1e8;

/** Contract constants (LuminaFutures.sol). */
export const FUTURES_FAUCET_USDT = 1000;
export const FUTURES_FAUCET_COOLDOWN_MS = 24 * 3600_000;
export const FUTURES_MAX_LEVERAGE = 150;
export const FUTURES_FEE_RATE = 0.0005; // 0.05% of notional, open + close
export const FUTURES_VOLUME_PER_POINTS = 50_000;
export const FUTURES_POINTS_PER_THRESHOLD = 10;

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
}
/** All 20 market prices straight from the contract (markets(i)). */
export async function fetchFuturesMarkets(): Promise<OnchainMarket[]> {
  const count = Number(await read<bigint>('marketCount'));
  const rows = await Promise.all(Array.from({ length: count }, (_, i) =>
    read<readonly [string, bigint, boolean]>('markets', [BigInt(i)])));
  return rows.map(([symbol, price, active], id) => ({
    id, symbol: symbol || FUTURES_MARKET_ORDER[id] || `#${id}`,
    price: fromPrice8(price), priceRaw: price, active,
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
/** ms until the next faucet claim is allowed (0 = claimable now). */
export const futuresFaucetWaitMs = (lastFaucetAtMs: number, now: number = Date.now()): number =>
  lastFaucetAtMs > 0 ? Math.max(0, lastFaucetAtMs + FUTURES_FAUCET_COOLDOWN_MS - now) : 0;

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
