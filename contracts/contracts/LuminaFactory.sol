// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ILuminaFactory} from "./interfaces/ILuminaFactory.sol";
import {ILuminaPair} from "./interfaces/ILuminaPair.sol";
import {LuminaPair} from "./LuminaPair.sol";

/// @title LuminaFactory
/// @notice Creates and registers LuminaPair pools (Uniswap-v2-style, own
///         implementation for the LuminaSouls DEX MVP on Robinhood Chain testnet).
///
///         `feeTo` is the project wallet that receives the router's trading
///         fee (default 2.5% of swap input, hard cap 5%, charged once per
///         swap by LuminaRouter). When `feeTo` is the zero address no fee
///         is charged. There is no pair-level LP fee.
///         `feeToSetter` is the only address allowed to change fee settings
///         (including the router's feeBps and points config).
///         At deploy time both are the deployer EOA; they should be moved to
///         a multisig (e.g. Safe) before any mainnet use.
contract LuminaFactory is ILuminaFactory {
    error IdenticalAddresses();
    error ZeroAddress();
    error PairExists();
    error Forbidden();

    address public feeTo;
    address public feeToSetter;

    mapping(address => mapping(address => address)) public getPair;
    address[] public allPairs;

    constructor(address feeToSetter_) {
        if (feeToSetter_ == address(0)) revert ZeroAddress();
        feeToSetter = feeToSetter_;
    }

    function allPairsLength() external view returns (uint256) {
        return allPairs.length;
    }

    /// @notice Create a pool for a token pair. Token order is normalized so
    ///         (A, B) and (B, A) map to the same pair; duplicates revert.
    function createPair(address tokenA, address tokenB) external returns (address pair) {
        if (tokenA == tokenB) revert IdenticalAddresses();
        (address token0, address token1) = tokenA < tokenB ? (tokenA, tokenB) : (tokenB, tokenA);
        if (token0 == address(0)) revert ZeroAddress();
        if (getPair[token0][token1] != address(0)) revert PairExists();

        bytes memory bytecode = type(LuminaPair).creationCode;
        bytes32 salt = keccak256(abi.encodePacked(token0, token1));
        assembly {
            pair := create2(0, add(bytecode, 32), mload(bytecode), salt)
        }
        ILuminaPair(pair).initialize(token0, token1);

        getPair[token0][token1] = pair;
        getPair[token1][token0] = pair; // populate reverse mapping
        allPairs.push(pair);
        emit PairCreated(token0, token1, pair, allPairs.length);
    }

    function setFeeTo(address feeTo_) external {
        if (msg.sender != feeToSetter) revert Forbidden();
        feeTo = feeTo_;
    }

    function setFeeToSetter(address feeToSetter_) external {
        if (msg.sender != feeToSetter) revert Forbidden();
        if (feeToSetter_ == address(0)) revert ZeroAddress();
        feeToSetter = feeToSetter_;
    }
}
