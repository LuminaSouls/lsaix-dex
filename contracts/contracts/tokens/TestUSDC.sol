// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

/// @title TestUSDC (tUSDC)
/// @notice 6-decimal test stablecoin stand-in for the LuminaSouls DEX MVP.
///         Fixed supply of 100,000,000 tUSDC minted to the deployer/owner;
///         distributed to testers via the Faucet. NOT real USDC and not
///         backed by anything — Robinhood Chain testnet only. Ownership should move
///         to a multisig before any mainnet use.
contract TestUSDC is ERC20, Ownable {
    uint256 public constant TOTAL_SUPPLY = 100_000_000 * 10 ** 6;

    constructor(address owner_) ERC20("Test USD Coin", "tUSDC") Ownable(owner_) {
        _mint(owner_, TOTAL_SUPPLY);
    }

    function decimals() public pure override returns (uint8) {
        return 6;
    }
}
