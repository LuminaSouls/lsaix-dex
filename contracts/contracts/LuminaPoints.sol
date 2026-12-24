// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IModeration} from "./interfaces/IModeration.sol";
import {IConfiscationEscrow} from "./interfaces/IConfiscationEscrow.sol";

/// @title LuminaPoints
/// @notice Non-transferable loyalty points for the LuminaSouls DEX (Robinhood Chain testnet
///         testnet). There are deliberately NO transfer/approve functions:
///         points can only be earned, never moved or spent on-chain.
///
///         Earning paths:
///         - Trading: authorized reporters (the router) call `reportTrade`
///           with tUSDC-denominated volume (6-decimal units). Every crossed
///           `volumeThreshold` (default 10,000 tUSDC) of lifetime cumulative
///           volume awards `pointsPerThreshold` (default 10) points.
///         - Social: a user submits their X handle once; the owner verifies
///           the follow off-chain and approves for `socialPoints` (default
///           50). Handles are unique case-insensitively.
///         - Discord: independently, a user joins the official Discord and
///           submits their Discord username/ID once; the owner verifies
///           membership off-chain and approves for `discordPoints`
///           (default 50). Identifiers are unique case-insensitively.
///         - Promo codes: the owner creates codes by hash; users redeem the
///           plaintext code for points, subject to a redemption cap/expiry.
///         - Minters (staking, daily check-in) and the owner can award points
///           directly via `awardPoints`.
///
///         Canonical `reason` strings: "trade", "social", "discord", "staking",
///         "promo", "checkin", "admin".
///
///         Moderation/confiscation: banned users (see Moderation) cannot
///         redeem codes, submit social claims or earn volume points. The
///         owner can `confiscatePoints` (zero a balance, with reason/event).
///         `tryRedeemCode` is the non-reverting redemption path that records
///         invalid attempts and auto-flags brute force at 10 attempts.
///         Promo codes are bearer instruments: the plaintext appears in
///         calldata, so use high-entropy codes (>= 128 bits) and tight
///         maxRedemptions; anyone who sees a code can redeem it first.
///
///         Pause semantics: pausing blocks the user-facing earning paths
///         (promo redemption and social-claim submission/approval). It does
///         NOT block `reportTrade` / `awardPoints`, which are restricted to
///         owner-authorized reporters/minters (revoke those roles instead) —
///         this guarantees a pause can never trap staking principal or break
///         swaps. Owner starts as the project deployer
///         (0xb8f3e17e51ba0fe1fe927a1a0c3f11000cc271f6); move to a multisig
///         before any mainnet use.
contract LuminaPoints is Ownable, Pausable, ReentrancyGuard {
    error ZeroAddress();
    error ZeroAmount();
    error NotReporter();
    error NotMinter();
    error InvalidRates();
    error EmptyHandle();
    error HandleTooLong();
    error ClaimAlreadyExists();
    error HandleTaken();
    error NoPendingClaim();
    error CodeAlreadyExists();
    error CodeNotFound();
    error CodeInactive();
    error CodeExpired();
    error CodeExhausted();
    error CodeAlreadyRedeemed();
    error InvalidCodeConfig();
    error Banned();
    error EscrowNotSet();
    error NotEscrow();

    event PointsAwarded(address indexed user, uint256 amount, string reason);
    event TradeReported(address indexed user, uint256 volumeUsdc, uint256 cumulativeVolume);
    event ReporterUpdated(address indexed reporter, bool allowed);
    event MinterUpdated(address indexed minter, bool allowed);
    event VolumeRatesUpdated(uint256 volumeThreshold, uint256 pointsPerThreshold);
    event SocialPointsUpdated(uint256 socialPoints);
    event SocialClaimSubmitted(address indexed user, string handle);
    event SocialClaimApproved(address indexed user, uint256 points);
    event SocialClaimRejected(address indexed user);
    event DiscordPointsUpdated(uint256 discordPoints);
    event DiscordClaimSubmitted(address indexed user, string discordId);
    event DiscordClaimApproved(address indexed user, uint256 points);
    event DiscordClaimRejected(address indexed user);
    event CodeCreated(bytes32 indexed codeHash, uint256 points, uint256 maxRedemptions, uint256 expiry);
    event CodeDeactivated(bytes32 indexed codeHash);
    event CodeRedeemed(address indexed user, bytes32 indexed codeHash, uint256 points);
    event PointsConfiscated(address indexed user, uint256 amount, string reason, address indexed actor);
    event InvalidCodeAttempt(address indexed user, bytes32 indexed codeHash, uint256 attempts);
    event ModerationUpdated(address indexed moderation);
    event EscrowUpdated(address indexed escrow);
    event PointsRestored(address indexed user, uint256 amount);

    uint8 public constant SOCIAL_NONE = 0;
    uint8 public constant SOCIAL_PENDING = 1;
    uint8 public constant SOCIAL_APPROVED = 2;

    /// @notice Point balances. Non-transferable by design.
    mapping(address => uint256) public points;
    uint256 public totalPointsIssued;

    /// @notice Every address that ever earned/restored points, for on-chain
    ///         leaderboard snapshot enumeration (balances via `points`).
    ///         Holders are never removed (confiscation zeroes the balance
    ///         but keeps the holder listed). Off-chain ranking from events
    ///         is exact: balance = sum(PointsAwarded) - sum(PointsConfiscated)
    ///         + sum(PointsRestored) per user.
    address[] private _pointsHolders;
    mapping(address => bool) private _isPointsHolder;

    function pointsHolderCount() external view returns (uint256) {
        return _pointsHolders.length;
    }

    function pointsHolders() external view returns (address[] memory) {
        return _pointsHolders;
    }

    function pointsHolderAt(uint256 index) external view returns (address) {
        return _pointsHolders[index];
    }

    function isPointsHolder(address user) external view returns (bool) {
        return _isPointsHolder[user];
    }

    function _trackHolder(address user) internal {
        if (!_isPointsHolder[user]) {
            _isPointsHolder[user] = true;
            _pointsHolders.push(user);
        }
    }

    /// @notice Lifetime reported trading volume per user, tUSDC 6-dec units.
    mapping(address => uint256) public cumulativeVolume;
    uint256 public totalVolume;

    /// @notice Volume (tUSDC 6-dec units) per points award; default 10,000.
    uint256 public volumeThreshold = 10_000e6;
    /// @notice Points awarded per crossed threshold; default 10.
    uint256 public pointsPerThreshold = 10;

    mapping(address => bool) public isReporter;
    mapping(address => bool) public isMinter;

    // ------------------------------------------------------------------
    // Social claims
    // ------------------------------------------------------------------

    uint256 public socialPoints = 50;
    mapping(address => uint8) private _socialState;
    mapping(address => string) private _socialHandle;
    /// @dev keccak256(lowercase handle) => claimant (pending or approved).
    mapping(bytes32 => address) private _handleOwner;
    address[] private _pendingSocialClaims;
    /// @dev index+1 into _pendingSocialClaims, 0 = not pending.
    mapping(address => uint256) private _pendingIndex;

    // Discord join claims: fully independent of the X social claim, so a
    // user can earn both. Same state codes (SOCIAL_NONE/PENDING/APPROVED).
    uint256 public discordPoints = 50;
    mapping(address => uint8) private _discordState;
    mapping(address => string) private _discordId;
    /// @dev keccak256(lowercase discord id) => claimant (pending/approved).
    mapping(bytes32 => address) private _discordIdOwner;
    address[] private _pendingDiscordClaims;
    mapping(address => uint256) private _pendingDiscordIndex;

    // ------------------------------------------------------------------
    // Promo codes
    // ------------------------------------------------------------------

    struct PromoCode {
        uint256 points;
        uint256 maxRedemptions;
        uint256 redeemedCount;
        uint256 expiry; // unix seconds, 0 = never expires
        bool active;
        bool exists;
    }

    mapping(bytes32 => PromoCode) private _codes;
    mapping(bytes32 => mapping(address => bool)) private _redeemed;
    bytes32[] private _codeHashes;
    uint256 public totalCodesCreated;
    uint256 public totalCodeRedemptions;

    /// @notice Moderation registry (0 = enforcement disabled). Banned users
    ///         cannot redeem promo codes, submit social claims, or earn
    ///         trade-volume points (reportTrade silently skips them).
    address public moderation;

    /// @notice Gross lifetime points balance confiscated by the owner (see
    ///         `confiscatePoints`); not reduced by appeal restores.
    ///         `totalPointsIssued` is not reduced either.
    uint256 public confiscatedPointsTotal;

    /// @notice Failed promo-code attempts recorded via `tryRedeemCode`
    ///         (the reverting `redeemCode` cannot record attempts: a revert
    ///         rolls back the counter). At >= FLAG_ATTEMPT_THRESHOLD the
    ///         user is flagged in Moderation (this contract must be an
    ///         authorized flagger; flagging failure never breaks redemption).
    mapping(address => uint256) public invalidCodeAttempts;
    uint256 public constant FLAG_ATTEMPT_THRESHOLD = 10;

    constructor(address owner_) Ownable(owner_) {}

    function setModeration(address moderation_) external onlyOwner {
        moderation = moderation_;
        emit ModerationUpdated(moderation_);
    }

    /// @notice Confiscation escrow receiving confiscated point snapshots.
    ///         Confiscation reverts while unset (assets must never go
    ///         straight to the project wallet without an appeal window).
    address public escrow;

    function setEscrow(address escrow_) external onlyOwner {
        escrow = escrow_;
        emit EscrowUpdated(escrow_);
    }

    /// @notice Restore confiscated points after a successful appeal.
    ///         Escrow only; restores the exact seized amount.
    function restorePoints(address user, uint256 amount) external {
        if (msg.sender != escrow) revert NotEscrow();
        if (user == address(0)) revert ZeroAddress();
        _trackHolder(user);
        points[user] += amount;
        // confiscatedPointsTotal is a gross lifetime counter and is not
        // reduced by restores (a case may also restore staking points that
        // were never part of a points balance).
        emit PointsRestored(user, amount);
    }

    function _isBanned(address user) internal view returns (bool) {
        address m = moderation;
        return m != address(0) && IModeration(m).isBanned(user);
    }

    function _checkNotBanned() internal view {
        if (_isBanned(msg.sender)) revert Banned();
    }

    /// @notice Confiscate a user's entire points balance (owner only, e.g.
    ///         after banning for abuse) into the ConfiscationEscrow: the
    ///         balance is zeroed and the exact amount is snapshotted in the
    ///         user's escrow case, restorable on a successful appeal.
    ///         Cumulative volume, social state and promo-redemption flags
    ///         are kept, so the same code/handle cannot be re-earned.
    ///         Reverts if no escrow is configured. A zero balance opens no
    ///         case and returns 0.
    function confiscatePoints(address user, string calldata reason) external onlyOwner returns (uint256 amount) {
        if (user == address(0)) revert ZeroAddress();
        amount = points[user];
        if (amount == 0) {
            emit PointsConfiscated(user, 0, reason, msg.sender);
            return 0;
        }
        if (escrow == address(0)) revert EscrowNotSet();
        points[user] = 0;
        confiscatedPointsTotal += amount;
        emit PointsConfiscated(user, amount, reason, msg.sender);
        IConfiscationEscrow(escrow).openCase(user, reason, amount, address(0), 0);
    }

    // ------------------------------------------------------------------
    // Roles & config (owner)
    // ------------------------------------------------------------------

    function setReporter(address reporter, bool allowed) external onlyOwner {
        if (reporter == address(0)) revert ZeroAddress();
        isReporter[reporter] = allowed;
        emit ReporterUpdated(reporter, allowed);
    }

    function setMinter(address minter, bool allowed) external onlyOwner {
        if (minter == address(0)) revert ZeroAddress();
        isMinter[minter] = allowed;
        emit MinterUpdated(minter, allowed);
    }

    /// @notice Update trading-points rates. Applies prospectively to the
    ///         crossing computation, which compares lifetime cumulative
    ///         volume against the CURRENT threshold — lowering the threshold
    ///         can therefore award points for past volume on the next trade.
    ///         Change with care.
    function setVolumeRates(uint256 threshold, uint256 pointsPer) external onlyOwner {
        if (threshold == 0 || pointsPer == 0) revert InvalidRates();
        volumeThreshold = threshold;
        pointsPerThreshold = pointsPer;
        emit VolumeRatesUpdated(threshold, pointsPer);
    }

    function setSocialPoints(uint256 points_) external onlyOwner {
        socialPoints = points_;
        emit SocialPointsUpdated(points_);
    }

    function setDiscordPoints(uint256 points_) external onlyOwner {
        discordPoints = points_;
        emit DiscordPointsUpdated(points_);
    }

    function pause() external onlyOwner {
        _pause();
    }

    function unpause() external onlyOwner {
        _unpause();
    }

    // ------------------------------------------------------------------
    // Awarding
    // ------------------------------------------------------------------

    function _award(address user, uint256 amount, string memory reason) internal {
        _trackHolder(user);
        points[user] += amount;
        totalPointsIssued += amount;
        emit PointsAwarded(user, amount, reason);
    }

    /// @notice Award points directly. Owner or authorized minter only
    ///         (staking / daily check-in contracts are minters).
    function awardPoints(address user, uint256 amount, string calldata reason) external {
        if (msg.sender != owner() && !isMinter[msg.sender]) revert NotMinter();
        if (user == address(0)) revert ZeroAddress();
        if (amount == 0) revert ZeroAmount();
        _award(user, amount, reason);
    }

    /// @notice Report a user's trade volume (tUSDC 6-dec units). Reporter
    ///         only (the router). Awards `pointsPerThreshold` for every
    ///         `volumeThreshold` boundary crossed by lifetime volume, so
    ///         partial progress carries over between trades.
    function reportTrade(address user, uint256 volumeUsdc) external {
        if (!isReporter[msg.sender]) revert NotReporter();
        if (user == address(0)) revert ZeroAddress();
        if (volumeUsdc == 0) revert ZeroAmount();
        if (_isBanned(user)) return; // banned users earn no volume points

        uint256 before = cumulativeVolume[user];
        uint256 after_ = before + volumeUsdc;
        cumulativeVolume[user] = after_;
        totalVolume += volumeUsdc;
        emit TradeReported(user, volumeUsdc, after_);

        uint256 crossed = after_ / volumeThreshold - before / volumeThreshold;
        if (crossed > 0) {
            _award(user, crossed * pointsPerThreshold, "trade");
        }
    }

    // ------------------------------------------------------------------
    // Social claims
    // ------------------------------------------------------------------

    /// @notice 0 = none, 1 = pending, 2 = approved.
    function socialClaimState(address user) external view returns (uint8) {
        return _socialState[user];
    }

    /// @notice The handle the user submitted (empty if none / rejected).
    function socialHandle(address user) external view returns (string memory) {
        return _socialHandle[user];
    }

    /// @notice All addresses with a pending social claim (admin review list).
    function pendingSocialClaims() external view returns (address[] memory) {
        return _pendingSocialClaims;
    }

    function _lowercaseHash(string memory handle) internal pure returns (bytes32) {
        bytes memory b = bytes(handle);
        bytes memory lower = new bytes(b.length);
        for (uint256 i = 0; i < b.length; i++) {
            bytes1 c = b[i];
            // ASCII A-Z -> a-z; all other bytes unchanged.
            lower[i] = (c >= 0x41 && c <= 0x5A) ? bytes1(uint8(c) + 32) : c;
        }
        return keccak256(lower);
    }

    /// @notice Submit an X handle for the follow reward. One claim per
    ///         address ever (pending or approved); a handle can be claimed
    ///         by only one address, compared case-insensitively. The owner
    ///         verifies the follow off-chain, then approves or rejects.
    function submitSocialClaim(string calldata handle) external whenNotPaused {
        _checkNotBanned();
        uint256 len = bytes(handle).length;
        if (len == 0) revert EmptyHandle();
        if (len > 64) revert HandleTooLong();
        if (_socialState[msg.sender] != SOCIAL_NONE) revert ClaimAlreadyExists();
        bytes32 handleHash = _lowercaseHash(handle);
        if (_handleOwner[handleHash] != address(0)) revert HandleTaken();

        _socialState[msg.sender] = SOCIAL_PENDING;
        _socialHandle[msg.sender] = handle;
        _handleOwner[handleHash] = msg.sender;
        _pendingSocialClaims.push(msg.sender);
        _pendingIndex[msg.sender] = _pendingSocialClaims.length; // index + 1
        emit SocialClaimSubmitted(msg.sender, handle);
    }

    function _removePending(address user) internal {
        uint256 idxPlusOne = _pendingIndex[user];
        if (idxPlusOne == 0) return;
        uint256 idx = idxPlusOne - 1;
        uint256 lastIdx = _pendingSocialClaims.length - 1;
        if (idx != lastIdx) {
            address moved = _pendingSocialClaims[lastIdx];
            _pendingSocialClaims[idx] = moved;
            _pendingIndex[moved] = idx + 1;
        }
        _pendingSocialClaims.pop();
        delete _pendingIndex[user];
    }

    /// @notice Approve a pending claim and award `socialPoints` (once).
    function approveSocialClaim(address user) external onlyOwner whenNotPaused {
        if (_socialState[user] != SOCIAL_PENDING) revert NoPendingClaim();
        _socialState[user] = SOCIAL_APPROVED;
        _removePending(user);
        emit SocialClaimApproved(user, socialPoints);
        if (socialPoints > 0) _award(user, socialPoints, "social");
    }

    /// @notice Reject a pending claim: frees the handle for anyone and lets
    ///         the user submit again.
    function rejectSocialClaim(address user) external onlyOwner {
        if (_socialState[user] != SOCIAL_PENDING) revert NoPendingClaim();
        bytes32 handleHash = _lowercaseHash(_socialHandle[user]);
        delete _handleOwner[handleHash];
        delete _socialHandle[user];
        _socialState[user] = SOCIAL_NONE;
        _removePending(user);
        emit SocialClaimRejected(user);
    }

    // ------------------------------------------------------------------
    // Discord join claims
    // ------------------------------------------------------------------

    /// @notice 0 = none, 1 = pending, 2 = approved.
    function discordClaimState(address user) external view returns (uint8) {
        return _discordState[user];
    }

    /// @notice The Discord username/ID submitted (empty if none/rejected).
    function discordId(address user) external view returns (string memory) {
        return _discordId[user];
    }

    /// @notice All addresses with a pending Discord claim (admin review).
    function pendingDiscordClaims() external view returns (address[] memory) {
        return _pendingDiscordClaims;
    }

    /// @notice Submit a Discord username/ID for the join reward after
    ///         joining the official server. One claim per address ever
    ///         (pending or approved); an identifier can be claimed by only
    ///         one address, compared case-insensitively. The owner
    ///         verifies server membership off-chain, then approves/rejects.
    ///         Independent of the X social claim.
    function submitDiscordClaim(string calldata discordId_) external whenNotPaused {
        _checkNotBanned();
        uint256 len = bytes(discordId_).length;
        if (len == 0) revert EmptyHandle();
        if (len > 64) revert HandleTooLong();
        if (_discordState[msg.sender] != SOCIAL_NONE) revert ClaimAlreadyExists();
        bytes32 idHash = _lowercaseHash(discordId_);
        if (_discordIdOwner[idHash] != address(0)) revert HandleTaken();

        _discordState[msg.sender] = SOCIAL_PENDING;
        _discordId[msg.sender] = discordId_;
        _discordIdOwner[idHash] = msg.sender;
        _pendingDiscordClaims.push(msg.sender);
        _pendingDiscordIndex[msg.sender] = _pendingDiscordClaims.length;
        emit DiscordClaimSubmitted(msg.sender, discordId_);
    }

    function _removePendingDiscord(address user) internal {
        uint256 idxPlusOne = _pendingDiscordIndex[user];
        if (idxPlusOne == 0) return;
        uint256 idx = idxPlusOne - 1;
        uint256 lastIdx = _pendingDiscordClaims.length - 1;
        if (idx != lastIdx) {
            address moved = _pendingDiscordClaims[lastIdx];
            _pendingDiscordClaims[idx] = moved;
            _pendingDiscordIndex[moved] = idx + 1;
        }
        _pendingDiscordClaims.pop();
        delete _pendingDiscordIndex[user];
    }

    /// @notice Approve a pending Discord claim, award `discordPoints` once.
    function approveDiscordClaim(address user) external onlyOwner whenNotPaused {
        if (_discordState[user] != SOCIAL_PENDING) revert NoPendingClaim();
        _discordState[user] = SOCIAL_APPROVED;
        _removePendingDiscord(user);
        emit DiscordClaimApproved(user, discordPoints);
        if (discordPoints > 0) _award(user, discordPoints, "discord");
    }

    /// @notice Reject a pending Discord claim: frees the identifier for
    ///         anyone and lets the user submit again.
    function rejectDiscordClaim(address user) external onlyOwner {
        if (_discordState[user] != SOCIAL_PENDING) revert NoPendingClaim();
        bytes32 idHash = _lowercaseHash(_discordId[user]);
        delete _discordIdOwner[idHash];
        delete _discordId[user];
        _discordState[user] = SOCIAL_NONE;
        _removePendingDiscord(user);
        emit DiscordClaimRejected(user);
    }

    // ------------------------------------------------------------------
    // Promo codes
    // ------------------------------------------------------------------

    /// @notice Create a promo code. Only the hash is stored:
    ///         `codeHash = keccak256(bytes(code))`, computed off-chain by
    ///         the admin app. `expiry` is a unix timestamp, 0 = no expiry.
    ///         A hash that already exists (even deactivated) cannot be
    ///         recreated — issue a fresh code instead.
    function createCode(bytes32 codeHash, uint256 points_, uint256 maxRedemptions, uint256 expiry)
        external
        onlyOwner
    {
        if (points_ == 0 || maxRedemptions == 0) revert InvalidCodeConfig();
        if (expiry != 0 && expiry <= block.timestamp) revert InvalidCodeConfig();
        if (_codes[codeHash].exists) revert CodeAlreadyExists();
        _codes[codeHash] = PromoCode({
            points: points_,
            maxRedemptions: maxRedemptions,
            redeemedCount: 0,
            expiry: expiry,
            active: true,
            exists: true
        });
        _codeHashes.push(codeHash);
        totalCodesCreated += 1;
        emit CodeCreated(codeHash, points_, maxRedemptions, expiry);
    }

    function deactivateCode(bytes32 codeHash) external onlyOwner {
        if (!_codes[codeHash].exists) revert CodeNotFound();
        _codes[codeHash].active = false;
        emit CodeDeactivated(codeHash);
    }

    /// @notice Redeem a plaintext promo code for points. One redemption per
    ///         address per code. A code is valid while
    ///         `block.timestamp <= expiry` (or forever when expiry is 0).
    function redeemCode(string calldata code) external whenNotPaused nonReentrant {
        _checkNotBanned();
        bytes32 codeHash = keccak256(bytes(code));
        PromoCode storage promo = _codes[codeHash];
        if (!promo.exists) revert CodeNotFound();
        if (!promo.active) revert CodeInactive();
        if (promo.expiry != 0 && block.timestamp > promo.expiry) revert CodeExpired();
        if (_redeemed[codeHash][msg.sender]) revert CodeAlreadyRedeemed();
        if (promo.redeemedCount >= promo.maxRedemptions) revert CodeExhausted();

        _redeemed[codeHash][msg.sender] = true;
        promo.redeemedCount += 1;
        totalCodeRedemptions += 1;
        emit CodeRedeemed(msg.sender, codeHash, promo.points);
        _award(msg.sender, promo.points, "promo");
    }

    /// @notice Non-reverting promo redemption for the app: returns true on
    ///         success, false on any failure (unknown/inactive/expired/
    ///         exhausted/already-redeemed code, paused, or banned).
    ///         Failures caused by an invalid code increment
    ///         `invalidCodeAttempts` and, at >= FLAG_ATTEMPT_THRESHOLD,
    ///         flag the user in Moderation for admin review (auto-ban if
    ///         enabled there). Paused/banned failures are not counted as
    ///         abuse attempts. Prefer this over `redeemCode` in user-facing
    ///         apps so brute-force attempts are recorded; `redeemCode`
    ///         keeps its reverting behavior for compatibility.
    function tryRedeemCode(string calldata code) external nonReentrant returns (bool success) {
        if (paused() || _isBanned(msg.sender)) return false;
        bytes32 codeHash = keccak256(bytes(code));
        PromoCode storage promo = _codes[codeHash];
        bool valid = promo.exists && promo.active && (promo.expiry == 0 || block.timestamp <= promo.expiry)
            && !_redeemed[codeHash][msg.sender] && promo.redeemedCount < promo.maxRedemptions;
        if (!valid) {
            uint256 attempts = invalidCodeAttempts[msg.sender] + 1;
            invalidCodeAttempts[msg.sender] = attempts;
            emit InvalidCodeAttempt(msg.sender, codeHash, attempts);
            if (attempts >= FLAG_ATTEMPT_THRESHOLD && moderation != address(0)) {
                try IModeration(moderation).flag(msg.sender, "promo code brute force") {} catch {}
            }
            return false;
        }
        _redeemed[codeHash][msg.sender] = true;
        promo.redeemedCount += 1;
        totalCodeRedemptions += 1;
        emit CodeRedeemed(msg.sender, codeHash, promo.points);
        _award(msg.sender, promo.points, "promo");
        return true;
    }

    function getCode(bytes32 codeHash)
        external
        view
        returns (
            uint256 points_,
            uint256 maxRedemptions,
            uint256 redeemedCount,
            uint256 expiry,
            bool active,
            bool exists
        )
    {
        PromoCode storage promo = _codes[codeHash];
        return (promo.points, promo.maxRedemptions, promo.redeemedCount, promo.expiry, promo.active, promo.exists);
    }

    function hasRedeemed(bytes32 codeHash, address user) external view returns (bool) {
        return _redeemed[codeHash][user];
    }

    /// @notice All code hashes ever created (admin list).
    function codeHashes() external view returns (bytes32[] memory) {
        return _codeHashes;
    }

    function codeCount() external view returns (uint256) {
        return _codeHashes.length;
    }

    function codeHashAt(uint256 index) external view returns (bytes32) {
        return _codeHashes[index];
    }
}
