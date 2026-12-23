/** Local wallet signing (Sepolia testnet only).
 *  There is NO Connect Wallet, no account sign-in and no injected/
 *  external wallet: the in-app local wallet (see localWallet.ts),
 *  created/recovered with a recovery phrase and encrypted on this
 *  device, signs every transaction after the in-app confirmation
 *  sheet. Mainnet is hard-locked: the client is pinned to Sepolia. */
import { createPublicClient, createWalletClient, http, type Address, type PublicClient, type WalletClient } from 'viem';
import { sepolia, mainnet } from 'viem/chains';
import type { PrivateKeyAccount } from 'viem/accounts';
import { SEPOLIA_RPC, TRADING_CHAIN_ID, assertTradingChain } from '../config';

let autoAccount: PrivateKeyAccount | null = null;
export function setAutoAccount(account: PrivateKeyAccount | null): void { autoAccount = account; }
export function getAutoAccount(): PrivateKeyAccount | null { return autoAccount; }

// Batched JSON-RPC + multicall + short cache: parallel reads collapse
// into one request instead of a round-trip each.
export const publicClient: PublicClient = createPublicClient({
  chain: sepolia, transport: http(SEPOLIA_RPC, { batch: true }),
  batch: { multicall: true }, cacheTime: 4_000,
});
export const mainnetClient: PublicClient = createPublicClient({
  chain: mainnet, transport: http('https://ethereum-rpc.publicnode.com'),
});
export const getWalletClient = (): WalletClient => {
  if (!autoAccount) throw new Error('NO_WALLET');
  return createWalletClient({ account: autoAccount, chain: sepolia, transport: http(SEPOLIA_RPC) });
};
/** Guard for every on-chain write: local wallet open + Sepolia pinned. */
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
