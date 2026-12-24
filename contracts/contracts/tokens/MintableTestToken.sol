// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

/// @title MintableTestToken
/// @notice Valueless Robinhood Chain testnet test token that authorized minters can mint on
///         demand. This is what makes the FaucetV2 test-token supply
///         effectively unlimited: tokens are created at claim time instead
///         of being drawn from a finite pre-funded faucet balance.
///
///         The project owner controls the minter list. FaucetV2 must be
///         granted the minter role explicitly; revoking it stops minting
///         immediately. There is no cap because these are test assets with
///         no real value — never use this token design for a real asset.
contract MintableTestToken is ERC20, Ownable {
    uint8 private immutable _decimals;

    mapping(address => bool) public isMinter;

    event MinterUpdated(address indexed minter, bool allowed);

    error ZeroAddress();
    error NotMinter();

    constructor(
        string memory name_,
        string memory symbol_,
        uint8 decimals_,
        uint256 initialSupply_,
        address owner_
    ) ERC20(name_, symbol_) Ownable(owner_) {
        if (owner_ == address(0)) revert ZeroAddress();
        _decimals = decimals_;
        isMinter[owner_] = true;
        emit MinterUpdated(owner_, true);
        if (initialSupply_ > 0) _mint(owner_, initialSupply_);
    }

    function decimals() public view override returns (uint8) {
        return _decimals;
    }

    /// @notice Grant or revoke minting rights (owner only). Grant this to
    ///         FaucetV2 so it can mint at claim time.
    function setMinter(address minter, bool allowed) external onlyOwner {
        if (minter == address(0)) revert ZeroAddress();
        isMinter[minter] = allowed;
        emit MinterUpdated(minter, allowed);
    }

    function mint(address to, uint256 amount) external {
        if (!isMinter[msg.sender]) revert NotMinter();
        if (to == address(0)) revert ZeroAddress();
        _mint(to, amount);
    }
}
