// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IModeration} from "./interfaces/IModeration.sol";

/// @title Faucet
/// @notice Multi-token testnet faucet for the LuminaSouls DEX MVP: each
///         address can claim the configured amount of EVERY configured token
///         once per cooldown period (default 24h). The owner configures the
///         token list with `setTokenAmount` (amount 0 removes a token),
///         refills by simply transferring tokens in, can pause claims,
///         adjust the cooldown, and rescue tokens.
///
///         The original SOUL/tUSDC surface (`soul`, `usdc`, `soulAmount`,
///         `usdcAmount`, `setAmounts`, `Claimed`) is kept for compatibility
///         and stays in sync with the configurable list. Deploy defaults
///         per claim: 2 SOUL, 1,000 tUSDC, 1,000 tUSDT, 1,000 tDAI,
///         0.01 tWBTC, 50 tLINK. Owner starts as the deployer EOA;
///         transfer ownership to a multisig before any mainnet use.
contract Faucet is Ownable, Pausable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    error CooldownActive(uint256 nextClaimAt);
    error InsufficientFaucetBalance();
    error NoTokensConfigured();
    error ZeroAddress();
    error Banned();

    event Claimed(address indexed user, uint256 soulAmount, uint256 usdcAmount);
    event TokenClaimed(address indexed user, address indexed token, uint256 amount);
    event AmountsUpdated(uint256 soulAmount, uint256 usdcAmount);
    event TokenAmountUpdated(address indexed token, uint256 amount);
    event CooldownUpdated(uint256 cooldownSeconds);
    event Rescued(address indexed token, address indexed to, uint256 amount);
    event ModerationUpdated(address indexed moderation);
    event ClaimAttemptFailed(address indexed user, uint256 abuseAttempts);

    IERC20 public immutable soul;
    IERC20 public immutable usdc;

    uint256 public soulAmount;
    uint256 public usdcAmount;
    uint256 public cooldown; // seconds between claims per address

    mapping(address => uint256) public lastClaimAt;

    /// @notice Moderation registry (0 = enforcement disabled). Banned users
    ///         cannot claim. Cooldown is per-address only: contract wallets /
    ///         fresh addresses each get their own claim (Sybil resistance is
    ///         out of scope for a testnet faucet; amounts are valueless).
    address public moderation;

    /// @notice Cooldown-spam attempts recorded via `tryClaim` (the reverting
    ///         `claim` cannot record attempts). At >= FLAG_ATTEMPT_THRESHOLD
    ///         the user is flagged in Moderation (this contract must be an
    ///         authorized flagger; flagging failure never breaks claiming).
    mapping(address => uint256) public abuseAttempts;
    uint256 public constant FLAG_ATTEMPT_THRESHOLD = 10;

    address[] private _tokens;
    mapping(address => uint256) private _tokenAmount;
    /// @dev index+1 into _tokens, 0 = not configured.
    mapping(address => uint256) private _tokenIndex;

    constructor(
        address owner_,
        address soul_,
        address usdc_,
        uint256 soulAmount_,
        uint256 usdcAmount_,
        uint256 cooldown_
    ) Ownable(owner_) {
        if (soul_ == address(0) || usdc_ == address(0)) revert ZeroAddress();
        soul = IERC20(soul_);
        usdc = IERC20(usdc_);
        cooldown = cooldown_;
        _setTokenAmount(soul_, soulAmount_);
        _setTokenAmount(usdc_, usdcAmount_);
    }

    // ------------------------------------------------------------------
    // Token configuration
    // ------------------------------------------------------------------

    function _setTokenAmount(address token, uint256 amount) internal {
        if (token == address(0)) revert ZeroAddress();
        uint256 idxPlusOne = _tokenIndex[token];
        if (amount == 0) {
            if (idxPlusOne != 0) {
                uint256 idx = idxPlusOne - 1;
                uint256 lastIdx = _tokens.length - 1;
                if (idx != lastIdx) {
                    address moved = _tokens[lastIdx];
                    _tokens[idx] = moved;
                    _tokenIndex[moved] = idx + 1;
                }
                _tokens.pop();
                delete _tokenIndex[token];
                delete _tokenAmount[token];
            }
        } else {
            if (idxPlusOne == 0) {
                _tokens.push(token);
                _tokenIndex[token] = _tokens.length; // index + 1
            }
            _tokenAmount[token] = amount;
        }
        // Keep the legacy SOUL/tUSDC getters in sync.
        if (token == address(soul)) soulAmount = amount;
        if (token == address(usdc)) usdcAmount = amount;
        emit TokenAmountUpdated(token, amount);
    }

    /// @notice Add/update a faucet token, or remove it with amount 0.
    function setTokenAmount(address token, uint256 amount) external onlyOwner {
        _setTokenAmount(token, amount);
    }

    /// @notice Configured claim amount for `token` (0 = not configured).
    function tokenAmount(address token) external view returns (uint256) {
        return _tokenAmount[token];
    }

    /// @notice All configured faucet tokens and their per-claim amounts.
    function getFaucetTokens() external view returns (address[] memory tokens, uint256[] memory amounts) {
        tokens = _tokens;
        amounts = new uint256[](tokens.length);
        for (uint256 i = 0; i < tokens.length; i++) {
            amounts[i] = _tokenAmount[tokens[i]];
        }
    }

    function faucetTokenCount() external view returns (uint256) {
        return _tokens.length;
    }

    // ------------------------------------------------------------------
    // Claiming
    // ------------------------------------------------------------------

    function setModeration(address moderation_) external onlyOwner {
        moderation = moderation_;
        emit ModerationUpdated(moderation_);
    }

    function _isBanned(address user) internal view returns (bool) {
        address m = moderation;
        return m != address(0) && IModeration(m).isBanned(user);
    }

    function _funded() internal view returns (bool) {
        for (uint256 i = 0; i < _tokens.length; i++) {
            if (IERC20(_tokens[i]).balanceOf(address(this)) < _tokenAmount[_tokens[i]]) return false;
        }
        return true;
    }

    function _doClaim() internal {
        // Effects before interactions.
        lastClaimAt[msg.sender] = block.timestamp;
        for (uint256 i = 0; i < _tokens.length; i++) {
            address token = _tokens[i];
            uint256 amount = _tokenAmount[token];
            IERC20(token).safeTransfer(msg.sender, amount);
            emit TokenClaimed(msg.sender, token, amount);
        }
        emit Claimed(msg.sender, soulAmount, usdcAmount);
    }

    /// @notice Claim every configured token amount. One claim per address
    ///         per cooldown window; reverts while paused, banned, or when
    ///         the faucet is underfunded for any configured token.
    function claim() external whenNotPaused nonReentrant {
        if (_isBanned(msg.sender)) revert Banned();
        uint256 last = lastClaimAt[msg.sender];
        if (last != 0 && block.timestamp < last + cooldown) {
            revert CooldownActive(last + cooldown);
        }
        if (_tokens.length == 0) revert NoTokensConfigured();
        if (!_funded()) revert InsufficientFaucetBalance();
        _doClaim();
    }

    /// @notice Non-reverting claim for the app: returns true on success,
    ///         false if banned/paused/on cooldown/unconfigured/underfunded.
    ///         Cooldown-spam failures increment `abuseAttempts` and, at
    ///         >= FLAG_ATTEMPT_THRESHOLD, flag the user in Moderation for
    ///         admin review (auto-ban if enabled there). Other failures
    ///         (protocol-side states) are not counted as abuse.
    function tryClaim() external nonReentrant returns (bool success) {
        if (_isBanned(msg.sender) || paused()) return false;
        uint256 last = lastClaimAt[msg.sender];
        if (last != 0 && block.timestamp < last + cooldown) {
            uint256 attempts = abuseAttempts[msg.sender] + 1;
            abuseAttempts[msg.sender] = attempts;
            emit ClaimAttemptFailed(msg.sender, attempts);
            if (attempts >= FLAG_ATTEMPT_THRESHOLD && moderation != address(0)) {
                try IModeration(moderation).flag(msg.sender, "faucet claim spam") {} catch {}
            }
            return false;
        }
        if (_tokens.length == 0 || !_funded()) return false;
        _doClaim();
        return true;
    }

    /// @notice When `user` can claim next (0 = can claim now / never claimed).
    function nextClaimAt(address user) external view returns (uint256) {
        uint256 last = lastClaimAt[user];
        if (last == 0) return 0;
        uint256 next = last + cooldown;
        return block.timestamp >= next ? 0 : next;
    }

    // ------------------------------------------------------------------
    // Owner admin. Refilling needs no function: transfer tokens to this
    // contract's address.
    // ------------------------------------------------------------------

    /// @notice Legacy SOUL/tUSDC amounts setter (0 removes that token).
    function setAmounts(uint256 soulAmount_, uint256 usdcAmount_) external onlyOwner {
        _setTokenAmount(address(soul), soulAmount_);
        _setTokenAmount(address(usdc), usdcAmount_);
        emit AmountsUpdated(soulAmount_, usdcAmount_);
    }

    function setCooldown(uint256 cooldown_) external onlyOwner {
        cooldown = cooldown_;
        emit CooldownUpdated(cooldown_);
    }

    function pause() external onlyOwner {
        _pause();
    }

    function unpause() external onlyOwner {
        _unpause();
    }

    /// @notice Rescue/withdraw tokens held by the faucet (owner only).
    function rescueTokens(address token, address to, uint256 amount) external onlyOwner {
        if (to == address(0)) revert ZeroAddress();
        IERC20(token).safeTransfer(to, amount);
        emit Rescued(token, to, amount);
    }
}
