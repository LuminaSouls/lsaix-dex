/** External-wallet integration (EIP-1193 injected provider: MetaMask / OKX).
 *  Web NEVER handles seeds/private keys — built-in wallet is mobile-only.
 *  WalletConnect is intentionally not bundled (documented stub in Settings):
 *  adding it needs a project id + heavy deps; injected wallets cover desktop
 *  and in-wallet mobile browsers. */
import { createPublicClient, createWalletClient, custom, http, type Address, type PublicClient, type WalletClient } from 'viem';
import { sepolia, mainnet } from 'viem/chains';
import { SEPOLIA_RPC, TRADING_CHAIN_ID, assertTradingChain } from '../config';

export interface Eip1193Provider {
  request: (args: { method: string; params?: unknown }) => Promise<unknown>;
  on?: (event: string, handler: (...args: never[]) => void) => void;
  removeListener?: (event: string, handler: (...args: never[]) => void) => void;
  isMetaMask?: boolean; isOkxWallet?: boolean; isOKExWallet?: boolean;
}
export const getInjected = (): Eip1193Provider | null => {
  const w = window as unknown as { ethereum?: Eip1193Provider; okxwallet?: Eip1193Provider };
  return w.ethereum ?? w.okxwallet ?? null;
};
export const walletName = (): string => {
  const p = getInjected();
  if (!p) return '';
  if (p.isOkxWallet || p.isOKExWallet) return 'OKX Wallet';
  if (p.isMetaMask) return 'MetaMask';
  return 'Browser wallet';
};
export const publicClient: PublicClient = createPublicClient({
  chain: sepolia, transport: http(SEPOLIA_RPC),
});
export const mainnetClient: PublicClient = createPublicClient({
  chain: mainnet, transport: http('https://ethereum-rpc.publicnode.com'),
});
export const getWalletClient = (): WalletClient => {
  const p = getInjected();
  if (!p) throw new Error('NO_WALLET');
  return createWalletClient({ chain: sepolia, transport: custom(p as never) });
};
export async function connectInjected(): Promise<{ address: Address; chainId: number }> {
  const p = getInjected();
  if (!p) throw new Error('NO_WALLET');
  const accounts = (await p.request({ method: 'eth_requestAccounts' })) as string[];
  const chainHex = (await p.request({ method: 'eth_chainId' })) as string;
  if (!accounts[0] || !/^0x[0-9a-fA-F]{40}$/.test(accounts[0])) throw new Error('NO_ACCOUNT');
  const chainId = parseInt(chainHex, 16);
  if (!Number.isInteger(chainId) || chainId <= 0) throw new Error('BAD_CHAIN');
  return { address: accounts[0] as Address, chainId };
}
/** Switch to Sepolia, adding the chain first if the wallet doesn't know it. */
export async function switchToSepolia(): Promise<void> {
  const p = getInjected();
  if (!p) throw new Error('NO_WALLET');
  try {
    await p.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: '0xaa36a7' }] });
  } catch (e) {
    const code = (e as { code?: number }).code;
    if (code === 4902) {
      await p.request({
        method: 'wallet_addEthereumChain',
        params: [{
          chainId: '0xaa36a7', chainName: 'Ethereum Sepolia (testnet)',
          nativeCurrency: { name: 'Sepolia Ether', symbol: 'ETH', decimals: 18 },
          rpcUrls: [SEPOLIA_RPC], blockExplorerUrls: ['https://sepolia.etherscan.io'],
        }],
      });
    } else throw e;
  }
}
export async function currentChainId(): Promise<number | null> {
  const p = getInjected();
  if (!p) return null;
  try {
    const id = parseInt((await p.request({ method: 'eth_chainId' })) as string, 16);
    return Number.isInteger(id) && id > 0 ? id : null;
  } catch { return null; }
}
/** Guard for every on-chain write: connected + on Sepolia, else throw.
 *  Mainnet (or any other chain) is hard-locked for value transfer. */
export async function requireTradingWallet(expected?: Address | null): Promise<Address> {
  const p = getInjected();
  if (!p) throw new Error('NO_WALLET');
  const chainId = await currentChainId();
  assertTradingChain(chainId ?? -1);
  const accounts = (await p.request({ method: 'eth_accounts' })) as string[];
  if (!accounts[0] || !/^0x[0-9a-fA-F]{40}$/.test(accounts[0])) throw new Error('NO_ACCOUNT');
  if (expected && accounts[0].toLowerCase() !== expected.toLowerCase()) throw new Error('ACCOUNT_MISMATCH');
  void TRADING_CHAIN_ID;
  return accounts[0] as Address;
}
