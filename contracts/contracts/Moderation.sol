// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

/// @title Moderation
/// @notice Platform moderation registry for the LuminaSouls DEX (Robinhood Chain testnet
///         testnet): owner-issued warnings and bans, plus abuse flags raised
///         by authorized flagger contracts (LuminaPoints on promo-code brute
///         force, Faucet on claim spam) or the owner.
///
///         Status lifecycle: None (0) -> Warned (1) -> Banned (2).
///         - `warn` increments the warning count; a warned user is NOT
///           blocked anywhere (warning only). Warning a banned user keeps
///           the ban and still increments the count.
///         - `ban` blocks the user in every wired platform contract (router
///           swaps/add-liquidity, staking stake/claims, launchpad
///           contribute/claim/create, token creation, faucet, check-in,
///           promo redemption, social submission, trade-volume points).
///           Exit paths stay open by design: removeLiquidity, matured
///           unstake of principal (rewards forfeited), presale ETH refund.
///         - `unban` restores access; status falls back to Warned if the
///           user still has warnings, otherwise None. Warning/flag history
///           is kept until explicitly cleared.
///         - `clearWarnings` zeroes the warning count (a ban, if any, is
///           unaffected).
///
///         Flags: `flag` (owner or authorized flagger) marks a user flagged
///         and increments their flag count. Flagging alone does not block
///         anything; it is a review queue for the admin (`flaggedList`).
///         `clearFlag` (owner) removes the flag and resets the flag count.
///         Optional auto-ban: when `autoBanEnabled` is on (default OFF) and
///         a user's flag count reaches `autoBanThreshold`, `flag` bans them
///         automatically in the same transaction.
///
///         Moderation can only affect assets/actions inside platform
///         contracts. It cannot seize tokens in a user's external wallet;
///         confiscation of platform-custodied assets lives in
///         LuminaPoints.confiscatePoints, LuminaStaking.confiscate and
///         Launchpad.confiscatePresale (all owner-only, with reason+event).
///
///         Owner starts as the project deployer
///         (0xb8f3e17e51ba0fe1fe927a1a0c3f11000cc271f6); move to a multisig
///         before any mainnet use. A compromised owner key can ban anyone
///         and confiscate custodied assets — key security is critical.
contract Moderation is Ownable {
    error ZeroAddress();
    error NotFlagger();
    error NotUnbanner();
    error InvalidThreshold();

    enum Status {
        None,
        Warned,
        Banned
    }

    event Warned(address indexed user, uint256 warningCount, string reason, address indexed actor, uint256 timestamp);
    event Banned(address indexed user, string reason, address indexed actor, uint256 timestamp);
    event Unbanned(address indexed user, string reason, address indexed actor, uint256 timestamp);
    event WarningsCleared(address indexed user, address indexed actor, uint256 timestamp);
    event Flagged(address indexed user, uint256 flagCount, string reason, address indexed actor, uint256 timestamp);
    event FlagCleared(address indexed user, address indexed actor, uint256 timestamp);
    event FlaggerUpdated(address indexed flagger, bool allowed);
    event UnbannerUpdated(address indexed unbanner, bool allowed);
    event AutoBanUpdated(bool enabled, uint256 threshold);

    struct Record {
        Status status;
        uint256 warningCount;
        string lastReason; // last warn/ban/unban reason
        uint256 updatedAt;
        address actor; // who performed the last warn/ban/unban/clear
        bool flagged;
        uint256 flagCount;
        string lastFlagReason;
    }

    mapping(address => Record) private _records;
    mapping(address => bool) public isFlagger;
    /// @notice Contracts allowed to unban (the ConfiscationEscrow, when an
    ///         appeal is approved). Warn/ban remain owner-only.
    mapping(address => bool) public isUnbanner;

    address[] private _flaggedList;
    /// @dev index+1 into _flaggedList, 0 = not listed.
    mapping(address => uint256) private _flaggedIndex;

    bool public autoBanEnabled; // default false
    uint256 public autoBanThreshold; // flags needed to auto-ban (when enabled)

    constructor(address owner_) Ownable(owner_) {}

    // ------------------------------------------------------------------
    // Views (app interface)
    // ------------------------------------------------------------------

    /// @notice 0 = None, 1 = Warned, 2 = Banned.
    function statusOf(address user) external view returns (uint8) {
        return uint8(_records[user].status);
    }

    function isBanned(address user) external view returns (bool) {
        return _records[user].status == Status.Banned;
    }

    function warningCount(address user) external view returns (uint256) {
        return _records[user].warningCount;
    }

    function isFlagged(address user) external view returns (bool) {
        return _records[user].flagged;
    }

    function flagCount(address user) external view returns (uint256) {
        return _records[user].flagCount;
    }

    /// @notice Full moderation record for the admin UI.
    function getRecord(address user)
        external
        view
        returns (uint8 status, uint256 warnings, string memory lastReason, uint256 updatedAt, address actor)
    {
        Record storage r = _records[user];
        return (uint8(r.status), r.warningCount, r.lastReason, r.updatedAt, r.actor);
    }

    /// @notice Flag details for the admin review queue.
    function getFlagInfo(address user)
        external
        view
        returns (bool flagged, uint256 flags, string memory lastFlagReason)
    {
        Record storage r = _records[user];
        return (r.flagged, r.flagCount, r.lastFlagReason);
    }

    function flaggedCount() external view returns (uint256) {
        return _flaggedList.length;
    }

    function flaggedList() external view returns (address[] memory) {
        return _flaggedList;
    }

    function flaggedAt(uint256 index) external view returns (address) {
        return _flaggedList[index];
    }

    // ------------------------------------------------------------------
    // Owner moderation actions
    // ------------------------------------------------------------------

    function _touch(Record storage r, string calldata reason) internal {
        r.lastReason = reason;
        r.updatedAt = block.timestamp;
        r.actor = msg.sender;
    }

    /// @notice Warn a user (does not block anything). Increments the
    ///         warning count; status becomes Warned unless already Banned.
    function warn(address user, string calldata reason) external onlyOwner {
        if (user == address(0)) revert ZeroAddress();
        Record storage r = _records[user];
        r.warningCount += 1;
        if (r.status != Status.Banned) r.status = Status.Warned;
        _touch(r, reason);
        emit Warned(user, r.warningCount, reason, msg.sender, block.timestamp);
    }

    /// @notice Ban a user from all wired platform actions (see contract
    ///         docs for the exit paths that stay open).
    function ban(address user, string calldata reason) external onlyOwner {
        if (user == address(0)) revert ZeroAddress();
        Record storage r = _records[user];
        r.status = Status.Banned;
        _touch(r, reason);
        emit Banned(user, reason, msg.sender, block.timestamp);
    }

    /// @notice Lift a ban. Status falls back to Warned if warnings remain,
    ///         otherwise None. History (warnings/flags) is preserved.
    function setUnbanner(address unbanner, bool allowed) external onlyOwner {
        if (unbanner == address(0)) revert ZeroAddress();
        isUnbanner[unbanner] = allowed;
        emit UnbannerUpdated(unbanner, allowed);
    }

    /// @notice Lift a ban (owner, or an authorized unbanner such as the
    ///         ConfiscationEscrow after an approved appeal).
    function unban(address user, string calldata reason) external {
        if (msg.sender != owner() && !isUnbanner[msg.sender]) revert NotUnbanner();
        if (user == address(0)) revert ZeroAddress();
        Record storage r = _records[user];
        if (r.status == Status.Banned) {
            r.status = r.warningCount > 0 ? Status.Warned : Status.None;
        }
        _touch(r, reason);
        emit Unbanned(user, reason, msg.sender, block.timestamp);
    }

    /// @notice Zero the warning count. Does not lift a ban; a Warned user
    ///         returns to None.
    function clearWarnings(address user) external onlyOwner {
        if (user == address(0)) revert ZeroAddress();
        Record storage r = _records[user];
        r.warningCount = 0;
        if (r.status == Status.Warned) r.status = Status.None;
        r.updatedAt = block.timestamp;
        r.actor = msg.sender;
        emit WarningsCleared(user, msg.sender, block.timestamp);
    }

    // ------------------------------------------------------------------
    // Flags / auto-ban
    // ------------------------------------------------------------------

    function setFlagger(address flagger, bool allowed) external onlyOwner {
        if (flagger == address(0)) revert ZeroAddress();
        isFlagger[flagger] = allowed;
        emit FlaggerUpdated(flagger, allowed);
    }

    /// @notice Configure auto-ban on flag threshold. Default: disabled.
    ///         Enabling requires a non-zero threshold.
    function setAutoBan(bool enabled, uint256 threshold) external onlyOwner {
        if (enabled && threshold == 0) revert InvalidThreshold();
        autoBanEnabled = enabled;
        autoBanThreshold = threshold;
        emit AutoBanUpdated(enabled, threshold);
    }

    /// @notice Flag a user for admin review (owner or authorized flagger
    ///         contract). Increments the flag count; auto-bans in the same
    ///         transaction if auto-ban is enabled and the threshold is met.
    function flag(address user, string calldata reason) external {
        if (msg.sender != owner() && !isFlagger[msg.sender]) revert NotFlagger();
        if (user == address(0)) revert ZeroAddress();
        Record storage r = _records[user];
        if (!r.flagged) {
            r.flagged = true;
            _flaggedList.push(user);
            _flaggedIndex[user] = _flaggedList.length; // index + 1
        }
        r.flagCount += 1;
        r.lastFlagReason = reason;
        emit Flagged(user, r.flagCount, reason, msg.sender, block.timestamp);

        if (autoBanEnabled && r.flagCount >= autoBanThreshold && r.status != Status.Banned) {
            r.status = Status.Banned;
            r.lastReason = "auto-ban: flag threshold reached";
            r.updatedAt = block.timestamp;
            r.actor = msg.sender;
            emit Banned(user, r.lastReason, msg.sender, block.timestamp);
        }
    }

    /// @notice Clear a user's flag and reset their flag count (owner only).
    function clearFlag(address user) external onlyOwner {
        if (user == address(0)) revert ZeroAddress();
        Record storage r = _records[user];
        uint256 idxPlusOne = _flaggedIndex[user];
        if (idxPlusOne != 0) {
            uint256 idx = idxPlusOne - 1;
            uint256 lastIdx = _flaggedList.length - 1;
            if (idx != lastIdx) {
                address moved = _flaggedList[lastIdx];
                _flaggedList[idx] = moved;
                _flaggedIndex[moved] = idx + 1;
            }
            _flaggedList.pop();
            delete _flaggedIndex[user];
        }
        r.flagged = false;
        r.flagCount = 0;
        r.lastFlagReason = "";
        emit FlagCleared(user, msg.sender, block.timestamp);
    }
}
