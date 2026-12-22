// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ILuminaFactory} from "./interfaces/ILuminaFactory.sol";
import {ILuminaPair} from "./interfaces/ILuminaPair.sol";
import {ILuminaPoints} from "./interfaces/ILuminaPoints.sol";
import {IWETH} from "./interfaces/IWETH.sol";
import {IModeration} from "./interfaces/IModeration.sol";
import {LuminaLibrary} from "./libraries/LuminaLibrary.sol";
import {TransferHelper} from "./libraries/TransferHelper.sol";

interface IERC20Balance {
    function balanceOf(address account) external view returns (uint256);
}

/// @title LuminaRouter
/// @notice User-facing entry point for adding/removing liquidity and swapping
///         on LuminaPair pools, with deadline and slippage protection and
///         native-ETH handling via WETH. Uniswap-v2-style, own implementation.
///         Fee-on-transfer tokens are NOT supported.
///
///         Trading fee: `feeBps` (default 250 = 2.5%, hard cap
///         `MAX_FEE_BPS` = 500 = 5%) is ALWAYS collected in SOUL to the
///         factory's `feeTo` project wallet, so traders must hold SOUL:
///         selling SOUL takes the fee from the input, buying SOUL takes
///         it from the output, and any other pair charges feeBps% of the
///         input value (converted to SOUL at pool spot) on top from the
///         payer's SOUL balance — reverting `InsufficientSoulForFee` if
///         they hold too little. There is no pair-level LP fee. If
///         `feeTo` or the SOUL token (`setSoulToken`) is unset no fee is
///         charged. `getAmountsOut`/`getAmountsIn` include the fee, so
///         quotes match execution; `getSoulFeeExactIn` quotes the fee.
///
///         Points: after a successful swap whose INPUT is tUSDC
///         (path[0] == tUSDC) the router reports the gross tUSDC paid in as
///         volume to LuminaPoints (if configured via `setPointsConfig`).
///         Other swaps report nothing: spot-price conversion and
///         tUSDC-output-leg volume were manipulable at near-zero cost via
///         shallow attacker-controlled pools (see `_reportTrade`). The
///         report is wrapped in try/catch — points can never revert a swap.
///         The router must be a LuminaPoints reporter.
///
///         Moderation: if a Moderation registry is set (`setModeration`,
///         feeToSetter only), banned users cannot swap or add liquidity.
///         removeLiquidity/removeLiquidityETH are always allowed so a ban
///         never traps LP principal. Only msg.sender is checked.
///
///         Admin (`setFeeBps`, `setPointsConfig`) is restricted to the
///         factory's `feeToSetter` (project deployer
///         0xb8f3e17e51ba0fe1fe927a1a0c3f11000cc271f6 at launch; move to a
///         multisig before any mainnet use).
contract LuminaRouter {
    error Expired();
    error InsufficientAAmount();
    error InsufficientBAmount();
    error InsufficientOutputAmount();
    error ExcessiveInputAmount();
    error InvalidPath();
    error OnlyWETH();
    error Forbidden();
    error FeeTooHigh();
    error Banned();
    error InsufficientSoulForFee(uint256 required, uint256 balance);
    error SoulFeePairMissing();

    event FeeCollected(address indexed token, uint256 amount, address indexed payer);
    event FeeBpsUpdated(uint256 feeBps);
    event PointsConfigUpdated(address indexed points, address indexed usdc);

    uint256 public constant MAX_FEE_BPS = 500;
    uint256 public feeBps = 250;

    address public immutable factory;
    address public immutable WETH;

    /// @notice LuminaPoints contract for trade-volume reporting (0 = off).
    address public points;
    /// @notice tUSDC token used to denominate reported volume.
    address public pointsUsdc;

    modifier ensure(uint256 deadline) {
        if (deadline < block.timestamp) revert Expired();
        _;
    }

    modifier onlyFeeToSetter() {
        if (msg.sender != ILuminaFactory(factory).feeToSetter()) revert Forbidden();
        _;
    }

    constructor(address factory_, address weth_) {
        factory = factory_;
        WETH = weth_;
    }

    /// @notice Only WETH may send ETH here (during withdraw in ETH-out paths).
    receive() external payable {
        if (msg.sender != WETH) revert OnlyWETH();
    }

    // ------------------------------------------------------------------
    // Admin (factory feeToSetter)
    // ------------------------------------------------------------------

    /// @notice Set the trading fee in basis points (max 500 = 5%).
    function setFeeBps(uint256 feeBps_) external onlyFeeToSetter {
        if (feeBps_ > MAX_FEE_BPS) revert FeeTooHigh();
        feeBps = feeBps_;
        emit FeeBpsUpdated(feeBps_);
    }

    /// @notice Configure points reporting. Pass address(0) for `points_` to
    ///         disable. The router must be set as a reporter on the points
    ///         contract for reports to land.
    function setPointsConfig(address points_, address usdc_) external onlyFeeToSetter {
        points = points_;
        pointsUsdc = usdc_;
        emit PointsConfigUpdated(points_, usdc_);
    }

    /// @notice Moderation registry (0 = enforcement disabled). Banned users
    ///         cannot swap or add liquidity; removeLiquidity stays open so a
    ///         ban can never trap LP principal.
    address public moderation;

    event ModerationUpdated(address indexed moderation);

    /// @notice Set the moderation registry (factory feeToSetter only, like
    ///         the other router admin functions). Pass address(0) to disable.
    function setModeration(address moderation_) external onlyFeeToSetter {
        moderation = moderation_;
        emit ModerationUpdated(moderation_);
    }

    function _checkNotBanned() internal view {
        address m = moderation;
        if (m != address(0) && IModeration(m).isBanned(msg.sender)) revert Banned();
    }

    /// @notice Alias view for the configured points contract.
    function pointsContract() external view returns (address) {
        return points;
    }

    // ------------------------------------------------------------------
    // Fee helpers — platform fee is ALWAYS collected in SOUL
    // ------------------------------------------------------------------

    /// @notice SOUL token used to collect the platform trading fee. Set by
    ///         the feeToSetter at deployment (`setSoulToken`); while unset
    ///         (or while `feeTo` is zero) no fee is charged, so quotes and
    ///         execution always agree.
    address public soul;

    event SoulTokenUpdated(address indexed soul);

    /// @notice Set the SOUL fee token (factory feeToSetter only).
    function setSoulToken(address soul_) external onlyFeeToSetter {
        soul = soul_;
        emit SoulTokenUpdated(soul_);
    }

    /// @dev Effective fee: zero while no fee recipient / SOUL token is
    ///      configured, so quotes and execution always agree.
    function _effectiveFeeBps() internal view returns (uint256) {
        return (ILuminaFactory(factory).feeTo() == address(0) || soul == address(0)) ? 0 : feeBps;
    }

    /// @dev Split a gross amount into (fee, net) at the effective bps.
    function _splitFee(uint256 gross) internal view returns (uint256 fee, uint256 net) {
        fee = (gross * _effectiveFeeBps()) / 10_000;
        net = gross - fee;
    }

    /// @dev Gross amount required so that, after the fee, `net` remains.
    ///      Rounds up.
    function _grossUp(uint256 net) internal view returns (uint256 gross) {
        uint256 bps = _effectiveFeeBps();
        if (bps == 0) return net;
        gross = (net * 10_000 + (10_000 - bps) - 1) / (10_000 - bps);
    }

    /// @dev Spot-convert `amount` of `token` into SOUL using pool reserves:
    ///      direct token/SOUL pair first, then via WETH, then via the
    ///      points tUSDC. Reverts SoulFeePairMissing if no route exists
    ///      (such a trade cannot price its SOUL fee and is blocked rather
    ///      than trading fee-free).
    ///      LIMIT: spot reserves can be skewed in shallow pools (donation
    ///      + sync, sandwich), which can shrink/grow the SOUL fee. The fee
    ///      is revenue, not user principal, and this is testnet; before
    ///      mainnet this must move to a TWAP/oracle. See SECURITY-AUDIT.
    function _spotToSoul(address token, uint256 amount) internal view returns (uint256) {
        if (amount == 0 || token == soul) return amount;
        address direct = ILuminaFactory(factory).getPair(token, soul);
        if (direct != address(0)) {
            (uint256 rIn, uint256 rOut) = LuminaLibrary.getReserves(factory, token, soul);
            return LuminaLibrary.quote(amount, rIn, rOut);
        }
        address[2] memory hubs = [WETH, pointsUsdc];
        for (uint256 i = 0; i < hubs.length; i++) {
            address hub = hubs[i];
            if (hub == address(0) || hub == token || hub == soul) continue;
            if (ILuminaFactory(factory).getPair(token, hub) == address(0)) continue;
            if (ILuminaFactory(factory).getPair(hub, soul) == address(0)) continue;
            (uint256 rIn1, uint256 rOut1) = LuminaLibrary.getReserves(factory, token, hub);
            uint256 hubAmount = LuminaLibrary.quote(amount, rIn1, rOut1);
            (uint256 rIn2, uint256 rOut2) = LuminaLibrary.getReserves(factory, hub, soul);
            return LuminaLibrary.quote(hubAmount, rIn2, rOut2);
        }
        revert SoulFeePairMissing();
    }

    /// @dev Collect the platform fee in SOUL from the payer's balance.
    ///      Reverts InsufficientSoulForFee if the payer holds too little
    ///      SOUL — the trade stops instead of silently skipping the fee.
    function _collectSoulFee(uint256 feeSoul) internal {
        if (feeSoul == 0) return;
        uint256 balance = IERC20Balance(soul).balanceOf(msg.sender);
        if (balance < feeSoul) revert InsufficientSoulForFee(feeSoul, balance);
        TransferHelper.safeTransferFrom(soul, msg.sender, ILuminaFactory(factory).feeTo(), feeSoul);
        emit FeeCollected(soul, feeSoul, msg.sender);
    }

    /// @dev Send the SOUL fee already held by this contract (taken from a
    ///      SOUL-output swap) to the project wallet.
    function _forwardSoulFee(uint256 feeSoul) internal {
        if (feeSoul == 0) return;
        TransferHelper.safeTransfer(soul, ILuminaFactory(factory).feeTo(), feeSoul);
        emit FeeCollected(soul, feeSoul, msg.sender);
    }

    // ------------------------------------------------------------------
    // Points reporting
    // ------------------------------------------------------------------

    /// @dev Best-effort volume reporting; never reverts the swap.
    ///
    ///      SECURITY (points farming): volume is reported ONLY when tUSDC is
    ///      the swap INPUT (path[0] == tUSDC), as the gross tUSDC amount the
    ///      user actually paid in (amounts[0], fee included). Earlier
    ///      spot-price conversion / tUSDC-output-leg reporting was
    ///      exploitable at near-zero cost: an attacker who is sole LP of a
    ///      shallow pair can donate tUSDC + sync() to inflate the spot
    ///      price (or seed a worthless-token/tUSDC pool skewed so a tiny
    ///      input buys a huge tUSDC "volume" leg), report arbitrarily large
    ///      volume, then burn LP to recover the donation. With tUSDC-in
    ///      only, reported volume is real tUSDC spent and the 2.5% router
    ///      fee is paid on every unit of it: farming points costs the 2.5% platform fee in SOUL on every
    ///      unit of volume (paid from the farmer's SOUL balance/output),
    ///      regardless of pool manipulation. Swaps that do not start with
    ///      tUSDC earn no volume points.
    function _reportTrade(address[] memory path, uint256[] memory amounts) internal {
        address points_ = points;
        address usdc = pointsUsdc;
        if (points_ == address(0) || usdc == address(0)) return;
        if (path[0] != usdc) return;
        uint256 volume = amounts[0];
        if (volume == 0) return;
        try ILuminaPoints(points_).reportTrade(msg.sender, volume) {} catch {}
    }

    // ------------------------------------------------------------------
    // Liquidity
    // ------------------------------------------------------------------

    function _addLiquidity(
        address tokenA,
        address tokenB,
        uint256 amountADesired,
        uint256 amountBDesired,
        uint256 amountAMin,
        uint256 amountBMin
    ) internal returns (uint256 amountA, uint256 amountB) {
        if (ILuminaFactory(factory).getPair(tokenA, tokenB) == address(0)) {
            ILuminaFactory(factory).createPair(tokenA, tokenB);
        }
        (uint256 reserveA, uint256 reserveB) = LuminaLibrary.getReserves(factory, tokenA, tokenB);
        if (reserveA == 0 && reserveB == 0) {
            (amountA, amountB) = (amountADesired, amountBDesired);
        } else {
            uint256 amountBOptimal = LuminaLibrary.quote(amountADesired, reserveA, reserveB);
            if (amountBOptimal <= amountBDesired) {
                if (amountBOptimal < amountBMin) revert InsufficientBAmount();
                (amountA, amountB) = (amountADesired, amountBOptimal);
            } else {
                uint256 amountAOptimal = LuminaLibrary.quote(amountBDesired, reserveB, reserveA);
                // amountAOptimal <= amountADesired by construction
                if (amountAOptimal < amountAMin) revert InsufficientAAmount();
                (amountA, amountB) = (amountAOptimal, amountBDesired);
            }
        }
    }

    function addLiquidity(
        address tokenA,
        address tokenB,
        uint256 amountADesired,
        uint256 amountBDesired,
        uint256 amountAMin,
        uint256 amountBMin,
        address to,
        uint256 deadline
    ) external ensure(deadline) returns (uint256 amountA, uint256 amountB, uint256 liquidity) {
        _checkNotBanned();
        (amountA, amountB) = _addLiquidity(tokenA, tokenB, amountADesired, amountBDesired, amountAMin, amountBMin);
        address pair = LuminaLibrary.pairFor(factory, tokenA, tokenB);
        TransferHelper.safeTransferFrom(tokenA, msg.sender, pair, amountA);
        TransferHelper.safeTransferFrom(tokenB, msg.sender, pair, amountB);
        liquidity = ILuminaPair(pair).mint(to);
    }

    function addLiquidityETH(
        address token,
        uint256 amountTokenDesired,
        uint256 amountTokenMin,
        uint256 amountETHMin,
        address to,
        uint256 deadline
    ) external payable ensure(deadline) returns (uint256 amountToken, uint256 amountETH, uint256 liquidity) {
        _checkNotBanned();
        (amountToken, amountETH) = _addLiquidity(
            token,
            WETH,
            amountTokenDesired,
            msg.value,
            amountTokenMin,
            amountETHMin
        );
        address pair = LuminaLibrary.pairFor(factory, token, WETH);
        TransferHelper.safeTransferFrom(token, msg.sender, pair, amountToken);
        IWETH(WETH).deposit{value: amountETH}();
        TransferHelper.safeTransfer(WETH, pair, amountETH);
        liquidity = ILuminaPair(pair).mint(to);
        if (msg.value > amountETH) {
            TransferHelper.safeTransferETH(msg.sender, msg.value - amountETH); // refund dust ETH
        }
    }

    function removeLiquidity(
        address tokenA,
        address tokenB,
        uint256 liquidity,
        uint256 amountAMin,
        uint256 amountBMin,
        address to,
        uint256 deadline
    ) public ensure(deadline) returns (uint256 amountA, uint256 amountB) {
        address pair = LuminaLibrary.pairFor(factory, tokenA, tokenB);
        TransferHelper.safeTransferFrom(pair, msg.sender, pair, liquidity); // LP tokens to the pair
        (uint256 amount0, uint256 amount1) = ILuminaPair(pair).burn(to);
        (address token0, ) = LuminaLibrary.sortTokens(tokenA, tokenB);
        (amountA, amountB) = tokenA == token0 ? (amount0, amount1) : (amount1, amount0);
        if (amountA < amountAMin) revert InsufficientAAmount();
        if (amountB < amountBMin) revert InsufficientBAmount();
    }

    function removeLiquidityETH(
        address token,
        uint256 liquidity,
        uint256 amountTokenMin,
        uint256 amountETHMin,
        address to,
        uint256 deadline
    ) external ensure(deadline) returns (uint256 amountToken, uint256 amountETH) {
        (amountToken, amountETH) = removeLiquidity(
            token,
            WETH,
            liquidity,
            amountTokenMin,
            amountETHMin,
            address(this),
            deadline
        );
        TransferHelper.safeTransfer(token, to, amountToken);
        IWETH(WETH).withdraw(amountETH);
        TransferHelper.safeTransferETH(to, amountETH);
    }

    // ------------------------------------------------------------------
    // Swaps
    // ------------------------------------------------------------------

    /// @dev Requires the input amount to have already been sent to the
    ///      first pair. `amounts[0]` is the gross input; hop outputs are
    ///      `amounts[1..]`, except the final hop pays `finalGross` when
    ///      non-zero (SOUL-output swaps: pool pays gross, user gets net).
    function _swap(uint256[] memory amounts, address[] memory path, address _to, uint256 finalGross) internal {
        for (uint256 i = 0; i < path.length - 1; i++) {
            (address input, address output) = (path[i], path[i + 1]);
            (address token0, ) = LuminaLibrary.sortTokens(input, output);
            uint256 amountOut = (i == path.length - 2 && finalGross != 0) ? finalGross : amounts[i + 1];
            (uint256 amount0Out, uint256 amount1Out) = input == token0
                ? (uint256(0), amountOut)
                : (amountOut, uint256(0));
            address to = i < path.length - 2 ? LuminaLibrary.pairFor(factory, output, path[i + 2]) : _to;
            ILuminaPair(LuminaLibrary.pairFor(factory, input, output)).swap(amount0Out, amount1Out, to, "");
        }
    }

    /// @dev Exact-in amounts + SOUL fee. amounts[0] = gross input,
    ///      amounts[last] = net amount the user receives, `grossOut` =
    ///      what the final pool pays (== amounts[last] unless buying SOUL).
    function _getAmountsOut(
        uint256 amountIn,
        address[] memory path
    ) internal view returns (uint256[] memory amounts, uint256 feeSoul, uint256 grossOut) {
        if (path.length < 2) revert InvalidPath();
        uint256 bps = _effectiveFeeBps();
        if (bps == 0) {
            amounts = LuminaLibrary.getAmountsOut(factory, amountIn, path);
            return (amounts, 0, amounts[amounts.length - 1]);
        }
        if (path[0] == soul) {
            // Selling SOUL: fee from the input, net settles in pools.
            uint256 net;
            (feeSoul, net) = _splitFee(amountIn);
            amounts = LuminaLibrary.getAmountsOut(factory, net, path);
            amounts[0] = amountIn;
            grossOut = amounts[amounts.length - 1];
        } else {
            amounts = LuminaLibrary.getAmountsOut(factory, amountIn, path);
            grossOut = amounts[amounts.length - 1];
            if (path[path.length - 1] == soul) {
                // Buying SOUL: fee from the output.
                feeSoul = (grossOut * bps) / 10_000;
                amounts[amounts.length - 1] = grossOut - feeSoul;
            } else {
                // Other pairs: fee on top, priced in SOUL at spot.
                feeSoul = _spotToSoul(path[0], (amountIn * bps) / 10_000);
            }
        }
    }

    /// @dev Exact-out amounts + SOUL fee. amounts[0] = gross input the
    ///      user pays in path[0] (== netIn unless selling SOUL, where it
    ///      includes the fee), amounts[last] = exact net output wanted.
    function _getAmountsIn(
        uint256 amountOut,
        address[] memory path
    ) internal view returns (uint256[] memory amounts, uint256 netIn, uint256 feeSoul, uint256 grossOut) {
        if (path.length < 2) revert InvalidPath();
        uint256 bps = _effectiveFeeBps();
        grossOut = amountOut;
        if (bps != 0 && path[path.length - 1] == soul && path[0] != soul) {
            // Buying exact SOUL: pool must pay gross so user nets amountOut.
            grossOut = _grossUp(amountOut);
            feeSoul = grossOut - amountOut;
            amounts = LuminaLibrary.getAmountsIn(factory, grossOut, path);
            netIn = amounts[0];
            amounts[amounts.length - 1] = amountOut;
            return (amounts, netIn, feeSoul, grossOut);
        }
        amounts = LuminaLibrary.getAmountsIn(factory, amountOut, path);
        netIn = amounts[0];
        if (bps == 0) return (amounts, netIn, 0, grossOut);
        if (path[0] == soul) {
            amounts[0] = _grossUp(netIn);
            feeSoul = amounts[0] - netIn;
        } else {
            feeSoul = _spotToSoul(path[0], (netIn * bps) / 10_000);
        }
    }

    /// @dev Fund the first pair + collect the SOUL fee (except SOUL-output
    ///      swaps, where the fee comes out of the output in _deliver).
    ///      `payIn` is what reaches the pool in path[0] terms; for ETH-in
    ///      paths the caller wraps `payIn` wei instead of transferFrom.
    function _collectAndFund(
        address[] memory path,
        uint256 feeSoul,
        uint256 payIn,
        bool ethIn
    ) internal {
        bool soulOut = path[path.length - 1] == soul && path[0] != soul;
        if (!soulOut) _collectSoulFee(feeSoul);
        address pair = LuminaLibrary.pairFor(factory, path[0], path[1]);
        if (ethIn) {
            IWETH(WETH).deposit{value: payIn}();
            TransferHelper.safeTransfer(WETH, pair, payIn);
        } else {
            TransferHelper.safeTransferFrom(path[0], msg.sender, pair, payIn);
        }
    }

    /// @dev Run the hops and deliver the net output (ETH unwrap and
    ///      SOUL-output fee split handled here).
    function _deliver(
        uint256[] memory amounts,
        address[] memory path,
        address to,
        uint256 feeSoul,
        uint256 grossOut,
        bool ethOut
    ) internal {
        bool soulOut = path[path.length - 1] == soul && path[0] != soul;
        if (soulOut) {
            _swap(amounts, path, address(this), grossOut);
            _forwardSoulFee(feeSoul);
            TransferHelper.safeTransfer(soul, to, amounts[amounts.length - 1]);
        } else if (ethOut) {
            _swap(amounts, path, address(this), 0);
            IWETH(WETH).withdraw(amounts[amounts.length - 1]);
            TransferHelper.safeTransferETH(to, amounts[amounts.length - 1]);
        } else {
            _swap(amounts, path, to, 0);
        }
    }

    function swapExactTokensForTokens(
        uint256 amountIn,
        uint256 amountOutMin,
        address[] calldata path,
        address to,
        uint256 deadline
    ) external ensure(deadline) returns (uint256[] memory amounts) {
        _checkNotBanned();
        uint256 feeSoul;
        uint256 grossOut;
        (amounts, feeSoul, grossOut) = _getAmountsOut(amountIn, path);
        if (amounts[amounts.length - 1] < amountOutMin) revert InsufficientOutputAmount();
        uint256 payIn = path[0] == soul ? amountIn - feeSoul : amountIn;
        _collectAndFund(path, feeSoul, payIn, false);
        _deliver(amounts, path, to, feeSoul, grossOut, false);
        _reportTrade(path, amounts);
    }

    function swapTokensForExactTokens(
        uint256 amountOut,
        uint256 amountInMax,
        address[] calldata path,
        address to,
        uint256 deadline
    ) external ensure(deadline) returns (uint256[] memory amounts) {
        _checkNotBanned();
        uint256 netIn;
        uint256 feeSoul;
        uint256 grossOut;
        (amounts, netIn, feeSoul, grossOut) = _getAmountsIn(amountOut, path);
        if (amounts[0] > amountInMax) revert ExcessiveInputAmount();
        _collectAndFund(path, feeSoul, netIn, false);
        _deliver(amounts, path, to, feeSoul, grossOut, false);
        _reportTrade(path, amounts);
    }

    function swapExactETHForTokens(
        uint256 amountOutMin,
        address[] calldata path,
        address to,
        uint256 deadline
    ) external payable ensure(deadline) returns (uint256[] memory amounts) {
        _checkNotBanned();
        if (path[0] != WETH) revert InvalidPath();
        uint256 feeSoul;
        uint256 grossOut;
        (amounts, feeSoul, grossOut) = _getAmountsOut(msg.value, path);
        if (amounts[amounts.length - 1] < amountOutMin) revert InsufficientOutputAmount();
        _collectAndFund(path, feeSoul, msg.value, true);
        _deliver(amounts, path, to, feeSoul, grossOut, false);
        _reportTrade(path, amounts);
    }

    function swapETHForExactTokens(
        uint256 amountOut,
        address[] calldata path,
        address to,
        uint256 deadline
    ) external payable ensure(deadline) returns (uint256[] memory amounts) {
        _checkNotBanned();
        if (path[0] != WETH) revert InvalidPath();
        uint256 netIn;
        uint256 feeSoul;
        uint256 grossOut;
        (amounts, netIn, feeSoul, grossOut) = _getAmountsIn(amountOut, path);
        if (amounts[0] > msg.value) revert ExcessiveInputAmount();
        _collectAndFund(path, feeSoul, netIn, true);
        _deliver(amounts, path, to, feeSoul, grossOut, false);
        if (msg.value > amounts[0]) {
            TransferHelper.safeTransferETH(msg.sender, msg.value - amounts[0]); // refund excess ETH
        }
        _reportTrade(path, amounts);
    }

    function swapExactTokensForETH(
        uint256 amountIn,
        uint256 amountOutMin,
        address[] calldata path,
        address to,
        uint256 deadline
    ) external ensure(deadline) returns (uint256[] memory amounts) {
        _checkNotBanned();
        if (path[path.length - 1] != WETH) revert InvalidPath();
        uint256 feeSoul;
        uint256 grossOut;
        (amounts, feeSoul, grossOut) = _getAmountsOut(amountIn, path);
        if (amounts[amounts.length - 1] < amountOutMin) revert InsufficientOutputAmount();
        uint256 payIn = path[0] == soul ? amountIn - feeSoul : amountIn;
        _collectAndFund(path, feeSoul, payIn, false);
        _deliver(amounts, path, to, feeSoul, grossOut, true);
        _reportTrade(path, amounts);
    }

    function swapTokensForExactETH(
        uint256 amountOut,
        uint256 amountInMax,
        address[] calldata path,
        address to,
        uint256 deadline
    ) external ensure(deadline) returns (uint256[] memory amounts) {
        _checkNotBanned();
        if (path[path.length - 1] != WETH) revert InvalidPath();
        uint256 netIn;
        uint256 feeSoul;
        uint256 grossOut;
        (amounts, netIn, feeSoul, grossOut) = _getAmountsIn(amountOut, path);
        if (amounts[0] > amountInMax) revert ExcessiveInputAmount();
        _collectAndFund(path, feeSoul, netIn, false);
        _deliver(amounts, path, to, feeSoul, grossOut, true);
        _reportTrade(path, amounts);
    }

    // ------------------------------------------------------------------
    // Pricing views (fee included, matching execution)
    // ------------------------------------------------------------------

    function quote(uint256 amountA, uint256 reserveA, uint256 reserveB) external pure returns (uint256 amountB) {
        return LuminaLibrary.quote(amountA, reserveA, reserveB);
    }

    /// @notice Output for a gross exact input, after the trading fee
    ///         (single-pool helper; assumes the input is SOUL).
    function getAmountOut(
        uint256 amountIn,
        uint256 reserveIn,
        uint256 reserveOut
    ) external view returns (uint256 amountOut) {
        (, uint256 net) = _splitFee(amountIn);
        return LuminaLibrary.getAmountOut(net, reserveIn, reserveOut);
    }

    /// @notice Gross input required for an exact output, fee included
    ///         (single-pool helper; assumes the input is SOUL).
    function getAmountIn(
        uint256 amountOut,
        uint256 reserveIn,
        uint256 reserveOut
    ) external view returns (uint256 amountIn) {
        return _grossUp(LuminaLibrary.getAmountIn(amountOut, reserveIn, reserveOut));
    }

    /// @notice Net amounts for an exact input, SOUL fee included.
    function getAmountsOut(
        uint256 amountIn,
        address[] calldata path
    ) external view returns (uint256[] memory amounts) {
        (amounts, , ) = _getAmountsOut(amountIn, path);
    }

    /// @notice SOUL platform fee for an exact-input swap (for UI confirm).
    function getSoulFeeExactIn(uint256 amountIn, address[] calldata path) external view returns (uint256 feeSoul) {
        (, feeSoul, ) = _getAmountsOut(amountIn, path);
    }

    function getAmountsIn(
        uint256 amountOut,
        address[] calldata path
    ) external view returns (uint256[] memory amounts) {
        (amounts, , , ) = _getAmountsIn(amountOut, path);
    }
}
