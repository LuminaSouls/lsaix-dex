export const erc20Abi = [
  { type: 'function', name: 'balanceOf', stateMutability: 'view', inputs: [{ name: 'account', type: 'address' }], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'allowance', stateMutability: 'view', inputs: [{ name: 'owner', type: 'address' }, { name: 'spender', type: 'address' }], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'approve', stateMutability: 'nonpayable', inputs: [{ name: 'spender', type: 'address' }, { name: 'amount', type: 'uint256' }], outputs: [{ type: 'bool' }] },
  { type: 'function', name: 'transfer', stateMutability: 'nonpayable', inputs: [{ name: 'to', type: 'address' }, { name: 'amount', type: 'uint256' }], outputs: [{ type: 'bool' }] },
  { type: 'function', name: 'decimals', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint8' }] },
  { type: 'function', name: 'symbol', stateMutability: 'view', inputs: [], outputs: [{ type: 'string' }] },
  { type: 'function', name: 'totalSupply', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
] as const;
export const factoryAbi = [
  { type: 'function', name: 'createPair', stateMutability: 'nonpayable', inputs: [{ name: 'tokenA', type: 'address' }, { name: 'tokenB', type: 'address' }], outputs: [{ name: 'pair', type: 'address' }] },
  { type: 'function', name: 'getPair', stateMutability: 'view', inputs: [{ name: 'tokenA', type: 'address' }, { name: 'tokenB', type: 'address' }], outputs: [{ type: 'address' }] },
  { type: 'function', name: 'allPairs', stateMutability: 'view', inputs: [{ type: 'uint256' }], outputs: [{ type: 'address' }] },
  { type: 'function', name: 'allPairsLength', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'feeTo', stateMutability: 'view', inputs: [], outputs: [{ type: 'address' }] },
  { type: 'function', name: 'feeToSetter', stateMutability: 'view', inputs: [], outputs: [{ type: 'address' }] },
  { type: 'function', name: 'setFeeTo', stateMutability: 'nonpayable', inputs: [{ name: '_feeTo', type: 'address' }], outputs: [] },
] as const;
export const pairAbi = [
  { type: 'function', name: 'getReserves', stateMutability: 'view', inputs: [], outputs: [{ name: 'reserve0', type: 'uint112' }, { name: 'reserve1', type: 'uint112' }, { name: 'blockTimestampLast', type: 'uint32' }] },
  { type: 'function', name: 'token0', stateMutability: 'view', inputs: [], outputs: [{ type: 'address' }] },
  { type: 'function', name: 'token1', stateMutability: 'view', inputs: [], outputs: [{ type: 'address' }] },
  { type: 'function', name: 'totalSupply', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'balanceOf', stateMutability: 'view', inputs: [{ name: 'account', type: 'address' }], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'approve', stateMutability: 'nonpayable', inputs: [{ name: 'spender', type: 'address' }, { name: 'amount', type: 'uint256' }], outputs: [{ type: 'bool' }] },
  { type: 'function', name: 'allowance', stateMutability: 'view', inputs: [{ name: 'owner', type: 'address' }, { name: 'spender', type: 'address' }], outputs: [{ type: 'uint256' }] },
] as const;
export const pairEventsAbi = [
  { type: 'event', name: 'Swap', inputs: [{ name: 'sender', type: 'address', indexed: true }, { name: 'amount0In', type: 'uint256', indexed: false }, { name: 'amount1In', type: 'uint256', indexed: false }, { name: 'amount0Out', type: 'uint256', indexed: false }, { name: 'amount1Out', type: 'uint256', indexed: false }, { name: 'to', type: 'address', indexed: true }] },
  { type: 'event', name: 'Mint', inputs: [{ name: 'sender', type: 'address', indexed: true }, { name: 'amount0', type: 'uint256', indexed: false }, { name: 'amount1', type: 'uint256', indexed: false }] },
  { type: 'event', name: 'Burn', inputs: [{ name: 'sender', type: 'address', indexed: true }, { name: 'amount0', type: 'uint256', indexed: false }, { name: 'amount1', type: 'uint256', indexed: false }, { name: 'to', type: 'address', indexed: true }] },
] as const;
export const routerAbi = [
  { type: 'function', name: 'addLiquidity', stateMutability: 'nonpayable', inputs: [{ name: 'tokenA', type: 'address' }, { name: 'tokenB', type: 'address' }, { name: 'amountADesired', type: 'uint256' }, { name: 'amountBDesired', type: 'uint256' }, { name: 'amountAMin', type: 'uint256' }, { name: 'amountBMin', type: 'uint256' }, { name: 'to', type: 'address' }, { name: 'deadline', type: 'uint256' }], outputs: [{ type: 'uint256' }, { type: 'uint256' }, { type: 'uint256' }] },
  { type: 'function', name: 'addLiquidityETH', stateMutability: 'payable', inputs: [{ name: 'token', type: 'address' }, { name: 'amountTokenDesired', type: 'uint256' }, { name: 'amountTokenMin', type: 'uint256' }, { name: 'amountETHMin', type: 'uint256' }, { name: 'to', type: 'address' }, { name: 'deadline', type: 'uint256' }], outputs: [{ type: 'uint256' }, { type: 'uint256' }, { type: 'uint256' }] },
  { type: 'function', name: 'removeLiquidity', stateMutability: 'nonpayable', inputs: [{ name: 'tokenA', type: 'address' }, { name: 'tokenB', type: 'address' }, { name: 'liquidity', type: 'uint256' }, { name: 'amountAMin', type: 'uint256' }, { name: 'amountBMin', type: 'uint256' }, { name: 'to', type: 'address' }, { name: 'deadline', type: 'uint256' }], outputs: [{ type: 'uint256' }, { type: 'uint256' }] },
  { type: 'function', name: 'removeLiquidityETH', stateMutability: 'nonpayable', inputs: [{ name: 'token', type: 'address' }, { name: 'liquidity', type: 'uint256' }, { name: 'amountTokenMin', type: 'uint256' }, { name: 'amountETHMin', type: 'uint256' }, { name: 'to', type: 'address' }, { name: 'deadline', type: 'uint256' }], outputs: [{ type: 'uint256' }, { type: 'uint256' }] },
  { type: 'function', name: 'swapExactTokensForTokens', stateMutability: 'nonpayable', inputs: [{ name: 'amountIn', type: 'uint256' }, { name: 'amountOutMin', type: 'uint256' }, { name: 'path', type: 'address[]' }, { name: 'to', type: 'address' }, { name: 'deadline', type: 'uint256' }], outputs: [{ type: 'uint256[]' }] },
  { type: 'function', name: 'swapExactETHForTokens', stateMutability: 'payable', inputs: [{ name: 'amountOutMin', type: 'uint256' }, { name: 'path', type: 'address[]' }, { name: 'to', type: 'address' }, { name: 'deadline', type: 'uint256' }], outputs: [{ type: 'uint256[]' }] },
  { type: 'function', name: 'swapExactTokensForETH', stateMutability: 'nonpayable', inputs: [{ name: 'amountIn', type: 'uint256' }, { name: 'amountOutMin', type: 'uint256' }, { name: 'path', type: 'address[]' }, { name: 'to', type: 'address' }, { name: 'deadline', type: 'uint256' }], outputs: [{ type: 'uint256[]' }] },
  { type: 'function', name: 'getAmountsOut', stateMutability: 'view', inputs: [{ name: 'amountIn', type: 'uint256' }, { name: 'path', type: 'address[]' }], outputs: [{ type: 'uint256[]' }] },
  { type: 'function', name: 'getSoulFeeExactIn', stateMutability: 'view', inputs: [{ name: 'amountIn', type: 'uint256' }, { name: 'path', type: 'address[]' }], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'soul', stateMutability: 'view', inputs: [], outputs: [{ type: 'address' }] },
  { type: 'error', name: 'InsufficientSoulForFee', inputs: [{ name: 'required', type: 'uint256' }, { name: 'balance', type: 'uint256' }] },
  { type: 'error', name: 'SoulFeePairMissing', inputs: [] },
  { type: 'error', name: 'TransferFromFailed', inputs: [] },
  { type: 'error', name: 'TransferFailed', inputs: [] },
  { type: 'error', name: 'ApproveFailed', inputs: [] },
  { type: 'error', name: 'InsufficientLiquidity', inputs: [] },
  { type: 'error', name: 'InsufficientOutputAmount', inputs: [] },
  { type: 'error', name: 'Expired', inputs: [] },
  { type: 'error', name: 'Banned', inputs: [] },
  { type: 'function', name: 'feeBps', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'setFeeBps', stateMutability: 'nonpayable', inputs: [{ name: '_feeBps', type: 'uint256' }], outputs: [] },
  { type: 'event', name: 'FeeCollected', inputs: [{ name: 'token', type: 'address', indexed: true }, { name: 'amount', type: 'uint256', indexed: false }, { name: 'payer', type: 'address', indexed: true }] },
  { type: 'function', name: 'WETH', stateMutability: 'view', inputs: [], outputs: [{ type: 'address' }] },
  { type: 'function', name: 'factory', stateMutability: 'view', inputs: [], outputs: [{ type: 'address' }] },
] as const;
export const faucetAbi = [
  { type: 'function', name: 'claim', stateMutability: 'nonpayable', inputs: [], outputs: [] },
  { type: 'function', name: 'cooldown', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'lastClaimAt', stateMutability: 'view', inputs: [{ name: 'account', type: 'address' }], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'paused', stateMutability: 'view', inputs: [], outputs: [{ type: 'bool' }] },
  { type: 'function', name: 'pause', stateMutability: 'nonpayable', inputs: [], outputs: [] },
  { type: 'function', name: 'unpause', stateMutability: 'nonpayable', inputs: [], outputs: [] },
  { type: 'function', name: 'getFaucetTokens', stateMutability: 'view', inputs: [], outputs: [{ type: 'address[]' }, { type: 'uint256[]' }] },
  { type: 'function', name: 'setTokenAmount', stateMutability: 'nonpayable', inputs: [{ name: 'token', type: 'address' }, { name: 'amount', type: 'uint256' }], outputs: [] },
  { type: 'function', name: 'setAmounts', stateMutability: 'nonpayable', inputs: [{ name: 'soulAmount_', type: 'uint256' }, { name: 'usdcAmount_', type: 'uint256' }], outputs: [] },
  { type: 'function', name: 'setCooldown', stateMutability: 'nonpayable', inputs: [{ name: 'cooldown_', type: 'uint256' }], outputs: [] },
] as const;

export const faucetV2Abi = [
  { type: 'function', name: 'claim', stateMutability: 'nonpayable', inputs: [], outputs: [] },
  { type: 'function', name: 'tryClaim', stateMutability: 'nonpayable', inputs: [], outputs: [{ type: 'bool' }] },
  { type: 'function', name: 'cooldown', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'lastClaimAt', stateMutability: 'view', inputs: [{ name: 'account', type: 'address' }], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'nextClaimAt', stateMutability: 'view', inputs: [{ name: 'account', type: 'address' }], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'paused', stateMutability: 'view', inputs: [], outputs: [{ type: 'bool' }] },
  { type: 'function', name: 'pause', stateMutability: 'nonpayable', inputs: [], outputs: [] },
  { type: 'function', name: 'unpause', stateMutability: 'nonpayable', inputs: [], outputs: [] },
  { type: 'function', name: 'getFaucetTokens', stateMutability: 'view', inputs: [], outputs: [{ type: 'address[]' }, { type: 'uint256[]' }, { type: 'bool[]' }] },
  { type: 'function', name: 'tokenConfig', stateMutability: 'view', inputs: [{ name: 'token', type: 'address' }], outputs: [{ name: 'amount', type: 'uint256' }, { name: 'mintOnClaim', type: 'bool' }, { name: 'active', type: 'bool' }] },
  { type: 'function', name: 'isFunded', stateMutability: 'view', inputs: [], outputs: [{ type: 'bool' }] },
  { type: 'function', name: 'setToken', stateMutability: 'nonpayable', inputs: [{ name: 'token', type: 'address' }, { name: 'amount', type: 'uint256' }, { name: 'mintOnClaim', type: 'bool' }], outputs: [] },
  { type: 'function', name: 'setCooldown', stateMutability: 'nonpayable', inputs: [{ name: 'cooldown_', type: 'uint256' }], outputs: [] },
  { type: 'function', name: 'setModeration', stateMutability: 'nonpayable', inputs: [{ name: 'moderation_', type: 'address' }], outputs: [] },
  { type: 'error', name: 'CooldownActive', inputs: [{ name: 'nextClaimAt', type: 'uint256' }] },
  { type: 'error', name: 'InsufficientFaucetBalance', inputs: [{ name: 'token', type: 'address' }] },
  { type: 'error', name: 'NoTokensConfigured', inputs: [] },
  { type: 'error', name: 'Banned', inputs: [] },
] as const;

/**
 * LuminaPoints / LuminaStaking / DailyCheckIn ABIs — coded exactly to the
 * contract interface agreed with the contracts workstream. Event `reason` /
 * extra fields are best-effort (see README "assumed event signatures"); log
 * aggregation in src/chain/rewards.ts matches several candidate signatures.
 */
const fn = (name: string, stateMutability: string, inputs: unknown[] = [], outputs: unknown[] = []) =>
  ({ type: 'function', name, stateMutability, inputs, outputs }) as const;
const addr = (name: string) => ({ name, type: 'address' }) as const;
const u256 = (name: string) => ({ name, type: 'uint256' }) as const;

export const pointsAbi = [
  fn('points', 'view', [addr('user')], [u256('')]),
  fn('pointsHolders', 'view', [], [{ name: '', type: 'address[]' }]),
  fn('pointsHolderCount', 'view', [], [u256('')]),
  fn('totalPointsIssued', 'view', [], [u256('')]),
  fn('cumulativeVolume', 'view', [addr('user')], [u256('')]),
  fn('totalVolume', 'view', [], [u256('')]),
  fn('volumeThreshold', 'view', [], [u256('')]),
  fn('pointsPerThreshold', 'view', [], [u256('')]),
  fn('socialPoints', 'view', [], [u256('')]),
  fn('socialClaimState', 'view', [addr('user')], [{ name: '', type: 'uint8' }]),
  fn('pendingSocialClaims', 'view', [], [{ name: '', type: 'address[]' }]),
  fn('submitSocialClaim', 'nonpayable', [{ name: 'handle', type: 'string' }]),
  fn('approveSocialClaim', 'nonpayable', [addr('user')]),
  fn('rejectSocialClaim', 'nonpayable', [addr('user')]),
  fn('discordPoints', 'view', [], [u256('')]),
  fn('discordClaimState', 'view', [addr('user')], [{ name: '', type: 'uint8' }]),
  fn('discordId', 'view', [addr('user')], [{ name: '', type: 'string' }]),
  fn('pendingDiscordClaims', 'view', [], [{ name: '', type: 'address[]' }]),
  fn('submitDiscordClaim', 'nonpayable', [{ name: 'discordId_', type: 'string' }]),
  fn('approveDiscordClaim', 'nonpayable', [addr('user')]),
  fn('rejectDiscordClaim', 'nonpayable', [addr('user')]),
  fn('setDiscordPoints', 'nonpayable', [u256('points_')]),
  fn('createCode', 'nonpayable', [{ name: 'codeHash', type: 'bytes32' }, u256('points'), u256('maxRedemptions'), u256('expiry')]),
  fn('redeemCode', 'nonpayable', [{ name: 'code', type: 'string' }]),
  fn('deactivateCode', 'nonpayable', [{ name: 'codeHash', type: 'bytes32' }]),
  fn('getCode', 'view', [{ name: 'codeHash', type: 'bytes32' }], [
    { name: 'points', type: 'uint256' }, { name: 'maxRedemptions', type: 'uint256' },
    { name: 'redeemedCount', type: 'uint256' }, { name: 'expiry', type: 'uint256' },
    { name: 'active', type: 'bool' }, { name: 'exists', type: 'bool' },
  ]),
  fn('hasRedeemed', 'view', [{ name: 'codeHash', type: 'bytes32' }, addr('user')], [{ name: '', type: 'bool' }]),
  fn('codeCount', 'view', [], [u256('')]),
  fn('codeHashAt', 'view', [u256('index')], [{ name: '', type: 'bytes32' }]),
  fn('codeHashes', 'view', [], [{ name: '', type: 'bytes32[]' }]),
  fn('totalCodesCreated', 'view', [], [u256('')]),
  fn('totalCodeRedemptions', 'view', [], [u256('')]),
  fn('awardPoints', 'nonpayable', [addr('user'), u256('amount'), { name: 'reason', type: 'string' }]),
  { type: 'event', name: 'PointsAwarded', inputs: [{ name: 'user', type: 'address', indexed: true }, { name: 'amount', type: 'uint256', indexed: false }, { name: 'reason', type: 'string', indexed: false }] },
  { type: 'event', name: 'TradeReported', inputs: [{ name: 'user', type: 'address', indexed: true }, { name: 'volume', type: 'uint256', indexed: false }] },
  { type: 'event', name: 'SocialClaimSubmitted', inputs: [{ name: 'user', type: 'address', indexed: true }, { name: 'handle', type: 'string', indexed: false }] },
  { type: 'event', name: 'DiscordClaimSubmitted', inputs: [{ name: 'user', type: 'address', indexed: true }, { name: 'discordId', type: 'string', indexed: false }] },
  { type: 'event', name: 'CodeCreated', inputs: [{ name: 'codeHash', type: 'bytes32', indexed: true }, { name: 'points', type: 'uint256', indexed: false }] },
  { type: 'event', name: 'CodeRedeemed', inputs: [{ name: 'codeHash', type: 'bytes32', indexed: true }, { name: 'user', type: 'address', indexed: true }, { name: 'points', type: 'uint256', indexed: false }] },
] as const;

export const stakingAbi = [
  fn('stake', 'nonpayable', [u256('amount'), { name: 'tier', type: 'uint8' }]),
  fn('unstake', 'nonpayable', [u256('positionId'), { name: 'acceptEarlyPenalty', type: 'bool' }]),
  fn('claimRewards', 'nonpayable', [u256('positionId')]),
  fn('claimStakingPoints', 'nonpayable', [u256('positionId')]),
  fn('positionCount', 'view', [addr('user')], [u256('')]),
  fn('getPosition', 'view', [addr('user'), u256('positionId')], [
    { name: 'amount', type: 'uint256' }, { name: 'startTime', type: 'uint256' },
    { name: 'unlockTime', type: 'uint256' }, { name: 'tier', type: 'uint8' },
    { name: 'aprBps', type: 'uint256' }, { name: 'lastClaimTime', type: 'uint256' },
    { name: 'active', type: 'bool' },
  ]),
  fn('pendingRewards', 'view', [addr('user'), u256('positionId')], [u256('')]),
  fn('pendingStakingPoints', 'view', [addr('user'), u256('positionId')], [u256('')]),
  fn('tierDuration', 'view', [{ name: 'tier', type: 'uint8' }], [u256('')]),
  fn('tierAprBps', 'view', [{ name: 'tier', type: 'uint8' }], [u256('')]),
  fn('tierMultiplierBps', 'view', [{ name: 'tier', type: 'uint8' }], [u256('')]),
  fn('totalStaked', 'view', [], [u256('')]),
  fn('rewardsPoolBalance', 'view', [], [u256('')]),
  fn('fundRewards', 'nonpayable', [u256('amount')]),
  fn('pause', 'nonpayable'),
  fn('unpause', 'nonpayable'),
  fn('setTierApr', 'nonpayable', [{ name: 'tier', type: 'uint8' }, u256('aprBps')]),
  { type: 'event', name: 'Staked', inputs: [{ name: 'user', type: 'address', indexed: true }, { name: 'amount', type: 'uint256', indexed: false }, { name: 'tier', type: 'uint8', indexed: false }] },
] as const;

export const checkinAbi = [
  fn('checkIn', 'nonpayable'),
  fn('currentStreak', 'view', [addr('user')], [u256('')]),
  fn('lastCheckInDay', 'view', [addr('user')], [u256('')]),
  fn('totalCheckIns', 'view', [addr('user')], [u256('')]),
  fn('canCheckInToday', 'view', [addr('user')], [{ name: '', type: 'bool' }]),
  fn('pointsForStreakDay', 'view', [u256('day')], [u256('')]),
  fn('nextReward', 'view', [addr('user')], [u256('')]),
  fn('totalCheckInsAll', 'view', [], [u256('')]),
  fn('setSchedule', 'nonpayable', [u256('basePoints'), u256('milestonePoints'), u256('cycleEndPoints')]),
  { type: 'event', name: 'CheckedIn', inputs: [{ name: 'user', type: 'address', indexed: true }, { name: 'streak', type: 'uint256', indexed: false }, { name: 'points', type: 'uint256', indexed: false }] },
] as const;

/** TokenFactory / منصة الإطلاق ABIs — coded to the agreed interface.
 * getPresale tuple field order and admin setters (pause/setProjectFeeBps/
 * setCreationFee) are best-effort assumptions; verify against deployed ABI. */
export const tokenFactoryAbi = [
  fn('createToken', 'payable', [{ name: 'name', type: 'string' }, { name: 'symbol', type: 'string' }, u256('totalSupply'), { name: 'metadataURI', type: 'string' }], [addr('token')]),
  fn('creationFee', 'view', [], [u256('')]),
  fn('tokensCreated', 'view', [], [u256('')]),
  fn('setCreationFee', 'nonpayable', [u256('fee')]),
  { type: 'event', name: 'TokenCreated', inputs: [
    { name: 'creator', type: 'address', indexed: true }, { name: 'token', type: 'address', indexed: true },
    { name: 'name', type: 'string', indexed: false }, { name: 'symbol', type: 'string', indexed: false },
    { name: 'totalSupply', type: 'uint256', indexed: false }, { name: 'metadataURI', type: 'string', indexed: false }] },
] as const;

export const launchpadAbi = [
  fn('createPresale', 'nonpayable', [
    addr('token'), u256('tokensPerEth'), u256('listingTokensPerEth'), u256('softCap'), u256('hardCap'),
    u256('minContribution'), u256('maxContribution'), u256('startTime'), u256('endTime'),
    u256('liquidityBps'), u256('lockDuration'), { name: 'metadataURI', type: 'string' },
  ], [u256('id')]),
  fn('contribute', 'payable', [u256('id')]),
  fn('claim', 'nonpayable', [u256('id')]),
  fn('refund', 'nonpayable', [u256('id')]),
  fn('finalize', 'nonpayable', [u256('id')]),
  fn('cancelPresale', 'nonpayable', [u256('id')]),
  fn('reclaimTokens', 'nonpayable', [u256('id')]),
  fn('presaleCount', 'view', [], [u256('')]),
  fn('getPresale', 'view', [u256('id')], [
    { name: 'token', type: 'address' }, { name: 'creator', type: 'address' },
    { name: 'tokensPerEth', type: 'uint256' }, { name: 'listingTokensPerEth', type: 'uint256' },
    { name: 'softCap', type: 'uint256' }, { name: 'hardCap', type: 'uint256' },
    { name: 'minContribution', type: 'uint256' }, { name: 'maxContribution', type: 'uint256' },
    { name: 'startTime', type: 'uint256' }, { name: 'endTime', type: 'uint256' },
    { name: 'liquidityBps', type: 'uint256' }, { name: 'lockDuration', type: 'uint256' },
    { name: 'raised', type: 'uint256' }, { name: 'finalized', type: 'bool' },
    { name: 'cancelled', type: 'bool' }, { name: 'metadataURI', type: 'string' },
  ]),
  fn('contributionOf', 'view', [u256('id'), addr('user')], [u256('')]),
  fn('presaleState', 'view', [u256('id')], [{ name: '', type: 'uint8' }]),
  fn('projectFeeBps', 'view', [], [u256('')]),
  fn('totalRaisedAll', 'view', [], [u256('')]),
  fn('totalFeesCollected', 'view', [], [u256('')]),
  fn('pause', 'nonpayable'), fn('unpause', 'nonpayable'),
  fn('setProjectFeeBps', 'nonpayable', [u256('bps')]),
  { type: 'event', name: 'PresaleCreated', inputs: [{ name: 'id', type: 'uint256', indexed: true }, { name: 'token', type: 'address', indexed: true }, { name: 'creator', type: 'address', indexed: true }] },
  { type: 'event', name: 'Contributed', inputs: [{ name: 'id', type: 'uint256', indexed: true }, { name: 'user', type: 'address', indexed: true }, { name: 'amount', type: 'uint256', indexed: false }] },
  { type: 'event', name: 'Finalized', inputs: [{ name: 'id', type: 'uint256', indexed: true }] },
] as const;

export const lockerAbi = [
  fn('lockCount', 'view', [], [u256('')]),
] as const;

/** Moderation + confiscation interface (parallel contract build).
 * statusOf: 0 none / 1 warned / 2 banned. Confiscation only ever moves
 * platform-custodied assets (points/staking/presale) to the project wallet. */
export const moderationAbi = [
  fn('statusOf', 'view', [addr('user')], [{ name: '', type: 'uint8' }]),
  fn('isBanned', 'view', [addr('user')], [{ name: '', type: 'bool' }]),
  fn('warningCount', 'view', [addr('user')], [u256('')]),
  fn('getRecord', 'view', [addr('user')], [
    { name: 'status', type: 'uint8' }, { name: 'warningCount', type: 'uint256' },
    { name: 'lastReason', type: 'string' }, { name: 'updatedAt', type: 'uint256' },
    { name: 'actor', type: 'address' },
  ]),
  fn('warn', 'nonpayable', [addr('user'), { name: 'reason', type: 'string' }]),
  fn('ban', 'nonpayable', [addr('user'), { name: 'reason', type: 'string' }]),
  fn('unban', 'nonpayable', [addr('user')]),
  fn('clearWarnings', 'nonpayable', [addr('user')]),
  { type: 'event', name: 'UserWarned', inputs: [{ name: 'user', type: 'address', indexed: true }, { name: 'reason', type: 'string', indexed: false }, { name: 'actor', type: 'address', indexed: true }] },
  { type: 'event', name: 'UserBanned', inputs: [{ name: 'user', type: 'address', indexed: true }, { name: 'reason', type: 'string', indexed: false }, { name: 'actor', type: 'address', indexed: true }] },
  { type: 'event', name: 'UserUnbanned', inputs: [{ name: 'user', type: 'address', indexed: true }, { name: 'actor', type: 'address', indexed: true }] },
] as const;
export const pointsModerationAbi = [
  fn('confiscatePoints', 'nonpayable', [addr('user'), { name: 'reason', type: 'string' }]),
  fn('tryRedeemCode', 'nonpayable', [{ name: 'code', type: 'string' }], [{ name: '', type: 'bool' }]),
  fn('invalidCodeAttempts', 'view', [addr('user')], [u256('')]),
] as const;
export const stakingModerationAbi = [
  fn('confiscate', 'nonpayable', [addr('user'), { name: 'reason', type: 'string' }]),
] as const;
export const launchpadModerationAbi = [
  fn('confiscatePresale', 'nonpayable', [u256('id'), addr('user'), { name: 'reason', type: 'string' }]),
] as const;

/** ConfiscationEscrow interface. Case status assumed:
 * 0 seized / 1 appeal-submitted / 2 returned / 3 rejected / 4 released. */
export const escrowAbi = [
  fn('getCase', 'view', [u256('id')], [
    addr('user'), { name: 'reason', type: 'string' }, u256('createdAt'),
    { name: 'status', type: 'uint8' }, u256('appealDeadline'), u256('graceEndsAt'),
    u256('points'), u256('soul'), u256('eth'), u256('assetCount'),
  ]),
  fn('caseOf', 'view', [addr('user')], [u256('caseId'), { name: 'active', type: 'bool' }]),
  fn('caseCount', 'view', [], [u256('')]),
  fn('submitAppeal', 'nonpayable', [u256('caseId'), { name: 'evidenceURI', type: 'string' },
    { name: 'evidenceHash', type: 'bytes32' }, { name: 'contact', type: 'string' }]),
  fn('approveAppeal', 'nonpayable', [u256('caseId'), { name: 'unban', type: 'bool' }]),
  fn('rejectAppeal', 'nonpayable', [u256('caseId'), { name: 'reason', type: 'string' }]),
  fn('releaseToProject', 'nonpayable', [u256('caseId')]),
  fn('appealWindow', 'view', [], [u256('')]),
] as const;

/** LuminaBadges (ERC1155, soulbound) interface. ConditionType: 0 PointsReached,
 * 1 StreakDays, 2 TradeVolume (tUSDC 6-dec), 3 StakeAmount (SOUL wei),
 * 4 PresaleParticipation, 5 LeaderboardRank (whitelist), 6 ManualWhitelist,
 * 7 FirstCheckIn. Badge ids are 1-based; uri(id) returns imageURI. */
const badgeFields = [
  { name: 'name', type: 'string' }, { name: 'description', type: 'string' },
  { name: 'imageURI', type: 'string' }, { name: 'metadataHash', type: 'bytes32' },
  { name: 'conditionType', type: 'uint8' }, u256('threshold'),
  u256('claimPriceWei'), u256('maxSupply'),
];
const badgeWindow = [u256('claimStart'), u256('claimEnd'), { name: 'active', type: 'bool' }];
export const badgesAbi = [
  fn('createBadge', 'nonpayable', [...badgeFields, ...badgeWindow], [u256('badgeId')]),
  fn('updateBadge', 'nonpayable', [u256('badgeId'), ...badgeFields, ...badgeWindow]),
  fn('setBadgeActive', 'nonpayable', [u256('badgeId'), { name: 'active', type: 'bool' }]),
  fn('setWhitelist', 'nonpayable', [u256('badgeId'), { name: 'users', type: 'address[]' }, { name: 'allowed', type: 'bool' }]),
  fn('revokeBadge', 'nonpayable', [addr('user'), u256('badgeId')]),
  fn('setFeeTo', 'nonpayable', [addr('feeTo')]),
  fn('claim', 'payable', [u256('badgeId')]),
  fn('withdrawFees', 'nonpayable'),
  fn('badgeCount', 'view', [], [u256('')]),
  // getBadge returns ONE Badge struct (tuple) on-chain — declaring the
  // fields as flat outputs makes viem mis-decode (huge uint8) and every
  // fetchBadges() entry was dropped, so created badges looked missing.
  fn('getBadge', 'view', [u256('badgeId')], [{ name: '', type: 'tuple', components: [
    { name: 'name', type: 'string' }, { name: 'description', type: 'string' },
    { name: 'imageURI', type: 'string' }, { name: 'metadataHash', type: 'bytes32' },
    { name: 'conditionType', type: 'uint8' }, u256('threshold'), u256('claimPriceWei'),
    u256('maxSupply'), u256('minted'), u256('claimStart'), u256('claimEnd'),
    { name: 'active', type: 'bool' },
  ] }]),
  fn('uri', 'view', [u256('badgeId')], [{ name: '', type: 'string' }]),
  fn('mintedCount', 'view', [u256('badgeId')], [u256('')]),
  fn('hasClaimed', 'view', [addr('user'), u256('badgeId')], [{ name: '', type: 'bool' }]),
  fn('whitelisted', 'view', [u256('badgeId'), addr('user')], [{ name: '', type: 'bool' }]),
  fn('balanceOf', 'view', [addr('account'), u256('badgeId')], [u256('')]),
  fn('isEligible', 'view', [addr('user'), u256('badgeId')], [{ name: '', type: 'bool' }]),
  fn('canClaim', 'view', [addr('user'), u256('badgeId')], [{ name: '', type: 'bool' }]),
  { type: 'event', name: 'BadgeCreated', inputs: [
    { name: 'id', type: 'uint256', indexed: true }, { name: 'name', type: 'string', indexed: false },
    { name: 'conditionType', type: 'uint8', indexed: false }, { name: 'threshold', type: 'uint256', indexed: false },
    { name: 'claimPriceWei', type: 'uint256', indexed: false }] },
  { type: 'event', name: 'BadgeClaimed', inputs: [
    { name: 'user', type: 'address', indexed: true }, { name: 'id', type: 'uint256', indexed: true },
    { name: 'price', type: 'uint256', indexed: false }] },
] as const;
