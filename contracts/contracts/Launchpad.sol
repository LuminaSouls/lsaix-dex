// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {ILuminaFactory} from "./interfaces/ILuminaFactory.sol";
import {ILuminaRouter} from "./interfaces/ILuminaRouter.sol";
import {ILpLocker} from "./interfaces/ILpLocker.sol";
import {IModeration} from "./interfaces/IModeration.sol";
import {IConfiscationEscrow} from "./interfaces/IConfiscationEscrow.sol";

/// @title Launchpad
/// @notice Token presales with automatic DEX listing for LuminaSouls.
///
///         Flow: a creator creates a presale and deposits the full token
///         requirement up front; users contribute ETH during the sale
///         window; if the soft cap is reached the creator finalizes —
///         the project fee (`projectFeeBps`, default 2%, cap 10%) goes to
///         `feeTo`, `liquidityBps` of the remainder is paired with tokens
///         at the listing rate and added as liquidity through the router,
///         the LP tokens are locked in LpLocker for `lockDuration` with
///         the creator as beneficiary, leftover ETH/tokens return to the
///         creator, and contributors claim their presale tokens. If the
///         soft cap is missed (or the presale is cancelled by the creator
///         or the contract owner before finalization), contributors refund
///         their ETH and the creator reclaims the deposited tokens.
///
///         Rates are token-wei per 1 ETH: tokens = contributionWei *
///         tokensPerEth / 1e18. Required deposit at creation (exact, no
///         buffer needed — every payout is bounded by these terms):
///           hardCap * tokensPerEth / 1e18
///           + (hardCap * liquidityBps / 10000) * listingTokensPerEth / 1e18
///
///         Contribution rules: sale window is [startTime, endTime]
///         inclusive; per-wallet cumulative min/max apply (a first
///         contribution below the minimum reverts); contributions are
///         accepted partially up to the hard cap / wallet max with the
///         excess refunded in the same transaction.
///
///         If the token/WETH pair already exists at a different price,
///         addLiquidityETH uses the pool ratio, but finalize requires at
///         least MIN_LIQUIDITY_USE_BPS (85%) of both intended sides to
///         actually enter the pool, so a pre-seeded skewed pair cannot be
///         used to extract the liquidity ETH (see constant docs). The
///         creator cannot cancel once the soft cap is reached (owner
///         still can). If the creator does not finalize within
///         FINALIZE_WINDOW (7 days after endTime), finalize is blocked and
///         contributors refund / creator reclaims, as for a failed sale.
///         Fee-on-transfer tokens are rejected at creation by a
///         balance-delta deposit check; rebasing tokens are unsupported.
///         Per-contributor claim rounding dust (< 1 token-wei per
///         participant) stays in the contract.
///
///         Pause blocks creating presales and contributing; refunds,
///         claims, finalization and cancellation always work. Owner starts
///         as the project deployer
///         (0xb8f3e17e51ba0fe1fe927a1a0c3f11000cc271f6); move to a multisig
///         before any mainnet use.
contract Launchpad is Ownable, Pausable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    error ZeroAddress();
    error InvalidPresale();
    error InvalidConfig();
    error NotCreator();
    error NotCreatorOrOwner();
    error SaleNotActive();
    error BelowMinContribution();
    error MaxContributionReached();
    error NoContribution();
    error AlreadyClaimed();
    error AlreadyRefunded();
    error NotFinalized();
    error NotFailedOrCancelled();
    error CannotFinalize();
    error AlreadyFinalizedOrCancelled();
    error TokensAlreadyReclaimed();
    error FeeTooHigh();
    error TransferFailed();
    error Banned();
    error DepositShortfall(uint256 required, uint256 received);
    error CreatorCannotCancelAfterSoftCap();
    error NothingToConfiscate();
    error EscrowNotSet();

    event PresaleCreated(
        uint256 indexed id,
        address indexed creator,
        address indexed token,
        uint256 softCap,
        uint256 hardCap,
        uint256 startTime,
        uint256 endTime,
        string metadataURI
    );
    event Contributed(uint256 indexed id, address indexed user, uint256 amount, uint256 raised);
    event Claimed(uint256 indexed id, address indexed user, uint256 tokens);
    event Refunded(uint256 indexed id, address indexed user, uint256 amount);
    event PresaleFinalized(
        uint256 indexed id,
        uint256 raised,
        uint256 fee,
        uint256 liquidityEth,
        address pair,
        uint256 lockId
    );
    event PresaleCancelled(uint256 indexed id);
    event TokensReclaimed(uint256 indexed id, address indexed creator, uint256 amount);
    event ProjectFeeBpsUpdated(uint256 projectFeeBps);
    event FeeToUpdated(address indexed feeTo);
    event ModerationUpdated(address indexed moderation);
    event EscrowUpdated(address indexed escrow);
    event PresaleConfiscated(
        uint256 indexed id,
        address indexed user,
        uint256 tokenAmount,
        uint256 ethAmount,
        string reason,
        address indexed actor
    );

    uint256 public constant MAX_PROJECT_FEE_BPS = 1000;
    uint256 public projectFeeBps = 200;

    /// @notice After a successful sale ends, the creator has this long to
    ///         finalize. Past `endTime + FINALIZE_WINDOW` finalize is
    ///         blocked and contributors can refund (creator can reclaim
    ///         tokens), so a creator who never finalizes — or a finalize
    ///         that keeps reverting (e.g. pre-seeded skewed pair, creator
    ///         wallet rejecting ETH) — cannot lock contributor ETH forever.
    uint256 public constant FINALIZE_WINDOW = 7 days;

    /// @notice Minimum share (bps) of the intended listing token/ETH amounts
    ///         that must actually enter the pool at finalize. If the
    ///         token/WETH pair was pre-seeded at a skewed price, the router
    ///         would use only a sliver of one side and return the rest to
    ///         the creator, letting them extract the liquidity ETH after
    ///         the LP unlock while contributors' tokens list at a rigged
    ///         price. Requiring >= 85% of both sides bounds that deviation
    ///         to ~15%; a more skewed pair makes finalize revert and the
    ///         FINALIZE_WINDOW refund path protects contributors.
    uint256 public constant MIN_LIQUIDITY_USE_BPS = 8500;

    /// @notice Moderation registry (0 = enforcement disabled). Banned users
    ///         cannot create presales, contribute, or claim tokens (their
    ///         unclaimed allocation stays custodied for confiscation).
    ///         Refund of a failed/cancelled sale stays open.
    address public moderation;

    address public immutable factory;
    address public immutable router;
    address public immutable weth;
    address public immutable locker;
    address public feeTo;

    /// @notice Cumulative accepted contributions across all presales
    ///         (including presales later refunded/cancelled).
    uint256 public totalRaisedAll;
    uint256 public totalFeesCollected;

    struct Presale {
        address creator;
        address token;
        uint256 tokensPerEth;
        uint256 listingTokensPerEth;
        uint256 softCap;
        uint256 hardCap;
        uint256 minContribution;
        uint256 maxContribution;
        uint256 startTime;
        uint256 endTime;
        uint256 liquidityBps;
        uint256 lockDuration;
        uint256 raised;
        uint256 participants;
        uint256 tokensDeposited;
        address pair;
        uint256 lockId;
        bool finalized;
        bool cancelled;
        bool tokensReclaimed;
        string metadataURI;
    }

    /// @dev Scratch values for finalize (single stack slot).
    struct FinalizeCalc {
        uint256 fee;
        uint256 liquidityEth;
        uint256 liquidityTokens;
        uint256 amountToken;
        uint256 amountETH;
        uint256 liquidity;
        uint256 lockId;
        address pair;
    }

    /// @notice Return type of getPresale (ABI: a single tuple with these
    ///         components, in this order).
    struct PresaleView {
        address creator;
        address token;
        uint256 tokensPerEth;
        uint256 listingTokensPerEth;
        uint256 softCap;
        uint256 hardCap;
        uint256 minContribution;
        uint256 maxContribution;
        uint256 startTime;
        uint256 endTime;
        uint256 liquidityBps;
        uint256 lockDuration;
        uint256 raised;
        uint256 participants;
        uint8 state;
        string metadataURI;
    }

    Presale[] private _presales;
    mapping(uint256 => mapping(address => uint256)) private _contributions;
    mapping(uint256 => mapping(address => bool)) private _claimed;
    mapping(uint256 => mapping(address => bool)) private _refunded;

    constructor(
        address factory_,
        address router_,
        address weth_,
        address locker_,
        address feeTo_,
        address owner_
    ) Ownable(owner_) {
        if (
            factory_ == address(0) || router_ == address(0) || weth_ == address(0) || locker_ == address(0)
                || feeTo_ == address(0)
        ) revert ZeroAddress();
        factory = factory_;
        router = router_;
        weth = weth_;
        locker = locker_;
        feeTo = feeTo_;
    }

    /// @notice Accept ETH refunds from the router during finalize.
    receive() external payable {}

    // ------------------------------------------------------------------
    // Admin
    // ------------------------------------------------------------------

    function setProjectFeeBps(uint256 projectFeeBps_) external onlyOwner {
        if (projectFeeBps_ > MAX_PROJECT_FEE_BPS) revert FeeTooHigh();
        projectFeeBps = projectFeeBps_;
        emit ProjectFeeBpsUpdated(projectFeeBps_);
    }

    function setFeeTo(address feeTo_) external onlyOwner {
        if (feeTo_ == address(0)) revert ZeroAddress();
        feeTo = feeTo_;
        emit FeeToUpdated(feeTo_);
    }

    function setModeration(address moderation_) external onlyOwner {
        moderation = moderation_;
        emit ModerationUpdated(moderation_);
    }

    /// @notice Confiscation escrow receiving seized presale assets.
    ///         Confiscation reverts while unset (assets must never go
    ///         straight to the project wallet without an appeal window).
    address public escrow;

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

    /// @notice True once a successful-but-unfinalized presale has passed the
    ///         finalize window: contributors may refund and the creator may
    ///         reclaim tokens, exactly as for a failed sale.
    function finalizeExpired(uint256 id) public view returns (bool) {
        Presale storage p = _presale(id);
        return !p.finalized && !p.cancelled && p.raised >= p.softCap
            && block.timestamp > p.endTime + FINALIZE_WINDOW;
    }

    function pause() external onlyOwner {
        _pause();
    }

    function unpause() external onlyOwner {
        _unpause();
    }

    // ------------------------------------------------------------------
    // Views
    // ------------------------------------------------------------------

    function presaleCount() external view returns (uint256) {
        return _presales.length;
    }

    function _presale(uint256 id) internal view returns (Presale storage p) {
        if (id >= _presales.length) revert InvalidPresale();
        p = _presales[id];
    }

    /// @notice 0 upcoming, 1 active, 2 ended/hard-capped awaiting finalize,
    ///         3 failed (ended below soft cap), 4 finalized, 5 cancelled.
    function presaleState(uint256 id) public view returns (uint8) {
        Presale storage p = _presale(id);
        if (p.cancelled) return 5;
        if (p.finalized) return 4;
        if (p.raised >= p.hardCap) return 2;
        if (block.timestamp < p.startTime) return 0;
        if (block.timestamp <= p.endTime) return 1;
        return p.raised >= p.softCap ? 2 : 3;
    }

    /// @notice Full presale record as a PresaleView tuple; `state`
    ///         follows `presaleState`.
    function getPresale(uint256 id) external view returns (PresaleView memory v) {
        Presale storage p = _presale(id);
        v.creator = p.creator;
        v.token = p.token;
        v.tokensPerEth = p.tokensPerEth;
        v.listingTokensPerEth = p.listingTokensPerEth;
        v.softCap = p.softCap;
        v.hardCap = p.hardCap;
        v.minContribution = p.minContribution;
        v.maxContribution = p.maxContribution;
        v.startTime = p.startTime;
        v.endTime = p.endTime;
        v.liquidityBps = p.liquidityBps;
        v.lockDuration = p.lockDuration;
        v.raised = p.raised;
        v.participants = p.participants;
        v.state = presaleState(id);
        v.metadataURI = p.metadataURI;
    }

    /// @notice Pair created/used at finalize (zero before finalize).
    function presalePair(uint256 id) external view returns (address) {
        return _presale(id).pair;
    }

    /// @notice LpLocker lock id from finalize (meaningful once finalized).
    function presaleLockId(uint256 id) external view returns (uint256) {
        return _presale(id).lockId;
    }

    /// @notice Tokens the creator deposited for this presale.
    function tokensDeposited(uint256 id) external view returns (uint256) {
        return _presale(id).tokensDeposited;
    }

    function contributionOf(uint256 id, address user) external view returns (uint256) {
        return _contributions[id][user];
    }

    function hasClaimed(uint256 id, address user) external view returns (bool) {
        return _claimed[id][user];
    }

    function hasRefunded(uint256 id, address user) external view returns (bool) {
        return _refunded[id][user];
    }

    // ------------------------------------------------------------------
    // Create
    // ------------------------------------------------------------------

    /// @notice Create a presale, pulling the full token requirement from
    ///         the creator (approve this contract first). Rates are
    ///         token-wei per 1 ETH. `liquidityBps` must be 1000..10000.
    ///         (`metadataURI` is `string memory`, not calldata: with 11
    ///         preceding params, calldata string hits a solc 0.8.24
    ///         stack-too-deep limit. The ABI is identical.)
    function createPresale(
        address token,
        uint256 tokensPerEth,
        uint256 listingTokensPerEth,
        uint256 softCap,
        uint256 hardCap,
        uint256 minContribution,
        uint256 maxContribution,
        uint256 startTime,
        uint256 endTime,
        uint256 liquidityBps,
        uint256 lockDuration,
        string memory metadataURI
    ) external whenNotPaused nonReentrant returns (uint256 id) {
        _checkNotBanned();
        id = _presales.length;
        _presales.push();
        Presale storage np = _presales[id];
        np.creator = msg.sender;
        np.token = token;
        np.tokensPerEth = tokensPerEth;
        np.listingTokensPerEth = listingTokensPerEth;
        np.softCap = softCap;
        np.hardCap = hardCap;
        np.minContribution = minContribution;
        np.maxContribution = maxContribution;
        np.startTime = startTime;
        np.endTime = endTime;
        np.liquidityBps = liquidityBps;
        np.lockDuration = lockDuration;
        np.metadataURI = metadataURI;
        _validateAndDeposit(id);
    }

    /// @dev Validates the stored presale, computes the required token
    ///      deposit and pulls it from the creator. Split out of
    ///      createPresale to keep the compiler stack shallow.
    function _validateAndDeposit(uint256 id) internal {
        Presale storage p = _presales[id];
        if (p.token == address(0) || p.token == weth) revert InvalidConfig();
        if (p.tokensPerEth == 0 || p.listingTokensPerEth == 0) revert InvalidConfig();
        if (p.softCap == 0 || p.hardCap < p.softCap) revert InvalidConfig();
        if (p.minContribution == 0 || p.maxContribution < p.minContribution) revert InvalidConfig();
        if (p.endTime <= p.startTime || p.endTime <= block.timestamp) revert InvalidConfig();
        if (p.liquidityBps < 1000 || p.liquidityBps > 10_000) revert InvalidConfig();
        if (p.lockDuration == 0) revert InvalidConfig();

        uint256 required = (p.hardCap * p.tokensPerEth) / 1e18
            + ((p.hardCap * p.liquidityBps) / 10_000) * p.listingTokensPerEth / 1e18;
        if (required == 0) revert InvalidConfig();
        p.tokensDeposited = required;

        // Balance-delta check: fee-on-transfer / otherwise short-delivering
        // tokens would leave the contract unable to pay claims+liquidity.
        // Reject them at creation instead of accounting phantom tokens.
        // (Rebasing tokens that shrink later remain unsupported: claims are
        // paid from whatever balance remains, first-come-first-served.)
        uint256 balanceBefore = IERC20(p.token).balanceOf(address(this));
        IERC20(p.token).safeTransferFrom(p.creator, address(this), required);
        uint256 received = IERC20(p.token).balanceOf(address(this)) - balanceBefore;
        if (received < required) revert DepositShortfall(required, received);
        emit PresaleCreated(id, p.creator, p.token, p.softCap, p.hardCap, p.startTime, p.endTime, p.metadataURI);
    }

    // ------------------------------------------------------------------
    // Contribute / claim / refund
    // ------------------------------------------------------------------

    /// @notice Contribute ETH. Accepted partially up to the hard cap and
    ///         the per-wallet max; any excess is refunded immediately.
    function contribute(uint256 id) external payable whenNotPaused nonReentrant {
        _checkNotBanned();
        Presale storage p = _presale(id);
        if (
            p.cancelled || p.finalized || block.timestamp < p.startTime || block.timestamp > p.endTime
                || p.raised >= p.hardCap
        ) revert SaleNotActive();
        if (msg.value == 0) revert BelowMinContribution();

        uint256 existing = _contributions[id][msg.sender];
        if (existing >= p.maxContribution) revert MaxContributionReached();

        uint256 accepted = msg.value;
        uint256 hardRemaining = p.hardCap - p.raised;
        if (accepted > hardRemaining) accepted = hardRemaining;
        uint256 maxRemaining = p.maxContribution - existing;
        if (accepted > maxRemaining) accepted = maxRemaining;
        // The minimum applies to a wallet's cumulative contribution; a
        // partial fill that completes the hard cap is exempt.
        if (existing == 0 && accepted < p.minContribution && p.raised + accepted < p.hardCap) {
            revert BelowMinContribution();
        }

        if (existing == 0) p.participants += 1;
        _contributions[id][msg.sender] = existing + accepted;
        p.raised += accepted;
        totalRaisedAll += accepted;
        emit Contributed(id, msg.sender, accepted, p.raised);

        uint256 excess = msg.value - accepted;
        if (excess > 0) {
            (bool ok, ) = msg.sender.call{value: excess}("");
            if (!ok) revert TransferFailed();
        }
    }

    /// @notice Claim presale tokens after finalization (once per wallet).
    function claim(uint256 id) external nonReentrant {
        _checkNotBanned();
        Presale storage p = _presale(id);
        if (!p.finalized) revert NotFinalized();
        uint256 contribution = _contributions[id][msg.sender];
        if (contribution == 0) revert NoContribution();
        if (_claimed[id][msg.sender]) revert AlreadyClaimed();
        _claimed[id][msg.sender] = true;
        uint256 tokens = (contribution * p.tokensPerEth) / 1e18;
        if (tokens > 0) IERC20(p.token).safeTransfer(msg.sender, tokens);
        emit Claimed(id, msg.sender, tokens);
    }

    /// @notice Refund contributed ETH if the presale failed or was
    ///         cancelled (once per wallet).
    function refund(uint256 id) external nonReentrant {
        Presale storage p = _presale(id);
        if (presaleState(id) != 3 && !p.cancelled && !finalizeExpired(id)) revert NotFailedOrCancelled();
        uint256 contribution = _contributions[id][msg.sender];
        if (contribution == 0) revert NoContribution();
        if (_refunded[id][msg.sender]) revert AlreadyRefunded();
        _refunded[id][msg.sender] = true;
        (bool ok, ) = msg.sender.call{value: contribution}("");
        if (!ok) revert TransferFailed();
        emit Refunded(id, msg.sender, contribution);
    }

    // ------------------------------------------------------------------
    // Finalize / cancel / reclaim
    // ------------------------------------------------------------------

    /// @notice Finalize a successful presale (creator only): project fee to
    ///         `feeTo`, liquidity added via the router and LP locked for
    ///         the creator, remainders returned to the creator.
    function finalize(uint256 id) external nonReentrant {
        Presale storage p = _presale(id);
        if (msg.sender != p.creator) revert NotCreator();
        if (p.finalized || p.cancelled) revert AlreadyFinalizedOrCancelled();
        bool hardCapped = p.raised >= p.hardCap;
        bool endedSuccess = block.timestamp > p.endTime && p.raised >= p.softCap;
        if (!hardCapped && !endedSuccess) revert CannotFinalize();
        if (block.timestamp > p.endTime + FINALIZE_WINDOW) revert CannotFinalize();

        p.finalized = true;
        FinalizeCalc memory c;
        c.fee = (p.raised * projectFeeBps) / 10_000;
        c.liquidityEth = ((p.raised - c.fee) * p.liquidityBps) / 10_000;
        c.liquidityTokens = (c.liquidityEth * p.listingTokensPerEth) / 1e18;
        totalFeesCollected += c.fee;

        if (c.fee > 0) {
            (bool ok, ) = feeTo.call{value: c.fee}("");
            if (!ok) revert TransferFailed();
        }

        // Create the pair if needed, then add liquidity at the listing rate.
        c.pair = ILuminaFactory(factory).getPair(p.token, weth);
        if (c.pair == address(0)) {
            c.pair = ILuminaFactory(factory).createPair(p.token, weth);
        }
        p.pair = c.pair;

        IERC20(p.token).forceApprove(router, c.liquidityTokens);
        (c.amountToken, c.amountETH, c.liquidity) = ILuminaRouter(router).addLiquidityETH{value: c.liquidityEth}(
            p.token,
            c.liquidityTokens,
            (c.liquidityTokens * MIN_LIQUIDITY_USE_BPS) / 10_000,
            (c.liquidityEth * MIN_LIQUIDITY_USE_BPS) / 10_000,
            address(this),
            block.timestamp
        );
        IERC20(p.token).forceApprove(router, 0);

        // Lock the LP tokens for the creator.
        IERC20(c.pair).forceApprove(locker, c.liquidity);
        c.lockId = ILpLocker(locker).lock(c.pair, c.liquidity, block.timestamp + p.lockDuration, p.creator);
        p.lockId = c.lockId;

        _payCreatorRemainders(p, c);
        emit PresaleFinalized(id, p.raised, c.fee, c.liquidityEth, c.pair, c.lockId);
    }

    /// @dev Leftover tokens (unsold allocation + unused liquidity tokens)
    ///      and remaining ETH (including any router refund when an existing
    ///      pool ratio used less than liquidityEth) back to the creator.
    ///      The claim allocation stays reserved in this contract.
    function _payCreatorRemainders(Presale storage p, FinalizeCalc memory c) internal {
        uint256 claimReserve = (p.raised * p.tokensPerEth) / 1e18;
        uint256 leftoverTokens = p.tokensDeposited - claimReserve - c.amountToken;
        if (leftoverTokens > 0) {
            IERC20(p.token).safeTransfer(p.creator, leftoverTokens);
        }
        uint256 creatorEth = (p.raised - c.fee - c.liquidityEth) + (c.liquidityEth - c.amountETH);
        if (creatorEth > 0) {
            (bool ok, ) = p.creator.call{value: creatorEth}("");
            if (!ok) revert TransferFailed();
        }
    }

    /// @notice Cancel a presale before finalization (creator or owner).
    ///         Contributors can then refund; the creator can reclaim the
    ///         deposited tokens.
    function cancelPresale(uint256 id) external {
        Presale storage p = _presale(id);
        if (msg.sender != p.creator && msg.sender != owner()) revert NotCreatorOrOwner();
        if (p.finalized || p.cancelled) revert AlreadyFinalizedOrCancelled();
        // Once the soft cap is reached the creator is committed: they may
        // not cancel a successful sale (e.g. because the market moved) and
        // force refunds instead of listing. The platform owner can still
        // cancel at any time before finalization (scam/emergency brake);
        // contributors then refund in full.
        if (msg.sender == p.creator && msg.sender != owner() && p.raised >= p.softCap) {
            revert CreatorCannotCancelAfterSoftCap();
        }
        p.cancelled = true;
        emit PresaleCancelled(id);
    }

    /// @notice Creator reclaims the full token deposit of a failed or
    ///         cancelled presale (once; independent of ETH refunds).
    function reclaimTokens(uint256 id) external nonReentrant {
        Presale storage p = _presale(id);
        if (msg.sender != p.creator) revert NotCreator();
        if (presaleState(id) != 3 && !p.cancelled && !finalizeExpired(id)) revert NotFailedOrCancelled();
        if (p.tokensReclaimed) revert TokensAlreadyReclaimed();
        p.tokensReclaimed = true;
        IERC20(p.token).safeTransfer(p.creator, p.tokensDeposited);
        emit TokensReclaimed(id, p.creator, p.tokensDeposited);
    }

    /// @notice Confiscate a user's custodied presale assets (owner only,
    ///         e.g. after banning for abuse) into the ConfiscationEscrow,
    ///         returnable on a successful appeal:
    ///         - finalized sale, tokens unclaimed: the user's token
    ///           allocation is swept and marked claimed;
    ///         - failed/cancelled/finalize-expired sale, ETH unrefunded:
    ///           the user's contribution is swept and marked refunded.
    ///         Anything already claimed/refunded, or still locked in an
    ///         active/undecided sale, reverts NothingToConfiscate. Only
    ///         platform-custodied assets are affected; tokens/ETH in the
    ///         user's external wallet cannot be seized.
    function confiscatePresale(uint256 id, address user, string calldata reason)
        external
        onlyOwner
        nonReentrant
        returns (uint256 tokenAmount, uint256 ethAmount)
    {
        if (escrow == address(0)) revert EscrowNotSet();
        Presale storage p = _presale(id);
        if (user == address(0)) revert ZeroAddress();
        uint256 contribution = _contributions[id][user];
        if (contribution == 0) revert NothingToConfiscate();
        if (p.finalized) {
            if (_claimed[id][user]) revert NothingToConfiscate();
            _claimed[id][user] = true;
            tokenAmount = (contribution * p.tokensPerEth) / 1e18;
            if (tokenAmount > 0) {
                IERC20(p.token).forceApprove(escrow, tokenAmount);
                IConfiscationEscrow(escrow).openCase(user, reason, 0, p.token, tokenAmount);
                IERC20(p.token).forceApprove(escrow, 0);
            }
        } else if (p.cancelled || presaleState(id) == 3 || finalizeExpired(id)) {
            if (_refunded[id][user]) revert NothingToConfiscate();
            _refunded[id][user] = true;
            ethAmount = contribution;
            IConfiscationEscrow(escrow).openCase{value: ethAmount}(user, reason, 0, address(0), 0);
        } else {
            revert NothingToConfiscate();
        }
        emit PresaleConfiscated(id, user, tokenAmount, ethAmount, reason, msg.sender);
    }
}
