// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title IConfiscationEscrow
/// @notice Minimal escrow interface used by the confiscating contracts
///         (LuminaPoints, LuminaStaking, Launchpad). Full surface lives in
///         ConfiscationEscrow.
interface IConfiscationEscrow {
    /// @notice Deposit seized assets into the user's active case (creating
    ///         it if needed). `token`/`tokenAmount` are pulled from the
    ///         caller via transferFrom (approve first); ETH is sent as
    ///         msg.value; `pointsAmount` is a points snapshot already zeroed
    ///         by LuminaPoints. Caller must be an authorized seizor.
    function openCase(address user, string calldata reason, uint256 pointsAmount, address token, uint256 tokenAmount)
        external
        payable
        returns (uint256 caseId);
}
