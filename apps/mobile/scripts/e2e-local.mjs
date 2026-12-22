/**
 * Real-transaction E2E against a local Hardhat node, using viem exactly as
 * the app does (approve -> swapExactTokensForTokens -> stake -> claim ->
 * unstake), with successful receipts asserted at every step.
 *
 * Usage:
 *   (cd ../../contracts && npx hardhat node)   # terminal 1
 *   node scripts/e2e-local.mjs                # terminal 2
 * Uses Hardhat's well-known local test accounts only. Never mainnet/Sepolia.
 */
import { readFileSync } from 'node:fs';
import { createPublicClient, createWalletClient, http, parseEther, parseUnits } from 'viem';
import { hardhat } from 'viem/chains';
import { privateKeyToAccount } from 'viem/accounts';

const RPC = process.env.E2E_RPC || 'http://127.0.0.1:8545';
// Hardhat default accounts #0 (owner) and #1 (user) — public test keys.
const owner = privateKeyToAccount('0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80');
const user = privateKeyToAccount('0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d');
const pub = createPublicClient({ chain: hardhat, transport: http(RPC) });
const wallet = (account) => createWalletClient({ account, chain: hardhat, transport: http(RPC) });
const artifact = (path) => JSON.parse(readFileSync(new URL(`../../../contracts/artifacts/${path}`, import.meta.url), 'utf8'));

async function deploy(account, path, args = []) {
  const a = artifact(path);
  const hash = await wallet(account).deployContract({ abi: a.abi, bytecode: a.bytecode, args });
  const receipt = await pub.waitForTransactionReceipt({ hash });
  if (receipt.status !== 'success') throw new Error(`deploy ${path} reverted`);
  return { address: receipt.contractAddress, abi: a.abi };
}
async function send(account, address, abi, functionName, args = [], value) {
  const hash = await wallet(account).writeContract({ address, abi, functionName, args, value });
  const receipt = await pub.waitForTransactionReceipt({ hash });
  console.log(`  tx ${functionName} ${hash} status=${receipt.status} gas=${receipt.gasUsed}`);
  if (receipt.status !== 'success') throw new Error(`${functionName} reverted`);
  return receipt;
}
const read = (address, abi, functionName, args = []) =>
  pub.readContract({ address, abi, functionName, args });
const assert = (c, m) => { if (!c) throw new Error(`ASSERT: ${m}`); };

const E = (n) => parseEther(String(n));
const deadline = BigInt(Math.floor(Date.now() / 1000) + 3600);

console.log('Deploying contracts to local Hardhat…');
const weth = await deploy(owner, 'contracts/tokens/WETH.sol/WETH.json');
const soul = await deploy(owner, 'contracts/tokens/SoulToken.sol/SoulToken.json', [owner.address]);
const usdc = await deploy(owner, 'contracts/tokens/TestUSDC.sol/TestUSDC.json', [owner.address]);
const factory = await deploy(owner, 'contracts/LuminaFactory.sol/LuminaFactory.json', [owner.address]);
const router = await deploy(owner, 'contracts/LuminaRouter.sol/LuminaRouter.json', [factory.address, weth.address]);
const points = await deploy(owner, 'contracts/LuminaPoints.sol/LuminaPoints.json', [owner.address]);
const staking = await deploy(owner, 'contracts/LuminaStaking.sol/LuminaStaking.json',
  [soul.address, points.address, owner.address]);
console.log({ soul: soul.address, usdc: usdc.address, router: router.address, staking: staking.address });

await send(owner, factory.address, factory.abi, 'setFeeTo', [owner.address]);
await send(owner, points.address, points.abi, 'setReporter', [router.address, true]);
await send(owner, points.address, points.abi, 'setMinter', [staking.address, true]);
await send(owner, router.address, router.abi, 'setPointsConfig', [points.address, usdc.address]);

console.log('Seeding SOUL/tUSDC pool + funding staking + user balances…');
await send(owner, soul.address, soul.abi, 'approve', [router.address, 2n ** 255n]);
await send(owner, usdc.address, usdc.abi, 'approve', [router.address, 2n ** 255n]);
await send(owner, router.address, router.abi, 'addLiquidity',
  [soul.address, usdc.address, E(100000), parseUnits('50000', 6), 0n, 0n, owner.address, deadline]);
await send(owner, soul.address, soul.abi, 'approve', [staking.address, E(100000)]);
await send(owner, staking.address, staking.abi, 'fundRewards', [E(100000)]);
await send(owner, soul.address, soul.abi, 'transfer', [user.address, E(5000)]);
await send(owner, usdc.address, usdc.abi, 'transfer', [user.address, parseUnits('50000', 6)]);

console.log('SWAP: user buys SOUL with 1,500 tUSDC (app call: approve + swapExactTokensForTokens)');
const soulBefore = await read(soul.address, soul.abi, 'balanceOf', [user.address]);
const amounts = await read(router.address, router.abi, 'getAmountsOut',
  [parseUnits('1500', 6), [usdc.address, soul.address]]);
console.log(`  quote out=${amounts[1]} wei SOUL (fee bps=${await read(router.address, router.abi, 'feeBps')})`);
await send(user, usdc.address, usdc.abi, 'approve', [router.address, parseUnits('1500', 6)]);
await send(user, router.address, router.abi, 'swapExactTokensForTokens',
  [parseUnits('1500', 6), (amounts[1] * 99n) / 100n, [usdc.address, soul.address], user.address, deadline]);
const soulAfterBuy = await read(soul.address, soul.abi, 'balanceOf', [user.address]);
assert(soulAfterBuy > soulBefore, 'SOUL balance increased after buy');
console.log(`  SOUL ${soulBefore} -> ${soulAfterBuy}`);

console.log('SWAP: user sells 100 SOUL back to tUSDC');
const usdcBefore = await read(usdc.address, usdc.abi, 'balanceOf', [user.address]);
await send(user, soul.address, soul.abi, 'approve', [router.address, E(100)]);
await send(user, router.address, router.abi, 'swapExactTokensForTokens',
  [E(100), 0n, [soul.address, usdc.address], user.address, deadline]);
assert((await read(usdc.address, usdc.abi, 'balanceOf', [user.address])) > usdcBefore, 'tUSDC increased after sell');

console.log('STAKE: user stakes 1,000 SOUL flexible (tier 0), time-travel 30d, claim, unstake');
await send(user, soul.address, soul.abi, 'approve', [staking.address, E(1000)]);
await send(user, staking.address, staking.abi, 'stake', [E(1000), 0]);
await pub.request({ method: 'evm_increaseTime', params: [30 * 86400] });
await pub.request({ method: 'evm_mine', params: [] });
const balBeforeClaim = await read(soul.address, soul.abi, 'balanceOf', [user.address]);
await send(user, staking.address, staking.abi, 'claimRewards', [0n]);
const balAfterClaim = await read(soul.address, soul.abi, 'balanceOf', [user.address]);
assert(balAfterClaim > balBeforeClaim, 'staking rewards paid');
console.log(`  rewards claimed: +${balAfterClaim - balBeforeClaim} wei SOUL`);
await send(user, staking.address, staking.abi, 'claimStakingPoints', [0n]);
await send(user, staking.address, staking.abi, 'unstake', [0n, false]);
const finalSoul = await read(soul.address, soul.abi, 'balanceOf', [user.address]);
assert(finalSoul >= balAfterClaim + E(1000), 'principal returned on unstake');
console.log(`  final SOUL balance ${finalSoul}`);
console.log('\nE2E LOCAL: ALL TRANSACTIONS SUCCEEDED (swap buy/sell, stake, claimRewards, claimStakingPoints, unstake)');
