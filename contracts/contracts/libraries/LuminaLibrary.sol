// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ILuminaFactory} from "../interfaces/ILuminaFactory.sol";
import {ILuminaPair} from "../interfaces/ILuminaPair.sol";

/// @title LuminaLibrary
/// @notice Pricing / routing helpers shared by the router. These are pure
///         constant-product pool math with NO fee: the trading fee (default
///         2.5%) is deducted by LuminaRouter from the initial swap input
///         before the remainder reaches the first pair, and the router's
///         quote functions account for it.
library LuminaLibrary {
    error IdenticalAddresses();
    error ZeroAddress();
    error PairNotFound();
    error InsufficientAmount();
    error InsufficientLiquidity();
    error InvalidPath();

    /// @notice Sort two token addresses into canonical (token0, token1) order.
    function sortTokens(address tokenA, address tokenB) internal pure returns (address token0, address token1) {
        if (tokenA == tokenB) revert IdenticalAddresses();
        (token0, token1) = tokenA < tokenB ? (tokenA, tokenB) : (tokenB, tokenA);
        if (token0 == address(0)) revert ZeroAddress();
    }

    /// @notice Look up the pair for two tokens via the factory registry.
    function pairFor(address factory, address tokenA, address tokenB) internal view returns (address pair) {
        pair = ILuminaFactory(factory).getPair(tokenA, tokenB);
        if (pair == address(0)) revert PairNotFound();
    }

    /// @notice Reserves for (tokenA, tokenB) in the order requested.
    function getReserves(
        address factory,
        address tokenA,
        address tokenB
    ) internal view returns (uint256 reserveA, uint256 reserveB) {
        (address token0, ) = sortTokens(tokenA, tokenB);
        (uint112 reserve0, uint112 reserve1, ) = ILuminaPair(pairFor(factory, tokenA, tokenB)).getReserves();
        (reserveA, reserveB) = tokenA == token0
            ? (uint256(reserve0), uint256(reserve1))
            : (uint256(reserve1), uint256(reserve0));
    }

    /// @notice Equivalent amount of tokenB for `amountA` at the current ratio.
    function quote(uint256 amountA, uint256 reserveA, uint256 reserveB) internal pure returns (uint256 amountB) {
        if (amountA == 0) revert InsufficientAmount();
        if (reserveA == 0 || reserveB == 0) revert InsufficientLiquidity();
        amountB = (amountA * reserveB) / reserveA;
    }

    /// @notice Output amount for an exact input (no pool fee).
    function getAmountOut(
        uint256 amountIn,
        uint256 reserveIn,
        uint256 reserveOut
    ) internal pure returns (uint256 amountOut) {
        if (amountIn == 0) revert InsufficientAmount();
        if (reserveIn == 0 || reserveOut == 0) revert InsufficientLiquidity();
        amountOut = (amountIn * reserveOut) / (reserveIn + amountIn);
    }

    /// @notice Required input amount for an exact output (no pool fee).
    function getAmountIn(
        uint256 amountOut,
        uint256 reserveIn,
        uint256 reserveOut
    ) internal pure returns (uint256 amountIn) {
        if (amountOut == 0) revert InsufficientAmount();
        if (reserveIn == 0 || reserveOut == 0 || amountOut >= reserveOut) revert InsufficientLiquidity();
        amountIn = (reserveIn * amountOut) / (reserveOut - amountOut) + 1;
    }

    /// @notice Chained getAmountOut along a path; amounts[0] == amountIn.
    function getAmountsOut(
        address factory,
        uint256 amountIn,
        address[] memory path
    ) internal view returns (uint256[] memory amounts) {
        if (path.length < 2) revert InvalidPath();
        amounts = new uint256[](path.length);
        amounts[0] = amountIn;
        for (uint256 i = 0; i < path.length - 1; i++) {
            (uint256 reserveIn, uint256 reserveOut) = getReserves(factory, path[i], path[i + 1]);
            amounts[i + 1] = getAmountOut(amounts[i], reserveIn, reserveOut);
        }
    }

    /// @notice Chained getAmountIn along a path; amounts[last] == amountOut.
    function getAmountsIn(
        address factory,
        uint256 amountOut,
        address[] memory path
    ) internal view returns (uint256[] memory amounts) {
        if (path.length < 2) revert InvalidPath();
        amounts = new uint256[](path.length);
        amounts[amounts.length - 1] = amountOut;
        for (uint256 i = path.length - 1; i > 0; i--) {
            (uint256 reserveIn, uint256 reserveOut) = getReserves(factory, path[i - 1], path[i]);
            amounts[i - 1] = getAmountIn(amounts[i], reserveIn, reserveOut);
        }
    }
}
