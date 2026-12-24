// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

/// @title TestToken
/// @notice Generic fixed-supply test token for the LuminaSouls DEX MVP
///         (tUSDT 6 dec, tDAI 18 dec, tWBTC 8 dec, tLINK 18 dec). The whole
///         supply is minted once to the deployer/owner at construction;
///         there is no mint function. These are valueless Robinhood Chain testnet
///         stand-ins, NOT the real assets. Ownership should move to a
///         multisig before any mainnet use.
contract TestToken is ERC20, Ownable {
    uint8 private immutable _decimals;

    /// @param totalSupply_ Supply in the token's smallest units, minted to
    ///        `owner_`.
    constructor(
        string memory name_,
        string memory symbol_,
        uint8 decimals_,
        uint256 totalSupply_,
        address owner_
    ) ERC20(name_, symbol_) Ownable(owner_) {
        _decimals = decimals_;
        _mint(owner_, totalSupply_);
    }

    function decimals() public view override returns (uint8) {
        return _decimals;
    }
}
