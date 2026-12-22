// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

// ============================================================================
// TEST-ONLY attacker / weird-token helpers for test/security.test.ts.
// DO NOT DEPLOY. Nothing in production contracts imports this file.
// ============================================================================

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/// @notice ERC20 that fires an arbitrary call during transfer/transferFrom
///         when the transfer touches `trigger` (ERC777-style hook). Used to
///         attempt reentrancy into pair/router/faucet/staking/launchpad.
contract HookToken is ERC20 {
    address public hookTarget;
    bytes public hookData;
    address public trigger;
    bool public armed;
    uint256 public hookCalls;
    bool public lastHookSuccess;

    constructor(uint256 supply) ERC20("Hook Token", "HOOK") {
        _mint(msg.sender, supply);
    }

    function arm(address target, bytes calldata data, address trigger_) external {
        hookTarget = target;
        hookData = data;
        trigger = trigger_;
        armed = true;
    }

    function disarm() external {
        armed = false;
    }

    function _update(address from, address to, uint256 value) internal override {
        super._update(from, to, value);
        if (armed && from != address(0) && (from == trigger || to == trigger)) {
            armed = false; // fire once, avoid recursion
            hookCalls += 1;
            (bool ok, ) = hookTarget.call(hookData);
            lastHookSuccess = ok;
        }
    }
}

/// @notice Fee-on-transfer ERC20: `taxBps` of every transfer is diverted.
contract FeeOnTransferToken is ERC20 {
    uint256 public taxBps;
    address public taxRecipient;

    constructor(uint256 supply, uint256 taxBps_) ERC20("Fee Token", "FEE") {
        taxBps = taxBps_;
        taxRecipient = address(0xdead);
        _mint(msg.sender, supply);
    }

    function _update(address from, address to, uint256 value) internal override {
        if (from != address(0) && to != address(0) && taxBps > 0) {
            uint256 tax = (value * taxBps) / 10_000;
            if (tax > 0) {
                super._update(from, taxRecipient, tax);
                super._update(from, to, value - tax);
                return;
            }
        }
        super._update(from, to, value);
    }
}

/// @notice Generic contract actor: executes arbitrary calls (as a contract
///         wallet / contributor / claimer) and optionally reenters a target
///         when it receives ETH.
contract ReentrantReceiver {
    address public attackTarget;
    bytes public attackData;
    bool public attackArmed;
    uint256 public receiveCalls;
    bool public lastAttackSuccess;

    constructor() payable {}

    function armEthAttack(address target, bytes calldata data) external {
        attackTarget = target;
        attackData = data;
        attackArmed = true;
    }

    receive() external payable {
        receiveCalls += 1;
        if (attackArmed) {
            attackArmed = false;
            (bool ok, ) = attackTarget.call(attackData);
            lastAttackSuccess = ok;
        }
    }

    /// @notice Execute a call, returning success instead of reverting.
    function execute(address target, bytes calldata data) external payable returns (bool ok, bytes memory ret) {
        (ok, ret) = target.call{value: msg.value}(data);
    }

    /// @notice Execute a call, bubbling reverts.
    function executeOrRevert(address target, bytes calldata data) external payable returns (bytes memory ret) {
        bool ok;
        (ok, ret) = target.call{value: msg.value}(data);
        require(ok, "execute failed");
    }

    function approveToken(address token, address spender, uint256 amount) external {
        IERC20(token).approve(spender, amount);
    }
}

/// @notice Contract that rejects all plain ETH transfers (refund-DoS probe).
contract RejectETH {
    constructor() payable {}

    receive() external payable {
        revert("no eth");
    }

    function execute(address target, bytes calldata data, uint256 value) external returns (bool ok, bytes memory ret) {
        (ok, ret) = target.call{value: value}(data);
    }

    function approveToken(address token, address spender, uint256 amount) external {
        IERC20(token).approve(spender, amount);
    }
}

interface IPairAttack {
    function mint(address to) external returns (uint256);
    function skim(address to) external;
    function sync() external;
    function swap(uint256 amount0Out, uint256 amount1Out, address to, bytes calldata data) external;
}

/// @notice Flash-swap callback attacker: tries to reenter the same pair
///         (mint/skim/sync/swap) during luminaCall, then optionally repays.
contract FlashAttacker {
    address public pair;
    address public repayToken;
    uint256 public repayAmount;
    bool public mintReentrySucceeded;
    bool public skimReentrySucceeded;
    bool public syncReentrySucceeded;
    bool public swapReentrySucceeded;

    function configure(address pair_, address repayToken_, uint256 repayAmount_) external {
        pair = pair_;
        repayToken = repayToken_;
        repayAmount = repayAmount_;
    }

    function attack(uint256 amount0Out, uint256 amount1Out) external {
        IPairAttack(pair).swap(amount0Out, amount1Out, address(this), bytes("flash"));
    }

    function luminaCall(address, uint256, uint256, bytes calldata) external {
        try IPairAttack(pair).mint(address(this)) {
            mintReentrySucceeded = true;
        } catch {}
        try IPairAttack(pair).skim(address(this)) {
            skimReentrySucceeded = true;
        } catch {}
        try IPairAttack(pair).sync() {
            syncReentrySucceeded = true;
        } catch {}
        try IPairAttack(pair).swap(1, 0, address(this), "") {
            swapReentrySucceeded = true;
        } catch {}
        if (repayAmount > 0) {
            IERC20(repayToken).transfer(pair, repayAmount);
        }
    }
}

/// @notice Force-send ETH via same-transaction selfdestruct (Cancun rules).
contract ForceFeed {
    function boom(address target) external payable {
        new Bomb{value: msg.value}(target);
    }
}

contract Bomb {
    constructor(address target) payable {
        selfdestruct(payable(target));
    }
}

/// @notice Minimal faucet claimer contract wallet (Sybil/cooldown probe).
contract FaucetClaimer {
    function claim(address faucet) external {
        (bool ok, bytes memory ret) = faucet.call(abi.encodeWithSignature("claim()"));
        if (!ok) {
            assembly {
                revert(add(ret, 32), mload(ret))
            }
        }
    }
}
