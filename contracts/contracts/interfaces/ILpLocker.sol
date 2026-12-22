// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title ILpLocker
/// @notice Minimal locker interface used by Launchpad.
interface ILpLocker {
    function lock(address lpToken, uint256 amount, uint256 unlockTime, address beneficiary)
        external
        returns (uint256 id);
}
