// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IModeration} from "./interfaces/IModeration.sol";

/// @dev Minimal views of the wired platform contracts (full surfaces live in
///      LuminaPoints / DailyCheckIn / LuminaStaking / Launchpad).
interface IBadgePoints {
    function points(address user) external view returns (uint256);
    function cumulativeVolume(address user) external view returns (uint256);
}

interface IBadgeCheckIn {
    function totalCheckIns(address user) external view returns (uint256);
    function currentStreak(address user) external view returns (uint256);
}

interface IBadgeStaking {
    function totalStakedOf(address user) external view returns (uint256);
}

interface IBadgeLaunchpad {
    function presaleCount() external view returns (uint256);
    function contributionOf(uint256 id, address user) external view returns (uint256);
}

/// @dev ERC1155 receiver hook (EIP-1155), checked when minting to a contract.
interface IBadgeReceiver {
    function onERC1155Received(address operator, address from, uint256 id, uint256 value, bytes calldata data)
        external
        returns (bytes4);
}

/// @title LuminaBadges
/// @notice Mintable achievement badges for the LuminaSouls DEX (Robinhood Chain testnet
///         testnet): soulbound ERC1155, one per wallet per badge, minted
///         only through `claim` once the badge's condition is met.
///
///         Badge ids are 1-based (id 0 never exists); enumerate
///         1..`badgeCount()` and read `getBadge(id)` / `uri(id)` (the
///         badge's `imageURI`; name/description live in `getBadge`).
///
///         Conditions (`ConditionType`, threshold semantics):
///         - 0 PointsReached:        LuminaPoints.points(user) >= threshold
///         - 1 StreakDays:           DailyCheckIn.currentStreak(user)
///                                   >= threshold. This is the LIVE streak:
///                                   it decays to 0 after a missed day, so
///                                   the badge must be claimed while the
///                                   streak is alive.
///         - 2 TradeVolume:          LuminaPoints.cumulativeVolume(user)
///                                   >= threshold (tUSDC 6-dec units).
///         - 3 StakeAmount:          LuminaStaking.totalStakedOf(user)
///                                   >= threshold (SOUL wei, CURRENT active
///                                   principal — unstaking before claiming
///                                   loses eligibility).
///         - 4 PresaleParticipation: contributed to at least `threshold`
///                                   distinct Launchpad presales (threshold
///                                   0 counts as 1; a contribution still
///                                   counts after refund/claim). Checked
///                                   on-chain by scanning presales, so claim
///                                   gas grows with `presaleCount`; a
///                                   whitelisted user short-circuits the
///                                   scan. The owner whitelist is also the
///                                   fallback for off-chain cases.
///         - 5 LeaderboardRank:      whitelist only — rank is snapshotted
///                                   off-chain and the owner whitelists the
///                                   qualifying wallets (threshold records
///                                   the intended top-N, informational).
///         - 6 ManualWhitelist:      whitelist only (threshold ignored).
///         - 7 FirstCheckIn:         DailyCheckIn.totalCheckIns(user) >= 1
///                                   (threshold ignored).
///         The per-badge whitelist (`setWhitelist`) counts ONLY for types
///         4/5/6; it cannot bypass an on-chain condition of the other
///         types. If a needed platform contract is not wired (address 0),
///         its conditions are simply never met.
///
///         Claim price: `claim` is payable and requires EXACTLY
///         `claimPriceWei` (0 = free). The ETH is forwarded to `feeTo`
///         (the project wallet) in the same transaction; if `feeTo`
///         rejects it, the amount is parked in `pendingFees` instead of
///         reverting/trapping — anyone can later call `withdrawFees()` to
///         push the parked total to the (possibly updated) `feeTo`.
///
///         Soulbound: transfers and `setApprovalForAll` always revert
///         (`Soulbound`). The only mint path is `claim`; the owner can
///         `revokeBadge` (burn) a minted badge, which frees a supply slot
///         but does NOT reset the user's claimed flag — that wallet can
///         never re-claim the same badge. Editing a badge (including its
///         condition/threshold/price) never revokes already-minted badges.
///
///         Banned users (Moderation, when wired) cannot claim.
///
///         ERC1155 surface is implemented in-file (balanceOf/Batch, uri,
///         supportsInterface for ERC165/ERC1155/ERC1155MetadataURI,
///         TransferSingle on mint/burn, receiver-hook check on mint)
///         instead of inheriting OpenZeppelin's ERC1155: the installed
///         OZ 5.6 ERC1155 uses the Cancun `mcopy` opcode (via Arrays),
///         which this project's pre-Cancun compiler settings reject, and
///         the soulbound surface (no transfers/approvals ever) is small
///         enough to implement exactly. Owner starts
///         as the project deployer
///         (0xb8f3e17e51ba0fe1fe927a1a0c3f11000cc271f6); move to a multisig
///         before any mainnet use.
contract LuminaBadges is Ownable, ReentrancyGuard {
    error ZeroAddress();
    error InvalidBadge();
    error EmptyName();
    error InvalidWindow();
    error InvalidSupply();
    error BadgeInactive();
    error ClaimNotStarted();
    error ClaimEnded();
    error Banned();
    error AlreadyClaimed();
    error SupplyExhausted();
    error NotEligible();
    error IncorrectPayment(uint256 expected, uint256 actual);
    error Soulbound();
    error NoBadgeToRevoke();
    error NoFeesToWithdraw();
    error LengthMismatch();
    error InvalidReceiver(address receiver);
    error FeeTransferFailed();

    enum ConditionType {
        PointsReached, // 0
        StreakDays, // 1
        TradeVolume, // 2
        StakeAmount, // 3
        PresaleParticipation, // 4
        LeaderboardRank, // 5
        ManualWhitelist, // 6
        FirstCheckIn // 7
    }

    // ERC1155 events (TransferBatch/ApprovalForAll never fire: soulbound).
    event TransferSingle(address indexed operator, address indexed from, address indexed to, uint256 id, uint256 value);
    event TransferBatch(
        address indexed operator, address indexed from, address indexed to, uint256[] ids, uint256[] values
    );
    event ApprovalForAll(address indexed account, address indexed operator, bool approved);
    event URI(string value, uint256 indexed id);

    event BadgeCreated(
        uint256 indexed badgeId, string name, ConditionType conditionType, uint256 threshold, uint256 claimPriceWei
    );
    event BadgeUpdated(uint256 indexed badgeId);
    event BadgeClaimed(address indexed user, uint256 indexed badgeId, uint256 price);
    event BadgeRevoked(address indexed user, uint256 indexed badgeId);
    event WhitelistSet(uint256 indexed badgeId, address indexed user, bool allowed);
    event ConfigUpdated(
        address points, address checkIn, address staking, address launchpad, address moderation, address feeTo
    );
    event FeesParked(uint256 amount, uint256 pendingFees);
    event FeesWithdrawn(address indexed feeTo, uint256 amount);

    struct Badge {
        string name;
        string description;
        string imageURI;
        bytes32 metadataHash; // optional integrity hash of off-chain metadata, may be 0
        ConditionType conditionType;
        uint256 threshold;
        uint256 claimPriceWei;
        uint256 maxSupply; // 0 = unlimited
        uint256 minted; // current outstanding supply (revoke decrements)
        uint256 claimStart; // unix seconds, 0 = open from creation
        uint256 claimEnd; // unix seconds, 0 = no end; inclusive when set
        bool active;
    }

    /// @notice Wired platform contracts (0 = not wired; dependent
    ///         conditions are never met) and the claim-price recipient.
    address public pointsContract;
    address public checkInContract;
    address public stakingContract;
    address public launchpadContract;
    address public moderation;
    address public feeTo;

    /// @notice Claim ETH parked because `feeTo` rejected the forward;
    ///         push it out with `withdrawFees()`.
    uint256 public pendingFees;
    uint256 public totalClaimFeesCollected;

    Badge[] private _badges; // badge id = index + 1
    mapping(uint256 => mapping(address => bool)) private _claimed;
    mapping(uint256 => mapping(address => bool)) public whitelisted;
    mapping(uint256 => mapping(address => uint256)) private _balances; // badgeId => user => 0/1

    constructor(address owner_, address feeTo_) Ownable(owner_) {
        if (feeTo_ == address(0)) revert ZeroAddress();
        feeTo = feeTo_;
    }

    // ------------------------------------------------------------------
    // Config (owner)
    // ------------------------------------------------------------------

    /// @notice Wire the platform contracts + fee recipient. Any platform
    ///         address may be 0 to disable that condition source; `feeTo_`
    ///         must be non-zero.
    function setConfig(
        address points_,
        address checkIn_,
        address staking_,
        address launchpad_,
        address moderation_,
        address feeTo_
    ) external onlyOwner {
        if (feeTo_ == address(0)) revert ZeroAddress();
        pointsContract = points_;
        checkInContract = checkIn_;
        stakingContract = staking_;
        launchpadContract = launchpad_;
        moderation = moderation_;
        feeTo = feeTo_;
        emit ConfigUpdated(points_, checkIn_, staking_, launchpad_, moderation_, feeTo_);
    }

    function setFeeTo(address feeTo_) external onlyOwner {
        if (feeTo_ == address(0)) revert ZeroAddress();
        feeTo = feeTo_;
        emit ConfigUpdated(pointsContract, checkInContract, stakingContract, launchpadContract, moderation, feeTo_);
    }

    function setModeration(address moderation_) external onlyOwner {
        moderation = moderation_;
        emit ConfigUpdated(pointsContract, checkInContract, stakingContract, launchpadContract, moderation_, feeTo);
    }

    // ------------------------------------------------------------------
    // Badge admin (owner)
    // ------------------------------------------------------------------

    function _validateWindow(uint256 claimStart, uint256 claimEnd) internal pure {
        if (claimStart != 0 && claimEnd != 0 && claimEnd < claimStart) revert InvalidWindow();
    }

    /// @notice Create a badge. Returns its id (1-based). `maxSupply` 0 =
    ///         unlimited, `claimStart`/`claimEnd` 0 = open-ended,
    ///         `claimPriceWei` 0 = free claim.
    function createBadge(
        string memory name,
        string memory description,
        string memory imageURI,
        bytes32 metadataHash,
        ConditionType conditionType,
        uint256 threshold,
        uint256 claimPriceWei,
        uint256 maxSupply,
        uint256 claimStart,
        uint256 claimEnd,
        bool active
    ) external onlyOwner returns (uint256 badgeId) {
        if (bytes(name).length == 0) revert EmptyName();
        _validateWindow(claimStart, claimEnd);
        _badges.push(
            Badge({
                name: name,
                description: description,
                imageURI: imageURI,
                metadataHash: metadataHash,
                conditionType: conditionType,
                threshold: threshold,
                claimPriceWei: claimPriceWei,
                maxSupply: maxSupply,
                minted: 0,
                claimStart: claimStart,
                claimEnd: claimEnd,
                active: active
            })
        );
        badgeId = _badges.length;
        emit BadgeCreated(badgeId, name, conditionType, threshold, claimPriceWei);
    }

    /// @notice Replace a badge's editable fields (everything except the
    ///         minted count). Editing never revokes minted badges; a new
    ///         non-zero `maxSupply` below the minted count reverts.
    function updateBadge(
        uint256 badgeId,
        string memory name,
        string memory description,
        string memory imageURI,
        bytes32 metadataHash,
        ConditionType conditionType,
        uint256 threshold,
        uint256 claimPriceWei,
        uint256 maxSupply,
        uint256 claimStart,
        uint256 claimEnd,
        bool active
    ) external onlyOwner {
        Badge storage b = _badge(badgeId);
        if (bytes(name).length == 0) revert EmptyName();
        _validateWindow(claimStart, claimEnd);
        if (maxSupply != 0 && maxSupply < b.minted) revert InvalidSupply();
        b.name = name;
        b.description = description;
        b.imageURI = imageURI;
        b.metadataHash = metadataHash;
        b.conditionType = conditionType;
        b.threshold = threshold;
        b.claimPriceWei = claimPriceWei;
        b.maxSupply = maxSupply;
        b.claimStart = claimStart;
        b.claimEnd = claimEnd;
        b.active = active;
        emit BadgeUpdated(badgeId);
    }

    /// @notice Pause/unpause claims for one badge without touching the rest.
    function setBadgeActive(uint256 badgeId, bool active) external onlyOwner {
        _badge(badgeId).active = active;
        emit BadgeUpdated(badgeId);
    }

    /// @notice Batch-set the per-badge whitelist (manual / leaderboard /
    ///         presale-fallback eligibility).
    function setWhitelist(uint256 badgeId, address[] calldata users, bool allowed) external onlyOwner {
        _badge(badgeId); // existence check
        for (uint256 i = 0; i < users.length; i++) {
            if (users[i] == address(0)) revert ZeroAddress();
            whitelisted[badgeId][users[i]] = allowed;
            emit WhitelistSet(badgeId, users[i], allowed);
        }
    }

    /// @notice Burn a user's minted badge (admin revoke). Frees a supply
    ///         slot; the wallet's claimed flag stays set, so it cannot
    ///         re-claim this badge.
    function revokeBadge(address user, uint256 badgeId) external onlyOwner nonReentrant {
        Badge storage b = _badge(badgeId);
        if (balanceOf(user, badgeId) == 0) revert NoBadgeToRevoke();
        b.minted -= 1;
        _burn(user, badgeId);
        emit BadgeRevoked(user, badgeId);
    }

    // ------------------------------------------------------------------
    // Views
    // ------------------------------------------------------------------

    function badgeCount() external view returns (uint256) {
        return _badges.length;
    }

    function _badge(uint256 badgeId) internal view returns (Badge storage b) {
        if (badgeId == 0 || badgeId > _badges.length) revert InvalidBadge();
        b = _badges[badgeId - 1];
    }

    /// @notice Full badge record. Tuple order: (name, description,
    ///         imageURI, metadataHash, conditionType, threshold,
    ///         claimPriceWei, maxSupply, minted, claimStart, claimEnd,
    ///         active). Reverts `InvalidBadge` for unknown ids.
    function getBadge(uint256 badgeId) external view returns (Badge memory) {
        return _badge(badgeId);
    }

    /// @notice ERC1155 metadata URI: the badge's imageURI (admin-editable).
    function uri(uint256 badgeId) public view returns (string memory) {
        return _badge(badgeId).imageURI;
    }

    function hasClaimed(address user, uint256 badgeId) external view returns (bool) {
        return _claimed[badgeId][user];
    }

    /// @notice Current outstanding supply of a badge (revokes decrement).
    function mintedCount(uint256 badgeId) external view returns (uint256) {
        return _badge(badgeId).minted;
    }

    /// @notice Condition check only — ignores active/window/ban/claimed/
    ///         supply/payment (see `canClaim` for the full gate).
    ///         Reverts `InvalidBadge` for unknown ids.
    function isEligible(address user, uint256 badgeId) public view returns (bool) {
        Badge storage b = _badge(badgeId);
        ConditionType t = b.conditionType;
        if (t == ConditionType.PointsReached) {
            return pointsContract != address(0) && IBadgePoints(pointsContract).points(user) >= b.threshold;
        }
        if (t == ConditionType.StreakDays) {
            return checkInContract != address(0) && IBadgeCheckIn(checkInContract).currentStreak(user) >= b.threshold;
        }
        if (t == ConditionType.TradeVolume) {
            return pointsContract != address(0)
                && IBadgePoints(pointsContract).cumulativeVolume(user) >= b.threshold;
        }
        if (t == ConditionType.StakeAmount) {
            return stakingContract != address(0) && IBadgeStaking(stakingContract).totalStakedOf(user) >= b.threshold;
        }
        if (t == ConditionType.PresaleParticipation) {
            if (whitelisted[badgeId][user]) return true;
            if (launchpadContract == address(0)) return false;
            uint256 needed = b.threshold == 0 ? 1 : b.threshold;
            uint256 count = IBadgeLaunchpad(launchpadContract).presaleCount();
            uint256 participated = 0;
            for (uint256 i = 0; i < count; i++) {
                if (IBadgeLaunchpad(launchpadContract).contributionOf(i, user) > 0) {
                    participated += 1;
                    if (participated >= needed) return true;
                }
            }
            return false;
        }
        if (t == ConditionType.LeaderboardRank || t == ConditionType.ManualWhitelist) {
            return whitelisted[badgeId][user];
        }
        // FirstCheckIn
        return checkInContract != address(0) && IBadgeCheckIn(checkInContract).totalCheckIns(user) >= 1;
    }

    /// @notice Full claim gate except payment: exists, active, window open,
    ///         not banned, not already claimed, supply available, eligible.
    ///         Returns false (never reverts) for unknown ids.
    function canClaim(address user, uint256 badgeId) external view returns (bool) {
        if (badgeId == 0 || badgeId > _badges.length) return false;
        Badge storage b = _badges[badgeId - 1];
        if (!b.active) return false;
        if (b.claimStart != 0 && block.timestamp < b.claimStart) return false;
        if (b.claimEnd != 0 && block.timestamp > b.claimEnd) return false;
        if (_claimed[badgeId][user]) return false;
        if (b.maxSupply != 0 && b.minted >= b.maxSupply) return false;
        if (moderation != address(0) && IModeration(moderation).isBanned(user)) return false;
        return isEligible(user, badgeId);
    }

    // ------------------------------------------------------------------
    // Claim
    // ------------------------------------------------------------------

    /// @notice Claim (mint) one badge to the caller. Payable: send exactly
    ///         the badge's `claimPriceWei`; it is forwarded to `feeTo`
    ///         (parked in `pendingFees` if `feeTo` rejects ETH).
    function claim(uint256 badgeId) external payable nonReentrant {
        Badge storage b = _badge(badgeId);
        if (!b.active) revert BadgeInactive();
        if (b.claimStart != 0 && block.timestamp < b.claimStart) revert ClaimNotStarted();
        if (b.claimEnd != 0 && block.timestamp > b.claimEnd) revert ClaimEnded();
        if (moderation != address(0) && IModeration(moderation).isBanned(msg.sender)) revert Banned();
        if (_claimed[badgeId][msg.sender]) revert AlreadyClaimed();
        if (b.maxSupply != 0 && b.minted >= b.maxSupply) revert SupplyExhausted();
        if (msg.value != b.claimPriceWei) revert IncorrectPayment(b.claimPriceWei, msg.value);
        if (!isEligible(msg.sender, badgeId)) revert NotEligible();

        _claimed[badgeId][msg.sender] = true;
        b.minted += 1;
        totalClaimFeesCollected += msg.value;
        _mint(msg.sender, badgeId);
        emit BadgeClaimed(msg.sender, badgeId, msg.value);

        if (msg.value > 0) {
            (bool ok, ) = feeTo.call{value: msg.value}("");
            if (!ok) {
                pendingFees += msg.value;
                emit FeesParked(msg.value, pendingFees);
            }
        }
    }

    /// @notice Push parked claim fees to `feeTo`. Callable by anyone (the
    ///         destination is fixed); reverts if nothing is parked or
    ///         `feeTo` still rejects ETH (fix via `setFeeTo` first).
    function withdrawFees() external nonReentrant {
        uint256 amount = pendingFees;
        if (amount == 0) revert NoFeesToWithdraw();
        pendingFees = 0;
        (bool ok, ) = feeTo.call{value: amount}("");
        if (!ok) revert FeeTransferFailed();
        emit FeesWithdrawn(feeTo, amount);
    }

    // ------------------------------------------------------------------
    // ERC1155 surface (soulbound)
    // ------------------------------------------------------------------

    /// @notice ERC165 / ERC1155 / ERC1155MetadataURI interface ids.
    function supportsInterface(bytes4 interfaceId) external pure returns (bool) {
        return interfaceId == 0x01ffc9a7 || interfaceId == 0xd9b67a26 || interfaceId == 0x0e89341c;
    }

    function balanceOf(address account, uint256 badgeId) public view returns (uint256) {
        if (account == address(0)) revert ZeroAddress();
        return _balances[badgeId][account];
    }

    function balanceOfBatch(address[] calldata accounts, uint256[] calldata badgeIds)
        external
        view
        returns (uint256[] memory balances)
    {
        if (accounts.length != badgeIds.length) revert LengthMismatch();
        balances = new uint256[](accounts.length);
        for (uint256 i = 0; i < accounts.length; i++) {
            balances[i] = balanceOf(accounts[i], badgeIds[i]);
        }
    }

    /// @notice Always false: approvals are meaningless for soulbound badges.
    function isApprovedForAll(address, address) external pure returns (bool) {
        return false;
    }

    function setApprovalForAll(address, bool) external pure {
        revert Soulbound();
    }

    function safeTransferFrom(address, address, uint256, uint256, bytes calldata) external pure {
        revert Soulbound();
    }

    function safeBatchTransferFrom(address, address, uint256[] calldata, uint256[] calldata, bytes calldata)
        external
        pure
    {
        revert Soulbound();
    }

    function _mint(address to, uint256 badgeId) internal {
        _balances[badgeId][to] += 1;
        emit TransferSingle(msg.sender, address(0), to, badgeId, 1);
        if (to.code.length > 0) {
            try IBadgeReceiver(to).onERC1155Received(msg.sender, address(0), badgeId, 1, "") returns (bytes4 magic) {
                if (magic != IBadgeReceiver.onERC1155Received.selector) revert InvalidReceiver(to);
            } catch {
                revert InvalidReceiver(to);
            }
        }
    }

    function _burn(address from, uint256 badgeId) internal {
        _balances[badgeId][from] -= 1;
        emit TransferSingle(msg.sender, from, address(0), badgeId, 1);
    }
}
