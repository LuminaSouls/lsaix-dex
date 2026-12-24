/** Local wallet signing (Robinhood Chain Testnet only).
 *  There is NO Connect Wallet, no account sign-in and no injected/
 *  external wallet: the in-app local wallet (see localWallet.ts),
 *  created/recovered with a recovery phrase and encrypted on this
 *  device, signs every transaction after the in-app confirmation
 *  sheet. Every client is pinned to Robinhood Chain Testnet (46630);
 *  value transfer on any other network is hard-locked. */
import { createPublicClient, createWalletClient, http, type Address, type PublicClient, type WalletClient } from 'viem';
import type { PrivateKeyAccount } from 'viem/accounts';
import { ROBINHOOD_RPC, TRADING_CHAIN, TRADING_CHAIN_ID, assertTradingChain } from '../config';

let autoAccount: PrivateKeyAccount | null = null;
export function setAutoAccount(account: PrivateKeyAccount | null): void { autoAccount = account; }
export function getAutoAccount(): PrivateKeyAccount | null { return autoAccount; }

// Batched JSON-RPC + multicall + short cache: parallel reads collapse
// into one request instead of a round-trip each.
export const publicClient: PublicClient = createPublicClient({
  chain: TRADING_CHAIN, transport: http(ROBINHOOD_RPC, { batch: true }),
  batch: { multicall: true }, cacheTime: 4_000,
});
export const getWalletClient = (): WalletClient => {
  if (!autoAccount) throw new Error('NO_WALLET');
  return createWalletClient({ account: autoAccount, chain: TRADING_CHAIN, transport: http(ROBINHOOD_RPC) });
};
/** Guard for every on-chain write: local wallet open + trading chain pinned. */
export async function requireTradingWallet(expected?: Address | null): Promise<Address> {
  if (!autoAccount) throw new Error('NO_WALLET');
  assertTradingChain(TRADING_CHAIN_ID);
  if (expected && autoAccount.address.toLowerCase() !== expected.toLowerCase())
    throw new Error('ACCOUNT_MISMATCH');
  return autoAccount.address;
}
export async function personalSignAuto(message: string): Promise<string> {
  if (!autoAccount) throw new Error('NO_WALLET');
  return autoAccount.signMessage({ message });
}
