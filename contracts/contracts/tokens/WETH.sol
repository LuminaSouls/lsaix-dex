// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IWETH} from "../interfaces/IWETH.sol";

/// @title WETH
/// @notice Wrapped Ether for the LuminaSouls DEX: deposit ETH 1:1 for WETH,
///         withdraw to unwrap. Deployed fresh on Robinhood Chain testnet for this MVP so the
///         whole stack is self-contained (a canonical WETH could be swapped
///         in later by pointing the router at it).
contract WETH is ERC20, IWETH {
    error InsufficientBalance();
    error ETHTransferFailed();

    event Deposit(address indexed dst, uint256 wad);
    event Withdrawal(address indexed src, uint256 wad);

    constructor() ERC20("Wrapped Ether", "WETH") {}

    function deposit() public payable {
        _mint(msg.sender, msg.value);
        emit Deposit(msg.sender, msg.value);
    }

    function withdraw(uint256 amount) external {
        if (balanceOf(msg.sender) < amount) revert InsufficientBalance();
        _burn(msg.sender, amount);
        (bool success, ) = msg.sender.call{value: amount}("");
        if (!success) revert ETHTransferFailed();
        emit Withdrawal(msg.sender, amount);
    }

    /// @notice Sending ETH directly wraps it.
    receive() external payable {
        deposit();
    }

    fallback() external payable {
        deposit();
    }
}
