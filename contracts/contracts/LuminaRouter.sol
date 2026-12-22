// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ILuminaFactory} from "./interfaces/ILuminaFactory.sol";
import {ILuminaPair} from "./interfaces/ILuminaPair.sol";
import {ILuminaPoints} from "./interfaces/ILuminaPoints.sol";
import {IWETH} from "./interfaces/IWETH.sol";
import {IModeration} from "./interfaces/IModeration.sol";
import {LuminaLibrary} from "./libraries/LuminaLibrary.sol";
import {TransferHelper} from "./libraries/TransferHelper.sol";

/// @title LuminaRouter
/// @notice User-facing entry point for adding/removing liquidity and swapping
///         on LuminaPair pools, with deadline and slippage protection and
///         native-ETH handling via WETH. Uniswap-v2-style, own implementation.
///         Fee-on-transfer tokens are NOT supported.
///
///         Trading fee: `feeBps` (default 250 = 2.5%, hard cap
///         `MAX_FEE_BPS` = 500 = 5%) is deducted ONCE from the initial swap
///         input (including multi-hop paths) and sent to the factory's
///         `feeTo` project wallet; the remainder is swapped. There is no
///         pair-level LP fee. If `feeTo` is the zero address no fee is
///         charged. `getAmountsOut`/`getAmountsIn` include the fee, so
///         quotes match execution: for exact-in, `amounts[0]` is the gross
///         input (fee included); for exact-out, `amounts[0]` is the gross
///         input required (net pool input grossed up for the fee). ETH-in
///         paths take the fee in native ETH; `FeeCollected` reports the
///         input token (`path[0]`, i.e. WETH for ETH-in paths).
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
    // Fee helpers
    // ------------------------------------------------------------------

    /// @dev Effective fee: zero while no fee recipient is configured, so
    ///      quotes and execution always agree.
    function _effectiveFeeBps() internal view returns (uint256) {
        return ILuminaFactory(factory).feeTo() == address(0) ? 0 : feeBps;
    }

    /// @dev Split a gross exact-in amount into (fee, net-to-pool).
    function _splitFee(uint256 gross) internal view returns (uint256 fee, uint256 net) {
        fee = (gross * _effectiveFeeBps()) / 10_000;
        net = gross - fee;
    }

    /// @dev Gross input required so that, after the fee, `net` reaches the
    ///      pool. Rounds up.
    function _grossUp(uint256 net) internal view returns (uint256 gross) {
        uint256 bps = _effectiveFeeBps();
        if (bps == 0) return net;
        gross = (net * 10_000 + (10_000 - bps) - 1) / (10_000 - bps);
    }

    /// @dev Take the fee in an ERC20 input token from the payer.
    function _collectTokenFee(address token, uint256 fee) internal {
        if (fee == 0) return;
        TransferHelper.safeTransferFrom(token, msg.sender, ILuminaFactory(factory).feeTo(), fee);
        emit FeeCollected(token, fee, msg.sender);
    }

    /// @dev Take the fee in native ETH (already held by this contract from
    ///      msg.value). Reported under the WETH token address.
    function _collectEthFee(uint256 fee) internal {
        if (fee == 0) return;
        TransferHelper.safeTransferETH(ILuminaFactory(factory).feeTo(), fee);
        emit FeeCollected(WETH, fee, msg.sender);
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
    ///      fee is paid on every unit of it: farming 100 points (10,000
    ///      tUSDC volume) costs >= 250 tUSDC in fees (500 round-trip),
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

    /// @dev Requires the net input amount to have already been sent to the
    ///      first pair. `amounts[0]` is the gross input (fee included);
    ///      only `amounts[1..]` (hop outputs) are consumed here.
    function _swap(uint256[] memory amounts, address[] memory path, address _to) internal {
        for (uint256 i = 0; i < path.length - 1; i++) {
            (address input, address output) = (path[i], path[i + 1]);
            (address token0, ) = LuminaLibrary.sortTokens(input, output);
            uint256 amountOut = amounts[i + 1];
            (uint256 amount0Out, uint256 amount1Out) = input == token0
                ? (uint256(0), amountOut)
                : (amountOut, uint256(0));
            address to = i < path.length - 2 ? LuminaLibrary.pairFor(factory, output, path[i + 2]) : _to;
            ILuminaPair(LuminaLibrary.pairFor(factory, input, output)).swap(amount0Out, amount1Out, to, "");
        }
    }

    /// @dev Exact-in amounts with the fee applied to the initial input.
    ///      amounts[0] = gross input; amounts[1] is priced off the net.
    function _getAmountsOut(uint256 amountIn, address[] memory path) internal view returns (uint256[] memory amounts) {
        if (path.length < 2) revert InvalidPath();
        (, uint256 net) = _splitFee(amountIn);
        amounts = LuminaLibrary.getAmountsOut(factory, net, path);
        amounts[0] = amountIn;
    }

    /// @dev Exact-out amounts with the fee grossed up into the initial
    ///      input. amounts[0] = gross input; `netIn` is what the first
    ///      pool must receive. Intermediate amounts are hop outputs.
    function _getAmountsIn(
        uint256 amountOut,
        address[] memory path
    ) internal view returns (uint256[] memory amounts, uint256 netIn) {
        if (path.length < 2) revert InvalidPath();
        amounts = LuminaLibrary.getAmountsIn(factory, amountOut, path);
        netIn = amounts[0];
        amounts[0] = _grossUp(netIn);
    }

    function swapExactTokensForTokens(
        uint256 amountIn,
        uint256 amountOutMin,
        address[] calldata path,
        address to,
        uint256 deadline
    ) external ensure(deadline) returns (uint256[] memory amounts) {
        _checkNotBanned();
        amounts = _getAmountsOut(amountIn, path);
        if (amounts[amounts.length - 1] < amountOutMin) revert InsufficientOutputAmount();
        (uint256 fee, uint256 net) = _splitFee(amountIn);
        _collectTokenFee(path[0], fee);
        TransferHelper.safeTransferFrom(path[0], msg.sender, LuminaLibrary.pairFor(factory, path[0], path[1]), net);
        _swap(amounts, path, to);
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
        (amounts, netIn) = _getAmountsIn(amountOut, path);
        if (amounts[0] > amountInMax) revert ExcessiveInputAmount();
        _collectTokenFee(path[0], amounts[0] - netIn);
        TransferHelper.safeTransferFrom(path[0], msg.sender, LuminaLibrary.pairFor(factory, path[0], path[1]), netIn);
        _swap(amounts, path, to);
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
        amounts = _getAmountsOut(msg.value, path);
        if (amounts[amounts.length - 1] < amountOutMin) revert InsufficientOutputAmount();
        (uint256 fee, uint256 net) = _splitFee(msg.value);
        _collectEthFee(fee);
        IWETH(WETH).deposit{value: net}();
        TransferHelper.safeTransfer(WETH, LuminaLibrary.pairFor(factory, path[0], path[1]), net);
        _swap(amounts, path, to);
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
        (amounts, netIn) = _getAmountsIn(amountOut, path);
        if (amounts[0] > msg.value) revert ExcessiveInputAmount();
        _collectEthFee(amounts[0] - netIn);
        IWETH(WETH).deposit{value: netIn}();
        TransferHelper.safeTransfer(WETH, LuminaLibrary.pairFor(factory, path[0], path[1]), netIn);
        _swap(amounts, path, to);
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
        amounts = _getAmountsOut(amountIn, path);
        if (amounts[amounts.length - 1] < amountOutMin) revert InsufficientOutputAmount();
        (uint256 fee, uint256 net) = _splitFee(amountIn);
        _collectTokenFee(path[0], fee);
        TransferHelper.safeTransferFrom(path[0], msg.sender, LuminaLibrary.pairFor(factory, path[0], path[1]), net);
        _swap(amounts, path, address(this));
        IWETH(WETH).withdraw(amounts[amounts.length - 1]);
        TransferHelper.safeTransferETH(to, amounts[amounts.length - 1]);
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
        (amounts, netIn) = _getAmountsIn(amountOut, path);
        if (amounts[0] > amountInMax) revert ExcessiveInputAmount();
        _collectTokenFee(path[0], amounts[0] - netIn);
        TransferHelper.safeTransferFrom(path[0], msg.sender, LuminaLibrary.pairFor(factory, path[0], path[1]), netIn);
        _swap(amounts, path, address(this));
        IWETH(WETH).withdraw(amounts[amounts.length - 1]);
        TransferHelper.safeTransferETH(to, amounts[amounts.length - 1]);
        _reportTrade(path, amounts);
    }

    // ------------------------------------------------------------------
    // Pricing views (fee included, matching execution)
    // ------------------------------------------------------------------

    function quote(uint256 amountA, uint256 reserveA, uint256 reserveB) external pure returns (uint256 amountB) {
        return LuminaLibrary.quote(amountA, reserveA, reserveB);
    }

    /// @notice Output for a gross exact input, after the trading fee.
    function getAmountOut(
        uint256 amountIn,
        uint256 reserveIn,
        uint256 reserveOut
    ) external view returns (uint256 amountOut) {
        (, uint256 net) = _splitFee(amountIn);
        return LuminaLibrary.getAmountOut(net, reserveIn, reserveOut);
    }

    /// @notice Gross input required for an exact output, fee included.
    function getAmountIn(
        uint256 amountOut,
        uint256 reserveIn,
        uint256 reserveOut
    ) external view returns (uint256 amountIn) {
        return _grossUp(LuminaLibrary.getAmountIn(amountOut, reserveIn, reserveOut));
    }

    function getAmountsOut(
        uint256 amountIn,
        address[] calldata path
    ) external view returns (uint256[] memory amounts) {
        return _getAmountsOut(amountIn, path);
    }

    function getAmountsIn(
        uint256 amountOut,
        address[] calldata path
    ) external view returns (uint256[] memory amounts) {
        (amounts, ) = _getAmountsIn(amountOut, path);
    }
}
