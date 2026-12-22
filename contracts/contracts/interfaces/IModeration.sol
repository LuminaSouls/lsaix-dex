// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title IModeration
/// @notice Minimal moderation interface used by platform contracts to block
///         banned users and to auto-flag abuse (promo-code brute force,
///         faucet claim spam). Full surface lives in Moderation.
interface IModeration {
    function isBanned(address user) external view returns (bool);
    function statusOf(address user) external view returns (uint8);
    function flag(address user, string calldata reason) external;
}
