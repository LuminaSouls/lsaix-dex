// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

interface IPointsRestore {
    function restorePoints(address user, uint256 amount) external;
}

interface IModerationUnban {
    function unban(address user, string calldata reason) external;
}

/// @title ConfiscationEscrow
/// @notice Holds confiscated platform-custodied assets (points snapshots,
///         staked SOUL + rewards, presale token allocations / refundable
///         ETH) while the user can appeal, instead of sending them straight
///         to the project wallet.
///
///         Flow:
///         1. An authorized seizor contract (LuminaPoints / LuminaStaking /
///            Launchpad, set via `setSeizor`) deposits seized assets with
///            `openCase`. One ACTIVE case per user: further seizures append
///            to it (extending the appeal deadline; appending to a rejected
///            case reopens it as Seized with a fresh appeal window).
///         2. The user may `submitAppeal` with evidence — always allowed
///            for the case user, even while banned (moderation enforcement
///            must never block an appeal). An appeal may be submitted any
///            time before the case is released/returned.
///         3. Owner `approveAppeal(caseId, unban)` returns ALL assets to the
///            user exactly (points restored via LuminaPoints.restorePoints,
///            ETH/tokens transferred) and optionally unbans via Moderation
///            (this contract must be an authorized unbanner there).
///            Owner `rejectAppeal` starts a grace period (default 7 days).
///         4. Owner `releaseToProject` sends assets to `feeTo` (project
///            wallet) ONLY if no appeal was submitted and the appeal window
///            (default 30 days) has expired, or the appeal was rejected and
///            the grace period has expired. Points in a released case stay
///            burned (they were zeroed at seizure).
///
///         Double return/release is impossible: status transitions are
///         one-way and terminal states (Returned/Released) accept no
///         further actions. Per-token liabilities are tracked so one case
///         can never pay out another case's assets. Only assets custodied
///         by platform contracts can be seized; a user's external wallet
///         is unreachable.
///
///         Owner starts as the project deployer
///         (0xb8f3e17e51ba0fe1fe927a1a0c3f11000cc271f6); move to a multisig
///         before any mainnet use. A compromised owner key can release
///         escrowed assets after the deadlines — key security is critical.
contract ConfiscationEscrow is Ownable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    error ZeroAddress();
    error NotSeizor();
    error InvalidCase();
    error NotCaseUser();
    error InvalidStatus();
    error ReleaseTooEarly();
    error DepositShortfall(uint256 expected, uint256 received);
    error TransferFailed();
    error InvalidWindow();

    enum Status {
        Seized,
        AppealSubmitted,
        Returned,
        Rejected,
        Released
    }

    struct Asset {
        address token; // address(0) = ETH
        uint256 amount;
    }

    struct Case {
        address user;
        string reason;
        uint256 createdAt;
        uint256 pointsAmount;
        uint256 soulAmount; // convenience total of soulToken assets
        uint256 ethAmount; // convenience total of ETH assets
        Asset[] assets;
        Status status;
        uint256 appealDeadline;
        uint256 graceEndsAt;
        string evidenceURI;
        bytes32 evidenceHash;
        string contact;
        uint256 appealSubmittedAt;
        string rejectReason;
    }

    event CaseOpened(
        uint256 indexed caseId, address indexed user, string reason, uint256 pointsAmount, uint256 appealDeadline
    );
    event CaseAppended(
        uint256 indexed caseId,
        address indexed user,
        address token,
        uint256 tokenAmount,
        uint256 ethAmount,
        uint256 pointsAmount
    );
    event AppealSubmitted(
        uint256 indexed caseId, address indexed user, string evidenceURI, bytes32 evidenceHash, string contact
    );
    event AppealApproved(uint256 indexed caseId, address indexed user, bool unbanned);
    event AppealRejected(uint256 indexed caseId, address indexed user, string reason, uint256 graceEndsAt);
    event ReleasedToProject(uint256 indexed caseId, address indexed user, address indexed feeTo);
    event SeizorUpdated(address indexed seizor, bool allowed);
    event ConfigUpdated(address feeTo, address pointsContract, address moderation, address soulToken);
    event WindowsUpdated(uint256 appealWindow, uint256 gracePeriod);

    Case[] private _cases;
    /// @dev user => active case id + 1 (0 = no active case). Active =
    ///      Seized / AppealSubmitted / Rejected.
    mapping(address => uint256) private _activeCasePlusOne;
    mapping(address => bool) public isSeizor;
    /// @dev token (address(0) = ETH) => total amount owed to active cases.
    mapping(address => uint256) public totalLiabilities;

    address public feeTo;
    address public pointsContract;
    address public moderation;
    address public soulToken;

    uint256 public appealWindow = 30 days;
    uint256 public gracePeriod = 7 days;

    constructor(address owner_, address feeTo_, address pointsContract_, address moderation_, address soulToken_)
        Ownable(owner_)
    {
        if (feeTo_ == address(0)) revert ZeroAddress();
        feeTo = feeTo_;
        pointsContract = pointsContract_;
        moderation = moderation_;
        soulToken = soulToken_;
    }

    receive() external payable {}

    // ------------------------------------------------------------------
    // Admin config
    // ------------------------------------------------------------------

    function setSeizor(address seizor, bool allowed) external onlyOwner {
        if (seizor == address(0)) revert ZeroAddress();
        isSeizor[seizor] = allowed;
        emit SeizorUpdated(seizor, allowed);
    }

    function setFeeTo(address feeTo_) external onlyOwner {
        if (feeTo_ == address(0)) revert ZeroAddress();
        feeTo = feeTo_;
        emit ConfigUpdated(feeTo, pointsContract, moderation, soulToken);
    }

    function setPointsContract(address pointsContract_) external onlyOwner {
        pointsContract = pointsContract_;
        emit ConfigUpdated(feeTo, pointsContract, moderation, soulToken);
    }

    function setModeration(address moderation_) external onlyOwner {
        moderation = moderation_;
        emit ConfigUpdated(feeTo, pointsContract, moderation, soulToken);
    }

    function setSoulToken(address soulToken_) external onlyOwner {
        soulToken = soulToken_;
        emit ConfigUpdated(feeTo, pointsContract, moderation, soulToken);
    }

    function setAppealWindow(uint256 appealWindow_) external onlyOwner {
        if (appealWindow_ == 0) revert InvalidWindow();
        appealWindow = appealWindow_;
        emit WindowsUpdated(appealWindow, gracePeriod);
    }

    function setGracePeriod(uint256 gracePeriod_) external onlyOwner {
        gracePeriod = gracePeriod_;
        emit WindowsUpdated(appealWindow, gracePeriod);
    }

    // ------------------------------------------------------------------
    // Seizure (authorized seizor contracts only)
    // ------------------------------------------------------------------

    /// @notice Deposit seized assets into `user`'s active case, creating it
    ///         if needed. Token amount is pulled from the caller
    ///         (transferFrom; approve first) and must arrive in full
    ///         (fee-on-transfer shortfalls revert). ETH arrives as
    ///         msg.value. `pointsAmount` is a snapshot already zeroed by
    ///         LuminaPoints. Returns the case id.
    function openCase(address user, string calldata reason, uint256 pointsAmount, address token, uint256 tokenAmount)
        external
        payable
        nonReentrant
        returns (uint256 caseId)
    {
        if (!isSeizor[msg.sender]) revert NotSeizor();
        if (user == address(0)) revert ZeroAddress();

        // Pull the token deposit first; verify full delivery.
        if (tokenAmount > 0) {
            if (token == address(0)) revert ZeroAddress();
            uint256 balanceBefore = IERC20(token).balanceOf(address(this));
            IERC20(token).safeTransferFrom(msg.sender, address(this), tokenAmount);
            uint256 received = IERC20(token).balanceOf(address(this)) - balanceBefore;
            if (received < tokenAmount) revert DepositShortfall(tokenAmount, received);
        }

        uint256 activePlusOne = _activeCasePlusOne[user];
        Case storage c;
        if (activePlusOne == 0) {
            caseId = _cases.length;
            _cases.push();
            c = _cases[caseId];
            c.user = user;
            c.reason = reason;
            c.createdAt = block.timestamp;
            c.status = Status.Seized;
            _activeCasePlusOne[user] = caseId + 1;
            emit CaseOpened(caseId, user, reason, pointsAmount, block.timestamp + appealWindow);
        } else {
            caseId = activePlusOne - 1;
            c = _cases[caseId];
            // New seizure into a rejected case reopens the appeal process.
            if (c.status == Status.Rejected) {
                c.status = Status.Seized;
                c.graceEndsAt = 0;
                c.rejectReason = "";
            }
        }
        // Every seizure gets a full appeal window from now.
        c.appealDeadline = block.timestamp + appealWindow;
        c.pointsAmount += pointsAmount;
        if (msg.value > 0) {
            c.ethAmount += msg.value;
            _addAsset(c, address(0), msg.value);
            totalLiabilities[address(0)] += msg.value;
        }
        if (tokenAmount > 0) {
            if (token == soulToken) c.soulAmount += tokenAmount;
            _addAsset(c, token, tokenAmount);
            totalLiabilities[token] += tokenAmount;
        }
        emit CaseAppended(caseId, user, token, tokenAmount, msg.value, pointsAmount);
    }

    function _addAsset(Case storage c, address token, uint256 amount) internal {
        for (uint256 i = 0; i < c.assets.length; i++) {
            if (c.assets[i].token == token) {
                c.assets[i].amount += amount;
                return;
            }
        }
        c.assets.push(Asset({token: token, amount: amount}));
    }

    // ------------------------------------------------------------------
    // Appeal
    // ------------------------------------------------------------------

    /// @notice Submit an appeal with evidence. Case user only; deliberately
    ///         NOT blocked by a ban. Allowed while the case is Seized
    ///         (including after the appeal deadline, until release).
    function submitAppeal(uint256 caseId, string calldata evidenceURI, bytes32 evidenceHash, string calldata contact)
        external
    {
        Case storage c = _case(caseId);
        if (msg.sender != c.user) revert NotCaseUser();
        if (c.status != Status.Seized) revert InvalidStatus();
        c.status = Status.AppealSubmitted;
        c.evidenceURI = evidenceURI;
        c.evidenceHash = evidenceHash;
        c.contact = contact;
        c.appealSubmittedAt = block.timestamp;
        emit AppealSubmitted(caseId, msg.sender, evidenceURI, evidenceHash, contact);
    }

    /// @notice Approve the appeal (or voluntarily return a seized case):
    ///         all assets go back to the user exactly, points are restored,
    ///         and the user is optionally unbanned.
    function approveAppeal(uint256 caseId, bool unban) external onlyOwner nonReentrant {
        Case storage c = _case(caseId);
        if (c.status != Status.AppealSubmitted && c.status != Status.Seized) revert InvalidStatus();
        c.status = Status.Returned;
        _clearActive(c);
        _payOut(c, c.user);
        if (c.pointsAmount > 0 && pointsContract != address(0)) {
            IPointsRestore(pointsContract).restorePoints(c.user, c.pointsAmount);
        }
        if (unban && moderation != address(0)) {
            IModerationUnban(moderation).unban(c.user, "appeal approved");
        }
        emit AppealApproved(caseId, c.user, unban);
    }

    /// @notice Reject the appeal; assets can be released to the project
    ///         after the grace period.
    function rejectAppeal(uint256 caseId, string calldata reason) external onlyOwner {
        Case storage c = _case(caseId);
        if (c.status != Status.AppealSubmitted) revert InvalidStatus();
        c.status = Status.Rejected;
        c.rejectReason = reason;
        c.graceEndsAt = block.timestamp + gracePeriod;
        emit AppealRejected(caseId, c.user, reason, c.graceEndsAt);
    }

    /// @notice Release escrowed assets to the project wallet (`feeTo`).
    ///         Only if (no appeal and appeal window expired) or (appeal
    ///         rejected and grace period expired). Points stay burned.
    function releaseToProject(uint256 caseId) external onlyOwner nonReentrant {
        Case storage c = _case(caseId);
        bool noAppealExpired = c.status == Status.Seized && block.timestamp > c.appealDeadline;
        bool rejectedGraceExpired = c.status == Status.Rejected && block.timestamp > c.graceEndsAt;
        if (!noAppealExpired && !rejectedGraceExpired) revert ReleaseTooEarly();
        c.status = Status.Released;
        _clearActive(c);
        _payOut(c, feeTo);
        emit ReleasedToProject(caseId, c.user, feeTo);
    }

    function _clearActive(Case storage c) internal {
        // Only clear if this case is still the user's active one.
        // (Case identity is by storage slot; compare via user mapping and
        // createdAt is unnecessary: a user has at most one active case and
        // terminal transition happens exactly once per case.)
        delete _activeCasePlusOne[c.user];
    }

    function _payOut(Case storage c, address to) internal {
        for (uint256 i = 0; i < c.assets.length; i++) {
            Asset storage a = c.assets[i];
            if (a.amount == 0) continue;
            uint256 amount = a.amount;
            a.amount = 0;
            totalLiabilities[a.token] -= amount;
            if (a.token == address(0)) {
                (bool ok, ) = to.call{value: amount}("");
                if (!ok) revert TransferFailed();
            } else {
                IERC20(a.token).safeTransfer(to, amount);
            }
        }
    }

    // ------------------------------------------------------------------
    // Views
    // ------------------------------------------------------------------

    function _case(uint256 caseId) internal view returns (Case storage c) {
        if (caseId >= _cases.length) revert InvalidCase();
        c = _cases[caseId];
    }

    function caseCount() external view returns (uint256) {
        return _cases.length;
    }

    /// @notice The user's active case id, if any.
    function caseOf(address user) external view returns (uint256 caseId, bool active) {
        uint256 activePlusOne = _activeCasePlusOne[user];
        if (activePlusOne == 0) return (0, false);
        return (activePlusOne - 1, true);
    }

    /// @notice Case summary for the admin/user UI. Status: 0 Seized,
    ///         1 AppealSubmitted, 2 Returned, 3 Rejected, 4 Released.
    function getCase(uint256 caseId)
        external
        view
        returns (
            address user,
            string memory reason,
            uint256 createdAt,
            uint8 status,
            uint256 appealDeadline,
            uint256 graceEndsAt,
            uint256 pointsAmount,
            uint256 soulAmount,
            uint256 ethAmount,
            uint256 assetCount
        )
    {
        Case storage c = _case(caseId);
        return (
            c.user,
            c.reason,
            c.createdAt,
            uint8(c.status),
            c.appealDeadline,
            c.graceEndsAt,
            c.pointsAmount,
            c.soulAmount,
            c.ethAmount,
            c.assets.length
        );
    }

    /// @notice Asset entries of a case (token address(0) = ETH). Amounts
    ///         are zeroed after payout; read before return/release for the
    ///         seized amounts, or use the CaseAppended events.
    function getCaseAssets(uint256 caseId) external view returns (address[] memory tokens, uint256[] memory amounts) {
        Case storage c = _case(caseId);
        tokens = new address[](c.assets.length);
        amounts = new uint256[](c.assets.length);
        for (uint256 i = 0; i < c.assets.length; i++) {
            tokens[i] = c.assets[i].token;
            amounts[i] = c.assets[i].amount;
        }
    }

    /// @notice Appeal evidence recorded for a case.
    function getAppeal(uint256 caseId)
        external
        view
        returns (string memory evidenceURI, bytes32 evidenceHash, string memory contact, uint256 submittedAt, string memory rejectReason)
    {
        Case storage c = _case(caseId);
        return (c.evidenceURI, c.evidenceHash, c.contact, c.appealSubmittedAt, c.rejectReason);
    }

    /// @notice All case ids currently in `status` (admin review list).
    function casesByStatus(uint8 status) external view returns (uint256[] memory ids) {
        uint256 count = 0;
        for (uint256 i = 0; i < _cases.length; i++) {
            if (uint8(_cases[i].status) == status) count++;
        }
        ids = new uint256[](count);
        uint256 j = 0;
        for (uint256 i = 0; i < _cases.length; i++) {
            if (uint8(_cases[i].status) == status) ids[j++] = i;
        }
    }
}
