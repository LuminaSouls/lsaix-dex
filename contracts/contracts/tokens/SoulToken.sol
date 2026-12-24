// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

/// @title SoulToken (SOUL)
/// @notice LuminaSouls testnet token. FIXED supply: 1,000,000 SOUL minted
///         once to the deployer/owner at construction; there is no mint
///         function, so supply can never increase. Ownership (OpenZeppelin
///         Ownable) exists for future admin hooks and should be transferred
///         to a multisig before any mainnet use. Robinhood Chain testnet only —
///         this token has no monetary value.
///
///         Planned allocation of the 1,000,000 SOUL (see contracts README):
///         100,000 staking rewards pool, 50,000 faucet, ~40.16 initial
///         liquidity across the SOUL pairs, remainder (~849,959.84) held by
///         the owner as reserve for future liquidity/incentives.
contract SoulToken is ERC20, Ownable {
    uint256 public constant TOTAL_SUPPLY = 1_000_000 * 10 ** 18;

    constructor(address owner_) ERC20("Lumina Soul", "SOUL") Ownable(owner_) {
        _mint(owner_, TOTAL_SUPPLY);
    }
}
