// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Flash-swap callback: if `data` passed to pair.swap is non-empty,
///         the pair calls this on the recipient before checking the invariant.
interface ILuminaCallee {
    function luminaCall(address sender, uint256 amount0, uint256 amount1, bytes calldata data) external;
}
