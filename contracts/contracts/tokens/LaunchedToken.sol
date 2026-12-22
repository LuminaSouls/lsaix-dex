// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @title LaunchedToken
/// @notice Standard ERC20 created through TokenFactory: 18 decimals, fixed
///         supply minted once to the creator, no mint/burn/owner powers.
///         `metadataURI` points to off-chain project metadata (logo,
///         description, links) as supplied at creation.
contract LaunchedToken is ERC20 {
    address public immutable creator;
    string public metadataURI;

    constructor(
        string memory name_,
        string memory symbol_,
        uint256 totalSupply_,
        address creator_,
        string memory metadataURI_
    ) ERC20(name_, symbol_) {
        creator = creator_;
        metadataURI = metadataURI_;
        _mint(creator_, totalSupply_);
    }
}
