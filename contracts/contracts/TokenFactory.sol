// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {LaunchedToken} from "./tokens/LaunchedToken.sol";
import {IModeration} from "./interfaces/IModeration.sol";

/// @title TokenFactory
/// @notice Permissionless ERC20 creation for the LuminaSouls launchpad.
///         Anyone can deploy a standard fixed-supply LaunchedToken (18
///         decimals, full supply to the creator, no post-launch mint) for a
///         flat `creationFee` (default 0.001 ETH) paid to `feeTo` (project
///         wallet). Overpayment is refunded. Owner starts as the project
///         deployer (0xb8f3e17e51ba0fe1fe927a1a0c3f11000cc271f6); move to a
///         multisig before any mainnet use.
contract TokenFactory is Ownable, ReentrancyGuard {
    error ZeroAddress();
    error EmptyNameOrSymbol();
    error ZeroSupply();
    error InsufficientFee(uint256 required, uint256 sent);
    error TransferFailed();
    error Banned();

    event TokenCreated(
        address indexed creator,
        address indexed token,
        string name,
        string symbol,
        uint256 totalSupply,
        string metadataURI
    );
    event CreationFeeUpdated(uint256 creationFee);
    event FeeToUpdated(address indexed feeTo);
    event ModerationUpdated(address indexed moderation);

    uint256 public creationFee = 0.001 ether;
    address public feeTo;
    uint256 public tokensCreated;
    address[] private _allTokens;

    constructor(address feeTo_, address owner_) Ownable(owner_) {
        if (feeTo_ == address(0)) revert ZeroAddress();
        feeTo = feeTo_;
    }

    /// @notice Create a token. `totalSupply` is in token-wei (18 decimals).
    ///         Send at least `creationFee`; any excess is refunded.
    /// @notice Moderation registry (0 = enforcement disabled). Banned users
    ///         cannot create tokens.
    address public moderation;

    function setModeration(address moderation_) external onlyOwner {
        moderation = moderation_;
        emit ModerationUpdated(moderation_);
    }

    function createToken(
        string calldata name,
        string calldata symbol,
        uint256 totalSupply,
        string calldata metadataURI
    ) external payable nonReentrant returns (address token) {
        if (moderation != address(0) && IModeration(moderation).isBanned(msg.sender)) revert Banned();
        if (bytes(name).length == 0 || bytes(symbol).length == 0) revert EmptyNameOrSymbol();
        if (totalSupply == 0) revert ZeroSupply();
        if (msg.value < creationFee) revert InsufficientFee(creationFee, msg.value);

        LaunchedToken launched = new LaunchedToken(name, symbol, totalSupply, msg.sender, metadataURI);
        token = address(launched);
        tokensCreated += 1;
        _allTokens.push(token);
        emit TokenCreated(msg.sender, token, name, symbol, totalSupply, metadataURI);

        if (creationFee > 0) {
            (bool ok, ) = feeTo.call{value: creationFee}("");
            if (!ok) revert TransferFailed();
        }
        uint256 excess = msg.value - creationFee;
        if (excess > 0) {
            (bool ok, ) = msg.sender.call{value: excess}("");
            if (!ok) revert TransferFailed();
        }
    }

    function allTokens() external view returns (address[] memory) {
        return _allTokens;
    }

    function tokenAt(uint256 index) external view returns (address) {
        return _allTokens[index];
    }

    function setCreationFee(uint256 creationFee_) external onlyOwner {
        creationFee = creationFee_;
        emit CreationFeeUpdated(creationFee_);
    }

    function setFeeTo(address feeTo_) external onlyOwner {
        if (feeTo_ == address(0)) revert ZeroAddress();
        feeTo = feeTo_;
        emit FeeToUpdated(feeTo_);
    }
}
