// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Minimal mint interface used by FaucetV2 for test tokens whose
///         owner has explicitly granted the faucet the minter role.
interface IMintableToken {
    function mint(address to, uint256 amount) external;
}
