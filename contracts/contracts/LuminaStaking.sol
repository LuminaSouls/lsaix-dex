// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {ILuminaPoints} from "./interfaces/ILuminaPoints.sol";
import {IModeration} from "./interfaces/IModeration.sol";
import {IConfiscationEscrow} from "./interfaces/IConfiscationEscrow.sol";

/// @title LuminaStaking
/// @notice Stake SOUL in one of 5 tiers and earn (a) SOUL rewards at the
///         tier APR, paid from an owner-funded rewards pool, and (b) loyalty
///         points via LuminaPoints (this contract must be a points minter).
///
///         Tiers (duration / APR / points multiplier):
///           0: flexible (0d)  /  5% / 1.0x
///           1: 30 days        / 12% / 1.5x
///           2: 60 days        / 20% / 2.0x
///           3: 90 days        / 30% / 3.0x
///           4: 120 days       / 45% / 4.0x
///         The APR is snapshotted into each position at stake time, so
///         `setTierApr` only affects new positions.
///
///         Rewards accrue linearly (simple interest, no compounding) from
///         `lastClaimTime` and KEEP accruing after unlock until unstake —
///         there is no cap at unlock. `claimRewards` reverts if the rewards
///         pool cannot cover the full amount (no partial claims). Unstake,
///         however, never traps principal: a mature/flexible unstake pays
///         principal plus rewards up to the available pool balance.
///
///         Early unstake (before unlock) requires explicitly accepting the
///         penalty: accrued rewards are forfeited (stay in the pool) and a
///         10% principal penalty is taken into the rewards pool.
///
///         Staking points: 1 point per day per 100 SOUL staked, times the
///         tier multiplier. Accrual is tracked fractionally (scaled by
///         1e18) so small/short stakes are not rounded away; only whole
///         points are claimable and the fractional remainder carries over.
///         Points are auto-claimed on unstake; if the points award fails
///         (e.g. minter role revoked) the whole points are parked in
///         `unclaimedStakingPoints` instead of blocking the unstake.
///
///         Pause blocks new stakes only; claims and unstakes always work.
///         Owner starts as the project deployer
///         (0xb8f3e17e51ba0fe1fe927a1a0c3f11000cc271f6); move to a multisig
///         before any mainnet use.
contract LuminaStaking is Ownable, Pausable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    error ZeroAddress();
    error ZeroAmount();
    error InvalidTier();
    error InvalidApr();
    error InvalidPosition();
    error PositionInactive();
    error PositionLocked(uint256 unlockTime);
    error NoRewardsToClaim();
    error NoPointsToClaim();
    error InsufficientRewardsPool(uint256 needed, uint256 available);
    error Banned();
    error EscrowNotSet();

    event Staked(address indexed user, uint256 indexed positionId, uint256 amount, uint8 tier, uint256 unlockTime);
    event Unstaked(
        address indexed user,
        uint256 indexed positionId,
        uint256 principalReturned,
        uint256 penalty,
        uint256 rewardsPaid
    );
    event RewardsClaimed(address indexed user, uint256 indexed positionId, uint256 amount);
    event StakingPointsClaimed(address indexed user, uint256 indexed positionId, uint256 points);
    event RewardsFunded(address indexed funder, uint256 amount);
    event ModerationUpdated(address indexed moderation);
    event EscrowUpdated(address indexed escrow);
    event StakingConfiscated(
        address indexed user,
        uint256 principal,
        uint256 rewards,
        uint256 parkedPoints,
        string reason,
        address indexed actor
    );

    uint8 public constant TIER_COUNT = 5;
    uint256 public constant EARLY_PENALTY_BPS = 1000; // 10%
    uint256 public constant MAX_APR_BPS = 100_000; // 1000% sanity cap
    uint256 private constant POINTS_SCALE = 1e18;

    IERC20 public immutable soulToken;
    ILuminaPoints public immutable pointsContract;

    // Tier config. Durations are in SECONDS.
    uint256[5] private _tierDurations = [uint256(0), 30 days, 60 days, 90 days, 120 days];
    uint256[5] private _tierAprBps = [uint256(500), 1200, 2000, 3000, 4500];
    uint256[5] private _tierMultiplierBps = [uint256(10_000), 15_000, 20_000, 30_000, 40_000];

    struct Position {
        uint256 amount;
        uint256 startTime;
        uint256 unlockTime;
        uint8 tier;
        uint256 aprBps; // snapshot at stake time
        uint256 lastClaimTime; // last SOUL-rewards claim (or stake time)
        uint256 lastPointsTime; // last staking-points accrual checkpoint
        uint256 pointsAccruedScaled; // fractional points * 1e18, unclaimed
        bool active;
    }

    mapping(address => Position[]) private _positions;

    /// @notice Sum of principal across all active positions.
    uint256 public totalStaked;
    uint256 public totalRewardsPaid;
    uint256 public totalPenaltiesCollected;
    uint256 public totalPositions;

    /// @notice Whole staking points parked because an unstake-time award
    ///         failed; claim later with `claimUnclaimedStakingPoints`.
    mapping(address => uint256) public unclaimedStakingPoints;

    /// @notice Moderation registry (0 = enforcement disabled). Banned users
    ///         cannot stake or claim rewards/points. Unstake rule for banned
    ///         users: only after lock maturity (flexible tier = immediately),
    ///         returning principal only — accrued rewards and staking points
    ///         are forfeited to the pool. Early unstake while banned reverts,
    ///         giving the owner a window to `confiscate` locked positions.
    ///         Note the tradeoff: a banned flexible/matured user can withdraw
    ///         principal before confiscation; confiscation is guaranteed
    ///         only for still-locked positions (and unclaimed rewards/points
    ///         of matured ones if confiscated first).
    address public moderation;

    /// @notice Confiscation escrow receiving seized staking assets.
    ///         Confiscation reverts while unset (assets must never go
    ///         straight to the project wallet without an appeal window).
    address public escrow;

    /// @notice Lifetime SOUL principal+rewards confiscated by the owner.
    uint256 public totalConfiscated;

    constructor(address soulToken_, address pointsContract_, address owner_) Ownable(owner_) {
        if (soulToken_ == address(0) || pointsContract_ == address(0)) revert ZeroAddress();
        soulToken = IERC20(soulToken_);
        pointsContract = ILuminaPoints(pointsContract_);
    }

    function setModeration(address moderation_) external onlyOwner {
        moderation = moderation_;
        emit ModerationUpdated(moderation_);
    }

    function setEscrow(address escrow_) external onlyOwner {
        escrow = escrow_;
        emit EscrowUpdated(escrow_);
    }

    function _isBanned(address user) internal view returns (bool) {
        address m = moderation;
        return m != address(0) && IModeration(m).isBanned(user);
    }

    function _checkNotBanned() internal view {
        if (_isBanned(msg.sender)) revert Banned();
    }

    // ------------------------------------------------------------------
    // Tier views / admin
    // ------------------------------------------------------------------

    function _checkTier(uint8 tier) internal pure {
        if (tier >= TIER_COUNT) revert InvalidTier();
    }

    /// @notice Lock duration of a tier, in seconds (0 = flexible).
    function tierDuration(uint8 tier) external view returns (uint256) {
        _checkTier(tier);
        return _tierDurations[tier];
    }

    function tierAprBps(uint8 tier) external view returns (uint256) {
        _checkTier(tier);
        return _tierAprBps[tier];
    }

    function tierMultiplierBps(uint8 tier) external view returns (uint256) {
        _checkTier(tier);
        return _tierMultiplierBps[tier];
    }

    /// @notice Set a tier's APR for NEW positions (existing positions keep
    ///         their snapshotted APR).
    function setTierApr(uint8 tier, uint256 aprBps) external onlyOwner {
        _checkTier(tier);
        if (aprBps > MAX_APR_BPS) revert InvalidApr();
        _tierAprBps[tier] = aprBps;
    }

    function pause() external onlyOwner {
        _pause();
    }

    function unpause() external onlyOwner {
        _unpause();
    }

    /// @notice Fund the rewards pool (owner pulls SOUL via transferFrom).
    ///         Plain SOUL transfers to this contract also top up the pool.
    function fundRewards(uint256 amount) external onlyOwner nonReentrant {
        if (amount == 0) revert ZeroAmount();
        soulToken.safeTransferFrom(msg.sender, address(this), amount);
        emit RewardsFunded(msg.sender, amount);
    }

    /// @notice SOUL available to pay rewards: contract balance minus the
    ///         principal owed to active stakers.
    function rewardsPoolBalance() public view returns (uint256) {
        uint256 bal = soulToken.balanceOf(address(this));
        return bal > totalStaked ? bal - totalStaked : 0;
    }

    // ------------------------------------------------------------------
    // Positions
    // ------------------------------------------------------------------

    function positionCount(address user) external view returns (uint256) {
        return _positions[user].length;
    }

    function getPosition(address user, uint256 positionId)
        external
        view
        returns (
            uint256 amount,
            uint256 startTime,
            uint256 unlockTime,
            uint8 tier,
            uint256 aprBps,
            uint256 lastClaimTime,
            bool active
        )
    {
        if (positionId >= _positions[user].length) revert InvalidPosition();
        Position storage p = _positions[user][positionId];
        return (p.amount, p.startTime, p.unlockTime, p.tier, p.aprBps, p.lastClaimTime, p.active);
    }

    /// @notice Sum of principal across the user's ACTIVE positions (SOUL
    ///         wei). Used by LuminaBadges StakeAmount eligibility; loops
    ///         over the user's positions, so it is a view/claim-time read,
    ///         not for use inside other state-changing loops.
    function totalStakedOf(address user) external view returns (uint256 total) {
        Position[] storage positions = _positions[user];
        for (uint256 i = 0; i < positions.length; i++) {
            if (positions[i].active) total += positions[i].amount;
        }
    }

    function _position(address user, uint256 positionId) internal view returns (Position storage p) {
        if (positionId >= _positions[user].length) revert InvalidPosition();
        p = _positions[user][positionId];
        if (!p.active) revert PositionInactive();
    }

    /// @notice Stake SOUL in `tier`. Returns the per-user position id.
    ///         Multiple concurrent positions are supported.
    function stake(uint256 amount, uint8 tier) external whenNotPaused nonReentrant returns (uint256 positionId) {
        _checkNotBanned();
        _checkTier(tier);
        if (amount == 0) revert ZeroAmount();
        uint256 unlockTime = block.timestamp + _tierDurations[tier];
        positionId = _positions[msg.sender].length;
        _positions[msg.sender].push(
            Position({
                amount: amount,
                startTime: block.timestamp,
                unlockTime: unlockTime,
                tier: tier,
                aprBps: _tierAprBps[tier],
                lastClaimTime: block.timestamp,
                lastPointsTime: block.timestamp,
                pointsAccruedScaled: 0,
                active: true
            })
        );
        totalStaked += amount;
        totalPositions += 1;
        soulToken.safeTransferFrom(msg.sender, address(this), amount);
        emit Staked(msg.sender, positionId, amount, tier, unlockTime);
    }

    // ------------------------------------------------------------------
    // SOUL rewards
    // ------------------------------------------------------------------

    function _pendingRewards(Position storage p) internal view returns (uint256) {
        uint256 elapsed = block.timestamp - p.lastClaimTime;
        // amount * aprBps/10000 * elapsed/365days (simple interest; accrues
        // past unlock until unstake).
        return (p.amount * p.aprBps * elapsed) / (10_000 * 365 days);
    }

    function pendingRewards(address user, uint256 positionId) external view returns (uint256) {
        if (positionId >= _positions[user].length) revert InvalidPosition();
        Position storage p = _positions[user][positionId];
        if (!p.active) return 0;
        return _pendingRewards(p);
    }

    /// @notice Claim accrued SOUL rewards without unstaking. Reverts if the
    ///         rewards pool cannot cover the full amount.
    function claimRewards(uint256 positionId) external nonReentrant {
        _checkNotBanned();
        Position storage p = _position(msg.sender, positionId);
        uint256 reward = _pendingRewards(p);
        if (reward == 0) revert NoRewardsToClaim();
        uint256 pool = rewardsPoolBalance();
        if (reward > pool) revert InsufficientRewardsPool(reward, pool);
        p.lastClaimTime = block.timestamp;
        totalRewardsPaid += reward;
        soulToken.safeTransfer(msg.sender, reward);
        emit RewardsClaimed(msg.sender, positionId, reward);
    }

    // ------------------------------------------------------------------
    // Staking points
    // ------------------------------------------------------------------

    /// @dev Fractional points accrued since the last checkpoint, scaled by
    ///      1e18: (amount/100 SOUL) points/day * multiplier * elapsed days.
    function _accruedPointsScaled(Position storage p) internal view returns (uint256) {
        uint256 elapsed = block.timestamp - p.lastPointsTime;
        uint256 fresh = (p.amount * _tierMultiplierBps[p.tier] * elapsed) / (100 * 10_000 * 1 days);
        return p.pointsAccruedScaled + fresh;
    }

    /// @notice Whole claimable staking points for a position.
    function pendingStakingPoints(address user, uint256 positionId) external view returns (uint256) {
        if (positionId >= _positions[user].length) revert InvalidPosition();
        Position storage p = _positions[user][positionId];
        if (!p.active) return 0;
        return _accruedPointsScaled(p) / POINTS_SCALE;
    }

    /// @notice Claim whole staking points via LuminaPoints (reason
    ///         "staking"); the fractional remainder keeps accruing.
    function claimStakingPoints(uint256 positionId) external nonReentrant {
        _checkNotBanned();
        Position storage p = _position(msg.sender, positionId);
        uint256 scaled = _accruedPointsScaled(p);
        uint256 whole = scaled / POINTS_SCALE;
        if (whole == 0) revert NoPointsToClaim();
        p.pointsAccruedScaled = scaled - whole * POINTS_SCALE;
        p.lastPointsTime = block.timestamp;
        // If this reverts (minter role revoked) the whole claim reverts and
        // the accrued points are preserved.
        pointsContract.awardPoints(msg.sender, whole, "staking");
        emit StakingPointsClaimed(msg.sender, positionId, whole);
    }

    /// @notice Claim points parked by a failed unstake-time auto-claim.
    function claimUnclaimedStakingPoints() external nonReentrant {
        _checkNotBanned();
        uint256 amount = unclaimedStakingPoints[msg.sender];
        if (amount == 0) revert NoPointsToClaim();
        unclaimedStakingPoints[msg.sender] = 0;
        pointsContract.awardPoints(msg.sender, amount, "staking");
        emit StakingPointsClaimed(msg.sender, type(uint256).max, amount);
    }

    // ------------------------------------------------------------------
    // Unstake
    // ------------------------------------------------------------------

    /// @notice Unstake a position.
    ///         - Flexible/matured: principal + accrued rewards (rewards are
    ///           paid up to the available pool balance; principal is never
    ///           trapped by an underfunded pool).
    ///         - Still locked: reverts unless `acceptEarlyPenalty` is true,
    ///           in which case accrued rewards are forfeited and a 10%
    ///           principal penalty goes to the rewards pool.
    ///         Staking points are auto-claimed in both cases.
    function unstake(uint256 positionId, bool acceptEarlyPenalty) external nonReentrant {
        Position storage p = _position(msg.sender, positionId);
        bool locked = block.timestamp < p.unlockTime;
        bool banned = _isBanned(msg.sender);
        // Banned: no early exit at all; matured exit returns principal only
        // (rewards/points forfeited below).
        if (banned && locked) revert Banned();
        if (locked && !acceptEarlyPenalty) revert PositionLocked(p.unlockTime);

        uint256 principal = p.amount;
        uint256 penalty = 0;
        uint256 rewardsPaid = 0;
        if (banned) {
            // Matured banned unstake: principal only, rewards stay in pool.
        } else if (locked) {
            penalty = (principal * EARLY_PENALTY_BPS) / 10_000;
            // Accrued rewards are forfeited: they simply stay in the pool.
        } else {
            uint256 reward = _pendingRewards(p);
            uint256 pool = rewardsPoolBalance();
            rewardsPaid = reward > pool ? pool : reward;
        }

        // Auto-claim staking points (whole points only). A points failure
        // must not block unstaking: park the points for later claiming.
        uint256 wholePoints = banned ? 0 : _accruedPointsScaled(p) / POINTS_SCALE;

        // Effects.
        p.active = false;
        p.amount = 0;
        p.pointsAccruedScaled = 0;
        totalStaked -= principal;
        totalPenaltiesCollected += penalty;
        totalRewardsPaid += rewardsPaid;

        if (wholePoints > 0) {
            try pointsContract.awardPoints(msg.sender, wholePoints, "staking") {
                emit StakingPointsClaimed(msg.sender, positionId, wholePoints);
            } catch {
                unclaimedStakingPoints[msg.sender] += wholePoints;
            }
        }

        uint256 payout = principal - penalty + rewardsPaid;
        soulToken.safeTransfer(msg.sender, payout);
        emit Unstaked(msg.sender, positionId, principal - penalty, penalty, rewardsPaid);
    }

    /// @notice Confiscate all of a user's staking assets (owner only, e.g.
    ///         after banning for abuse) into the ConfiscationEscrow: every
    ///         active position is closed and its principal plus accrued
    ///         rewards (rewards capped by the available rewards pool,
    ///         exactly like unstake) are deposited in the user's escrow
    ///         case, returnable on a successful appeal. Whole unclaimed
    ///         staking points (position accrual + parked points) are
    ///         snapshotted into the case as points. Only
    ///         platform-custodied SOUL is affected; SOUL in the user's
    ///         external wallet cannot be seized. Reverts if no escrow is
    ///         configured. Returns exact principal/rewards amounts.
    function confiscate(address user, string calldata reason)
        external
        onlyOwner
        nonReentrant
        returns (uint256 principal, uint256 rewards)
    {
        if (user == address(0)) revert ZeroAddress();
        if (escrow == address(0)) revert EscrowNotSet();
        uint256 pool = rewardsPoolBalance();
        uint256 pointsSeized = unclaimedStakingPoints[user];
        Position[] storage positions = _positions[user];
        for (uint256 i = 0; i < positions.length; i++) {
            Position storage p = positions[i];
            if (!p.active) continue;
            principal += p.amount;
            rewards += _pendingRewards(p);
            pointsSeized += _accruedPointsScaled(p) / POINTS_SCALE;
            p.active = false;
            p.amount = 0;
            p.pointsAccruedScaled = 0;
        }
        if (rewards > pool) rewards = pool;
        uint256 parkedPoints = unclaimedStakingPoints[user];
        unclaimedStakingPoints[user] = 0;
        totalStaked -= principal;
        totalConfiscated += principal + rewards;
        uint256 total = principal + rewards;
        emit StakingConfiscated(user, principal, rewards, parkedPoints, reason, msg.sender);
        if (total > 0 || pointsSeized > 0) {
            if (total > 0) soulToken.forceApprove(escrow, total);
            IConfiscationEscrow(escrow).openCase(user, reason, pointsSeized, address(soulToken), total);
            if (total > 0) soulToken.forceApprove(escrow, 0);
        }
    }

}
