// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title TransferHelper
/// @notice Safe ERC20 / ETH transfers that tolerate tokens which return no
///         boolean (e.g. old USDT-style tokens). Fee-on-transfer tokens are
///         NOT supported by this DEX.
library TransferHelper {
    error TransferFailed();
    error TransferFromFailed();
    error ApproveFailed();
    error ETHTransferFailed();

    function safeTransfer(address token, address to, uint256 value) internal {
        (bool success, bytes memory data) = token.call(
            abi.encodeWithSelector(0xa9059cbb, to, value) // transfer(address,uint256)
        );
        if (!success || (data.length != 0 && !abi.decode(data, (bool)))) {
            revert TransferFailed();
        }
    }

    function safeTransferFrom(address token, address from, address to, uint256 value) internal {
        (bool success, bytes memory data) = token.call(
            abi.encodeWithSelector(0x23b872dd, from, to, value) // transferFrom(address,address,uint256)
        );
        if (!success || (data.length != 0 && !abi.decode(data, (bool)))) {
            revert TransferFromFailed();
        }
    }

    function safeApprove(address token, address spender, uint256 value) internal {
        (bool success, bytes memory data) = token.call(
            abi.encodeWithSelector(0x095ea7b3, spender, value) // approve(address,uint256)
        );
        if (!success || (data.length != 0 && !abi.decode(data, (bool)))) {
            revert ApproveFailed();
        }
    }

    function safeTransferETH(address to, uint256 value) internal {
        (bool success, ) = to.call{value: value}("");
        if (!success) revert ETHTransferFailed();
    }
}
