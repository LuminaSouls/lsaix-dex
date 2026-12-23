export type ChainId = 11155111 | 1;
export interface ChainInfo { id: ChainId; nameAr: string; nameEn: string; rpcUrl: string; explorer: string; testnet: boolean; tradingEnabled: boolean; }
// RPC must be https: a plaintext http endpoint would let a network attacker
// feed fake balances/quotes and observe every request. Invalid values fall
// back to the public default rather than being used as-is.
const rpcFromEnv = process.env.EXPO_PUBLIC_SEPOLIA_RPC_URL;
const sepoliaRpc = rpcFromEnv && /^https:\/\/[^\s]+$/.test(rpcFromEnv.trim())
  ? rpcFromEnv.trim()
  : 'https://ethereum-sepolia-rpc.publicnode.com';
export const CHAINS: ChainInfo[] = [
  { id: 11155111, nameAr: 'Ethereum Sepolia (اختبار)', nameEn: 'Ethereum Sepolia (testnet)', rpcUrl: sepoliaRpc, explorer: 'https://sepolia.etherscan.io', testnet: true, tradingEnabled: true },
  // Mainnet is READ-ONLY in this app by design. Never enable value transfer here.
  { id: 1, nameAr: 'إيثيريوم الرئيسية (قراءة فقط)', nameEn: 'Ethereum Mainnet (read-only)', rpcUrl: 'https://ethereum-rpc.publicnode.com', explorer: 'https://etherscan.io', testnet: false, tradingEnabled: false },
];
export const chainById = (id: ChainId): ChainInfo => CHAINS.find((c) => c.id === id) ?? CHAINS[0]!;
export const assertTradingChain = (id: ChainId) => {
  if (id !== 11155111) throw new Error('MAINNET_LOCKED: value transfer is disabled on mainnet in this testnet app.');
};
