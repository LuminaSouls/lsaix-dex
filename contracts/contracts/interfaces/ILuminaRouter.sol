// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title ILuminaRouter
/// @notice Minimal router interface used by Launchpad for listing liquidity.
interface ILuminaRouter {
    function addLiquidityETH(
        address token,
        uint256 amountTokenDesired,
        uint256 amountTokenMin,
        uint256 amountETHMin,
        address to,
        uint256 deadline
    ) external payable returns (uint256 amountToken, uint256 amountETH, uint256 liquidity);
}
