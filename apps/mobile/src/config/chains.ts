export type ChainId = 46630 | 1;
export interface ChainInfo { id: ChainId; nameAr: string; nameEn: string; rpcUrl: string; explorer: string; testnet: boolean; tradingEnabled: boolean; }
/** The one trading chain: Robinhood Chain Testnet (gas currency: ETH). */
export const TRADING_CHAIN_ID = 46630 as const;
export const ROBINHOOD_EXPLORER_URL = 'https://explorer.testnet.chain.robinhood.com';
/** Official Robinhood Chain Testnet gas faucet. */
export const ROBINHOOD_FAUCET_URL = 'https://faucet.testnet.chain.robinhood.com';
// RPC must be https: a plaintext http endpoint would let a network attacker
// feed fake balances/quotes and observe every request. Invalid values fall
// back to the official default rather than being used as-is.
const rpcFromEnv = process.env.EXPO_PUBLIC_ROBINHOOD_RPC_URL;
const robinhoodRpc = rpcFromEnv && /^https:\/\/[^\s]+$/.test(rpcFromEnv.trim())
  ? rpcFromEnv.trim()
  : 'https://rpc.testnet.chain.robinhood.com';
export const CHAINS: ChainInfo[] = [
  { id: 46630, nameAr: 'شبكة اختبار Robinhood Chain', nameEn: 'Robinhood Chain Testnet', rpcUrl: robinhoodRpc, explorer: ROBINHOOD_EXPLORER_URL, testnet: true, tradingEnabled: true },
  // Mainnet is READ-ONLY in this app by design. Never enable value transfer here.
  { id: 1, nameAr: 'إيثيريوم الرئيسية (قراءة فقط)', nameEn: 'Ethereum Mainnet (read-only)', rpcUrl: 'https://ethereum-rpc.publicnode.com', explorer: 'https://etherscan.io', testnet: false, tradingEnabled: false },
];
export const chainById = (id: ChainId): ChainInfo => CHAINS.find((c) => c.id === id) ?? CHAINS[0]!;
export const assertTradingChain = (id: ChainId) => {
  if (id !== TRADING_CHAIN_ID) throw new Error('MAINNET_LOCKED: value transfer is disabled on mainnet in this testnet app.');
};
