/** LuminaFutures on-chain wiring (Sepolia). Address comes from config
 *  (VITE_FUTURES_ADDRESS / EXPO_PUBLIC_FUTURES_ADDRESS) after the owner
 *  deploys via /deploy-futures/. Until then futuresDeployed=false and
 *  the UI keeps the labeled local simulation. */
export const futuresAbi = [
  { type:'function', name:'claimFaucet', stateMutability:'nonpayable', inputs:[], outputs:[] },
  { type:'function', name:'openPosition', stateMutability:'nonpayable',
    inputs:[{name:'marketId',type:'uint256'},{name:'isLong',type:'bool'},{name:'margin',type:'uint256'},{name:'leverage',type:'uint256'},{name:'stopLoss',type:'uint256'},{name:'takeProfit',type:'uint256'}],
    outputs:[{name:'id',type:'uint256'}] },
  { type:'function', name:'closePosition', stateMutability:'nonpayable', inputs:[{name:'id',type:'uint256'}], outputs:[] },
  { type:'function', name:'triggerClose', stateMutability:'nonpayable', inputs:[{name:'id',type:'uint256'}], outputs:[] },
  { type:'function', name:'liquidate', stateMutability:'nonpayable', inputs:[{name:'id',type:'uint256'}], outputs:[] },
  { type:'function', name:'withdraw', stateMutability:'nonpayable', inputs:[{name:'amount',type:'uint256'}], outputs:[] },
  { type:'function', name:'balance', stateMutability:'view', inputs:[{name:'user',type:'address'}], outputs:[{name:'',type:'uint256'}] },
  { type:'function', name:'lastFaucetAt', stateMutability:'view', inputs:[{name:'user',type:'address'}], outputs:[{name:'',type:'uint256'}] },
  { type:'function', name:'cumulativeVolume', stateMutability:'view', inputs:[{name:'user',type:'address'}], outputs:[{name:'',type:'uint256'}] },
  { type:'function', name:'volumePoints', stateMutability:'view', inputs:[{name:'user',type:'address'}], outputs:[{name:'',type:'uint256'}] },
  { type:'function', name:'vaultReserve', stateMutability:'view', inputs:[], outputs:[{name:'',type:'int256'}] },
  { type:'function', name:'marketCount', stateMutability:'view', inputs:[], outputs:[{name:'',type:'uint256'}] },
  { type:'function', name:'userPositionIds', stateMutability:'view', inputs:[{name:'user',type:'address'}], outputs:[{name:'',type:'uint256[]'}] },
] as const;
/** Market index in LuminaFutures constructor order. */
export const FUTURES_MARKET_ORDER = ['BTC','ETH','XAU','SOL','XRP','DOGE','ADA','LINK','AVAX','DOT','POL','LTC','BCH','NEAR','UNI','ATOM','XLM','FIL','ARB','OP'] as const;
export const marketIdOf = (symbol: string): number => FUTURES_MARKET_ORDER.indexOf(symbol as never);
export const usdt6 = (n: number): bigint => BigInt(Math.round(n * 1e6));
export const price8 = (n: number | null): bigint => n && n > 0 ? BigInt(Math.round(n * 1e8)) : 0n;
