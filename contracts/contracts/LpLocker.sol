// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title LpLocker
/// @notice Time-locks LP tokens: anyone can lock LP tokens for a beneficiary
///         until `unlockTime`; only the beneficiary can withdraw, and only
///         after the unlock time. There is no admin, early-withdrawal, or
///         beneficiary-change function — a lock, once created, runs to term.
///         Used by Launchpad to lock presale liquidity.
contract LpLocker is ReentrancyGuard {
    using SafeERC20 for IERC20;

    error ZeroAddress();
    error ZeroAmount();
    error UnlockTimeInPast();
    error InvalidLock();
    error NotBeneficiary();
    error StillLocked(uint256 unlockTime);
    error AlreadyWithdrawn();

    event Locked(
        uint256 indexed id,
        address indexed lpToken,
        uint256 amount,
        uint256 unlockTime,
        address indexed beneficiary
    );
    event Withdrawn(uint256 indexed id, address indexed beneficiary, uint256 amount);

    struct Lock {
        address lpToken;
        uint256 amount;
        uint256 unlockTime;
        address beneficiary;
        bool withdrawn;
    }

    Lock[] private _locks;

    function lockCount() external view returns (uint256) {
        return _locks.length;
    }

    function getLock(uint256 id)
        external
        view
        returns (address lpToken, uint256 amount, uint256 unlockTime, address beneficiary, bool withdrawn)
    {
        if (id >= _locks.length) revert InvalidLock();
        Lock storage l = _locks[id];
        return (l.lpToken, l.amount, l.unlockTime, l.beneficiary, l.withdrawn);
    }

    /// @notice Lock `amount` of `lpToken` (pulled from the caller) for
    ///         `beneficiary` until `unlockTime`. Returns the lock id.
    function lock(address lpToken, uint256 amount, uint256 unlockTime, address beneficiary)
        external
        nonReentrant
        returns (uint256 id)
    {
        if (lpToken == address(0) || beneficiary == address(0)) revert ZeroAddress();
        if (amount == 0) revert ZeroAmount();
        if (unlockTime <= block.timestamp) revert UnlockTimeInPast();
        // Balance-delta accounting: record what actually arrived, so a
        // fee-on-transfer token cannot create an under-collateralized lock
        // that later drains other locks of the same token.
        uint256 balanceBefore = IERC20(lpToken).balanceOf(address(this));
        IERC20(lpToken).safeTransferFrom(msg.sender, address(this), amount);
        uint256 received = IERC20(lpToken).balanceOf(address(this)) - balanceBefore;
        if (received == 0) revert ZeroAmount();
        id = _locks.length;
        _locks.push(
            Lock({lpToken: lpToken, amount: received, unlockTime: unlockTime, beneficiary: beneficiary, withdrawn: false})
        );
        emit Locked(id, lpToken, received, unlockTime, beneficiary);
    }

    /// @notice Withdraw a matured lock. Beneficiary only.
    function withdraw(uint256 id) external nonReentrant {
        if (id >= _locks.length) revert InvalidLock();
        Lock storage l = _locks[id];
        if (msg.sender != l.beneficiary) revert NotBeneficiary();
        if (l.withdrawn) revert AlreadyWithdrawn();
        if (block.timestamp < l.unlockTime) revert StillLocked(l.unlockTime);
        l.withdrawn = true;
        IERC20(l.lpToken).safeTransfer(msg.sender, l.amount);
        emit Withdrawn(id, msg.sender, l.amount);
    }
}
