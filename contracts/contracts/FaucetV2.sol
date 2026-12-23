// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IModeration} from "./interfaces/IModeration.sol";
import {IMintableToken} from "./interfaces/IMintableToken.sol";

/// @title FaucetV2 — mint-on-claim testnet faucet
/// @notice Each address can claim once per cooldown (default 24 hours).
///         For every configured token the owner chooses one of two modes:
///
///         1. Mint-on-claim (`mintOnClaim = true`): the faucet calls
///            `mint(user, amount)` on the token at claim time. The token
///            owner must first grant this faucet the minter role
///            (`MintableTestToken.setMinter(faucet, true)`). Supply is
///            effectively unlimited, so the faucet never runs dry no
///            matter how many users claim. This is the mode for the
///            valueless test tokens (tUSDC, tUSDT, tDAI, tWBTC, tLINK).
///
///         2. Funded (`mintOnClaim = false`): the faucet transfers from a
///            pre-funded balance held by this contract. This is the mode
///            for SOUL: the deployed SoulToken has a fixed supply and no
///            mint function, so SOUL cannot be minted by the faucet. The
///            owner funds SOUL by transferring it to this contract and
///            tops it up periodically (the admin UI monitors the balance,
///            alerts when it is low, and prepares the refill). If a future
///            SOUL token grants this faucet a minter role, the owner can
///            switch SOUL to mint-on-claim with `setToken` — no new faucet
///            deployment needed.
///
///         Owner controls: token list + amounts + mode, cooldown, pause,
///         moderation registry, and rescue of funded balances. Ownership
///         should move to a multisig before any mainnet use; mint-on-claim
///         must never be enabled for a real-value asset.
contract FaucetV2 is Ownable, Pausable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    struct TokenConfig {
        uint256 amount;
        bool mintOnClaim;
        bool active;
    }

    error CooldownActive(uint256 nextClaimAt);
    error InsufficientFaucetBalance(address token);
    error NoTokensConfigured();
    error ZeroAddress();
    error Banned();

    event Claimed(address indexed user);
    event TokenClaimed(address indexed user, address indexed token, uint256 amount, bool minted);
    event TokenUpdated(address indexed token, uint256 amount, bool mintOnClaim, bool active);
    event CooldownUpdated(uint256 cooldownSeconds);
    event ModerationUpdated(address indexed moderation);
    event Rescued(address indexed token, address indexed to, uint256 amount);
    event ClaimAttemptFailed(address indexed user, uint256 abuseAttempts);

    uint256 public cooldown; // seconds between claims per address
    address public moderation;

    mapping(address => uint256) public lastClaimAt;
    mapping(address => uint256) public abuseAttempts;
    uint256 public constant FLAG_ATTEMPT_THRESHOLD = 10;

    address[] private _tokens;
    mapping(address => TokenConfig) private _config;
    /// @dev index+1 into _tokens, 0 = not listed.
    mapping(address => uint256) private _tokenIndex;

    constructor(address owner_, uint256 cooldown_) Ownable(owner_) {
        if (owner_ == address(0)) revert ZeroAddress();
        cooldown = cooldown_;
    }

    // ------------------------------------------------------------------
    // Owner configuration
    // ------------------------------------------------------------------

    /// @notice Add or update a faucet token. `amount = 0` deactivates it.
    /// @param mintOnClaim True = mint at claim time (faucet needs the
    ///        token's minter role); false = transfer from funded balance.
    function setToken(address token, uint256 amount, bool mintOnClaim) external onlyOwner {
        if (token == address(0)) revert ZeroAddress();
        if (_tokenIndex[token] == 0) {
            _tokens.push(token);
            _tokenIndex[token] = _tokens.length; // index + 1
        }
        _config[token] = TokenConfig({amount: amount, mintOnClaim: mintOnClaim, active: amount > 0});
        emit TokenUpdated(token, amount, mintOnClaim, amount > 0);
    }

    function setCooldown(uint256 cooldown_) external onlyOwner {
        cooldown = cooldown_;
        emit CooldownUpdated(cooldown_);
    }

    function setModeration(address moderation_) external onlyOwner {
        moderation = moderation_;
        emit ModerationUpdated(moderation_);
    }

    function pause() external onlyOwner {
        _pause();
    }

    function unpause() external onlyOwner {
        _unpause();
    }

    /// @notice Rescue funded tokens held by the faucet (owner only).
    ///         Mint-on-claim tokens normally hold no balance here.
    function rescueTokens(address token, address to, uint256 amount) external onlyOwner {
        if (to == address(0)) revert ZeroAddress();
        IERC20(token).safeTransfer(to, amount);
        emit Rescued(token, to, amount);
    }

    // ------------------------------------------------------------------
    // Views
    // ------------------------------------------------------------------

    function tokenConfig(address token) external view returns (uint256 amount, bool mintOnClaim, bool active) {
        TokenConfig memory c = _config[token];
        return (c.amount, c.mintOnClaim, c.active);
    }

    /// @notice All listed tokens with amounts and modes (inactive included
    ///         with amount 0 so the UI can show the full configuration).
    function getFaucetTokens()
        external
        view
        returns (address[] memory tokens, uint256[] memory amounts, bool[] memory mintOnClaim)
    {
        tokens = _tokens;
        amounts = new uint256[](tokens.length);
        mintOnClaim = new bool[](tokens.length);
        for (uint256 i = 0; i < tokens.length; i++) {
            TokenConfig memory c = _config[tokens[i]];
            amounts[i] = c.active ? c.amount : 0;
            mintOnClaim[i] = c.mintOnClaim;
        }
    }

    function faucetTokenCount() external view returns (uint256) {
        return _tokens.length;
    }

    /// @notice When `user` can claim next (0 = can claim now).
    function nextClaimAt(address user) external view returns (uint256) {
        uint256 last = lastClaimAt[user];
        if (last == 0) return 0;
        uint256 next = last + cooldown;
        return block.timestamp >= next ? 0 : next;
    }

    /// @notice True when every active funded token holds at least one
    ///         claim. Mint-on-claim tokens are always "funded".
    function isFunded() external view returns (bool) {
        return _funded();
    }

    // ------------------------------------------------------------------
    // Claiming
    // ------------------------------------------------------------------

    function _isBanned(address user) internal view returns (bool) {
        address m = moderation;
        return m != address(0) && IModeration(m).isBanned(user);
    }

    function _activeCount() internal view returns (uint256 n) {
        for (uint256 i = 0; i < _tokens.length; i++) {
            if (_config[_tokens[i]].active) n++;
        }
    }

    function _funded() internal view returns (bool) {
        for (uint256 i = 0; i < _tokens.length; i++) {
            TokenConfig memory c = _config[_tokens[i]];
            if (!c.active || c.mintOnClaim) continue;
            if (IERC20(_tokens[i]).balanceOf(address(this)) < c.amount) return false;
        }
        return true;
    }

    function _doClaim() internal {
        // Effects before interactions.
        lastClaimAt[msg.sender] = block.timestamp;
        for (uint256 i = 0; i < _tokens.length; i++) {
            address token = _tokens[i];
            TokenConfig memory c = _config[token];
            if (!c.active) continue;
            if (c.mintOnClaim) {
                IMintableToken(token).mint(msg.sender, c.amount);
            } else {
                IERC20(token).safeTransfer(msg.sender, c.amount);
            }
            emit TokenClaimed(msg.sender, token, c.amount, c.mintOnClaim);
        }
        emit Claimed(msg.sender);
    }

    /// @notice Claim every active token amount. Mint-on-claim tokens are
    ///         created fresh for the caller; funded tokens (SOUL) are
    ///         transferred from this contract's balance.
    function claim() external whenNotPaused nonReentrant {
        if (_isBanned(msg.sender)) revert Banned();
        uint256 last = lastClaimAt[msg.sender];
        if (last != 0 && block.timestamp < last + cooldown) {
            revert CooldownActive(last + cooldown);
        }
        if (_activeCount() == 0) revert NoTokensConfigured();
        for (uint256 i = 0; i < _tokens.length; i++) {
            TokenConfig memory c = _config[_tokens[i]];
            if (c.active && !c.mintOnClaim && IERC20(_tokens[i]).balanceOf(address(this)) < c.amount) {
                revert InsufficientFaucetBalance(_tokens[i]);
            }
        }
        _doClaim();
    }

    /// @notice Non-reverting claim for the app: returns true on success.
    ///         Cooldown-spam failures increment `abuseAttempts` and flag
    ///         the user in Moderation at the threshold.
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
        if (_activeCount() == 0 || !_funded()) return false;
        _doClaim();
        return true;
    }
}
