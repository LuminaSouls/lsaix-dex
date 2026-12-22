// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title ILuminaPoints
/// @notice Minimal interface used by the router (trade reporting), staking and
///         daily check-in (point minting). Full surface lives in LuminaPoints.
interface ILuminaPoints {
    function reportTrade(address user, uint256 volumeUsdc) external;
    function awardPoints(address user, uint256 amount, string calldata reason) external;
    function points(address user) external view returns (uint256);
}
