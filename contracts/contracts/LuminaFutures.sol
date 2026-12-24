// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

interface IMintable {
    function mint(address to, uint256 amount) external;
}
interface IFuturesPoints {
    function awardPoints(address user, uint256 amount, string calldata reason) external;
}

/// @title LuminaFutures — perpetual futures on Robinhood Chain testnet.
/// @notice 20 markets (gold XAU, BTC, ETH, ...), margin in a mintable
///         test USDT (6 decimals). The vault is practically unlimited:
///         it starts with a virtual reserve above one trillion USDT and
///         profits are minted at payout time, so a winner always gets
///         paid; losses and fees flow into the vault reserve.
///         Faucet: 1,000 USDT per wallet per 24h, minted on claim.
///         Open/close are real transactions with a 0.05% notional fee
///         each way. Stop-loss / take-profit / liquidation can be
///         triggered by anyone once the oracle price crosses them.
///         Volume points: every cumulative 50,000 USDT of open+close
///         notional earns 10 points (internal ledger, and forwarded to
///         LuminaPoints when this contract is an authorized minter).
/// @dev Prices are set by an oracle role (owner by default) and must
///      be kept synced with the live market by a keeper calling
///      setPrices (contracts/scripts/futures-price-keeper.mjs) or the
///      owner's one-click sync page. A market order therefore fills
///      at the live price, never at a stale reference price: opening
///      (and settling / editing SL-TP) reverts with StalePrice when
///      the market's price is older than maxPriceAge. The constructor
///      seed prices are unsynced references (priceUpdatedAt = 0), so
///      trading stays locked until the first oracle sync. This is a
///      testnet design: never use a mint-on-profit vault or a single
///      price setter with real assets.
contract LuminaFutures is Ownable, Pausable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    uint256 public constant PRICE_DECIMALS = 1e8;
    uint256 public constant FAUCET_AMOUNT = 1_000e6; // 1,000 USDT
    uint256 public constant FAUCET_COOLDOWN = 24 hours;
    uint256 public constant FEE_BPS = 5; // 0.05% of notional, open + close
    uint256 public constant MAX_LEVERAGE = 150;
    uint256 public constant MAINTENANCE_BPS = 50; // 0.5% of notional
    uint256 public constant VOLUME_THRESHOLD = 50_000e6; // 50,000 USDT
    uint256 public constant POINTS_PER_THRESHOLD = 10;
    /// v2: partial close + editable stop-loss/take-profit + live-price
    /// freshness (priceUpdatedAt / maxPriceAge / StalePrice). The UI
    /// probes VERSION() — the v1 deployment has no such function, so
    /// the probe reverts there and the new buttons stay locked with
    /// an honest note until the owner redeploys.
    uint256 public constant VERSION = 2;
    /// A market price older than this (seconds) is stale: opens and
    /// settles revert instead of filling at an old price. The keeper
    /// syncs far more often than this; 0 disables the guard
    /// (owner-only emergency switch, e.g. keeper outage).
    uint256 public maxPriceAge = 300;
    /// Virtual vault reserve: above one trillion USDT.
    int256 public vaultReserve = int256(1_000_000_000_000e6);

    IERC20 public immutable usdt;
    address public pointsContract;
    mapping(address => bool) public isOracle;

    struct Market {
        string symbol;
        uint256 price; // PRICE_DECIMALS
        bool active;
    }
    Market[] public markets;
    /// Last oracle sync per market (block.timestamp); 0 = never
    /// synced, the seed reference price must not be traded on.
    uint256[] public priceUpdatedAt;

    struct Position {
        address owner;
        uint256 marketId;
        bool isLong;
        uint256 margin; // USDT 6dec locked
        uint256 leverage;
        uint256 entryPrice; // PRICE_DECIMALS
        uint256 qty; // 1e18 coin units
        uint256 stopLoss; // PRICE_DECIMALS, 0 = none
        uint256 takeProfit; // PRICE_DECIMALS, 0 = none
        uint256 openedAt;
        bool open;
    }
    Position[] public positions;

    mapping(address => uint256) public balance; // available USDT 6dec
    mapping(address => uint256) public lastFaucetAt;
    mapping(address => uint256) public cumulativeVolume;
    mapping(address => uint256) public volumePoints;
    mapping(address => uint256) private _thresholdsAwarded;
    mapping(address => uint256[]) private _userPositions;

    event FaucetClaimed(address indexed user, uint256 amount);
    event Deposited(address indexed user, uint256 amount);
    event Withdrawn(address indexed user, uint256 amount);
    event InternalTransfer(address indexed from, address indexed to, uint256 amount);
    event PriceUpdated(uint256 indexed marketId, string symbol, uint256 price);
    event PositionOpened(uint256 indexed id, address indexed user, uint256 marketId, bool isLong, uint256 margin, uint256 leverage, uint256 entryPrice, uint256 fee);
    event PositionClosed(uint256 indexed id, address indexed user, uint256 exitPrice, int256 pnl, uint256 fee, uint256 payout, string reason);
    event PositionPartiallyClosed(uint256 indexed id, address indexed user, uint256 fractionBps, uint256 exitPrice, int256 pnl, uint256 fee, uint256 payout, uint256 remainingMargin);
    event StopLossTakeProfitUpdated(uint256 indexed id, address indexed user, uint256 stopLoss, uint256 takeProfit);
    event VolumePointsAwarded(address indexed user, uint256 points, uint256 cumulativeVolume);
    event OracleUpdated(address indexed oracle, bool allowed);
    event MaxPriceAgeUpdated(uint256 maxPriceAge);
    event PointsContractUpdated(address pointsContract);

    error ZeroAmount();
    error InsufficientBalance();
    error FaucetCooldown(uint256 readyAt);
    error BadMarket();
    error BadLeverage();
    error BadSlTp();
    error NotPositionOwner();
    error PositionNotOpen();
    error TriggerNotCrossed();
    error NotLiquidatable();
    error NotOracle();
    error BadFraction();
    error StalePrice(uint256 marketId, uint256 updatedAt);

    constructor(address usdt_, address owner_) Ownable(owner_) {
        require(usdt_ != address(0) && owner_ != address(0), "zero");
        usdt = IERC20(usdt_);
        isOracle[owner_] = true;
        // 20 markets, reference prices (USDT, 1e8).
        _addMarket("BTC", 97400e8); _addMarket("ETH", 3420e8);
        _addMarket("XAU", 2645e8); _addMarket("SOL", 214e8);
        _addMarket("XRP", 235000000); _addMarket("DOGE", 32000000);
        _addMarket("ADA", 98000000); _addMarket("LINK", 2240000000);
        _addMarket("AVAX", 3850000000); _addMarket("DOT", 710000000);
        _addMarket("POL", 46000000); _addMarket("LTC", 104e8);
        _addMarket("BCH", 452e8); _addMarket("NEAR", 505000000);
        _addMarket("UNI", 1360000000); _addMarket("ATOM", 680000000);
        _addMarket("XLM", 44000000); _addMarket("FIL", 520000000);
        _addMarket("ARB", 78000000); _addMarket("OP", 172000000);
    }

    function _addMarket(string memory symbol, uint256 price) internal {
        markets.push(Market(symbol, price, true));
        priceUpdatedAt.push(0); // seed reference, not a live sync
    }

    /// Revert when the market price is not a fresh live sync, so a
    /// market order can never fill at an old reference price.
    function _requireFreshPrice(uint256 marketId) internal view {
        if (maxPriceAge == 0) return;
        uint256 updatedAt = priceUpdatedAt[marketId];
        if (updatedAt == 0 || block.timestamp - updatedAt > maxPriceAge) {
            revert StalePrice(marketId, updatedAt);
        }
    }
    function setMaxPriceAge(uint256 maxPriceAge_) external onlyOwner {
        maxPriceAge = maxPriceAge_;
        emit MaxPriceAgeUpdated(maxPriceAge_);
    }
    function marketCount() external view returns (uint256) { return markets.length; }
    function positionCount() external view returns (uint256) { return positions.length; }
    function userPositionIds(address user) external view returns (uint256[] memory) {
        return _userPositions[user];
    }

    function setOracle(address oracle, bool allowed) external onlyOwner {
        isOracle[oracle] = allowed;
        emit OracleUpdated(oracle, allowed);
    }
    function setPointsContract(address points_) external onlyOwner {
        pointsContract = points_;
        emit PointsContractUpdated(points_);
    }
    function setPrice(uint256 marketId, uint256 price) external {
        if (!isOracle[msg.sender]) revert NotOracle();
        if (marketId >= markets.length || price == 0) revert BadMarket();
        markets[marketId].price = price;
        priceUpdatedAt[marketId] = block.timestamp;
        emit PriceUpdated(marketId, markets[marketId].symbol, price);
    }
    function setPrices(uint256[] calldata ids, uint256[] calldata prices) external {
        if (!isOracle[msg.sender]) revert NotOracle();
        require(ids.length == prices.length, "len");
        for (uint256 i = 0; i < ids.length; i++) {
            if (ids[i] >= markets.length || prices[i] == 0) revert BadMarket();
            markets[ids[i]].price = prices[i];
            priceUpdatedAt[ids[i]] = block.timestamp;
            emit PriceUpdated(ids[i], markets[ids[i]].symbol, prices[i]);
        }
    }
    function pause() external onlyOwner { _pause(); }
    function unpause() external onlyOwner { _unpause(); }

    /// 1,000 USDT every 24h, minted on claim into the internal balance.
    function claimFaucet() external whenNotPaused nonReentrant {
        uint256 readyAt = lastFaucetAt[msg.sender] + FAUCET_COOLDOWN;
        if (lastFaucetAt[msg.sender] != 0 && block.timestamp < readyAt) {
            revert FaucetCooldown(readyAt);
        }
        lastFaucetAt[msg.sender] = block.timestamp;
        IMintable(address(usdt)).mint(address(this), FAUCET_AMOUNT);
        balance[msg.sender] += FAUCET_AMOUNT;
        emit FaucetClaimed(msg.sender, FAUCET_AMOUNT);
    }

    function deposit(uint256 amount) external whenNotPaused nonReentrant {
        if (amount == 0) revert ZeroAmount();
        usdt.safeTransferFrom(msg.sender, address(this), amount);
        balance[msg.sender] += amount;
        emit Deposited(msg.sender, amount);
    }

    function withdraw(uint256 amount) external nonReentrant {
        if (amount == 0) revert ZeroAmount();
        if (balance[msg.sender] < amount) revert InsufficientBalance();
        balance[msg.sender] -= amount;
        // Mint-on-withdraw keeps payouts unlimited even after big wins.
        uint256 held = usdt.balanceOf(address(this));
        if (held < amount) IMintable(address(usdt)).mint(address(this), amount - held);
        usdt.safeTransfer(msg.sender, amount);
        emit Withdrawn(msg.sender, amount);
    }

    /// @notice Free internal transfer of futures balance to another
    /// account (withdraw-by-UID inside the platform): no platform fee,
    /// no token movement, instant. Withdrawing to the wallet itself
    /// stays withdraw() above (network gas applies there).
    function transferBalance(address to, uint256 amount) external whenNotPaused nonReentrant {
        if (amount == 0 || to == address(0) || to == msg.sender) revert ZeroAmount();
        if (balance[msg.sender] < amount) revert InsufficientBalance();
        balance[msg.sender] -= amount;
        balance[to] += amount;
        emit InternalTransfer(msg.sender, to, amount);
    }

    function openPosition(
        uint256 marketId, bool isLong, uint256 margin, uint256 leverage,
        uint256 stopLoss, uint256 takeProfit
    ) external whenNotPaused nonReentrant returns (uint256 id) {
        if (marketId >= markets.length || !markets[marketId].active) revert BadMarket();
        _requireFreshPrice(marketId);
        if (margin == 0) revert ZeroAmount();
        if (leverage < 1 || leverage > MAX_LEVERAGE) revert BadLeverage();
        uint256 price = markets[marketId].price;
        if (stopLoss != 0 && (isLong ? stopLoss >= price : stopLoss <= price)) revert BadSlTp();
        if (takeProfit != 0 && (isLong ? takeProfit <= price : takeProfit >= price)) revert BadSlTp();
        uint256 notional = margin * leverage;
        uint256 fee = (notional * FEE_BPS) / 10_000;
        if (balance[msg.sender] < margin + fee) revert InsufficientBalance();
        balance[msg.sender] -= margin + fee;
        vaultReserve += int256(fee);
        uint256 qty = (notional * 1e18 * PRICE_DECIMALS) / (price * 1e6);
        id = positions.length;
        positions.push(Position(msg.sender, marketId, isLong, margin, leverage,
            price, qty, stopLoss, takeProfit, block.timestamp, true));
        _userPositions[msg.sender].push(id);
        _recordVolume(msg.sender, notional);
        emit PositionOpened(id, msg.sender, marketId, isLong, margin, leverage, price, fee);
    }

    function closePosition(uint256 id) external nonReentrant {
        Position storage p = _openPosition(id);
        if (p.owner != msg.sender) revert NotPositionOwner();
        _close(id, "manual");
    }

    /// Close a fraction (basis points, 1..9999) of a position: the
    /// closed slice settles like a full close (PnL, 0.05% fee on the
    /// closed notional, payout to the internal balance, volume
    /// points on the closed entry notional); the rest stays open
    /// with margin and qty reduced by the same fraction, so entry
    /// price, leverage and liquidation price are unchanged.
    function closePositionPartial(uint256 id, uint256 fractionBps) external nonReentrant {
        Position storage p = _openPosition(id);
        if (p.owner != msg.sender) revert NotPositionOwner();
        if (fractionBps == 0 || fractionBps >= 10_000) revert BadFraction();
        _settle(id, fractionBps, "partial");
    }

    /// Edit (or clear with 0) stop-loss / take-profit after opening.
    /// Same validity rules as at open, checked against the current
    /// contract price, so a trigger can never be set already crossed.
    function setStopLossTakeProfit(
        uint256 id, uint256 stopLoss, uint256 takeProfit
    ) external nonReentrant {
        Position storage p = _openPosition(id);
        if (p.owner != msg.sender) revert NotPositionOwner();
        _requireFreshPrice(p.marketId);
        uint256 price = markets[p.marketId].price;
        if (stopLoss != 0 && (p.isLong ? stopLoss >= price : stopLoss <= price)) revert BadSlTp();
        if (takeProfit != 0 && (p.isLong ? takeProfit <= price : takeProfit >= price)) revert BadSlTp();
        p.stopLoss = stopLoss;
        p.takeProfit = takeProfit;
        emit StopLossTakeProfitUpdated(id, msg.sender, stopLoss, takeProfit);
    }

    /// Anyone can execute a crossed stop-loss / take-profit.
    function triggerClose(uint256 id) external nonReentrant {
        Position storage p = _openPosition(id);
        uint256 price = markets[p.marketId].price;
        bool sl = p.stopLoss != 0 && (p.isLong ? price <= p.stopLoss : price >= p.stopLoss);
        bool tp = p.takeProfit != 0 && (p.isLong ? price >= p.takeProfit : price <= p.takeProfit);
        if (!sl && !tp) revert TriggerNotCrossed();
        _close(id, sl ? "stopLoss" : "takeProfit");
    }

    /// Anyone can liquidate when losses eat the margin to maintenance.
    function liquidate(uint256 id) external nonReentrant {
        Position storage p = _openPosition(id);
        if (!_isLiquidatable(id)) revert NotLiquidatable();
        _close(id, "liquidation");
    }

    function pnlOf(uint256 id) public view returns (int256) {
        Position storage p = positions[id];
        uint256 price = markets[p.marketId].price;
        int256 diff = p.isLong
            ? int256(price) - int256(p.entryPrice)
            : int256(p.entryPrice) - int256(price);
        // qty(1e18) * diff(1e8) / 1e18 / 1e8 * 1e6 = USDT 6dec
        return (int256(p.qty) * diff) / int256(1e20);
    }

    function liquidationPrice(uint256 id) public view returns (uint256) {
        Position storage p = positions[id];
        uint256 notional = p.margin * p.leverage;
        uint256 maintenance = (notional * MAINTENANCE_BPS) / 10_000;
        if (p.margin <= maintenance) return p.entryPrice;
        uint256 bufferUsdt = p.margin - maintenance; // 6dec
        uint256 bufferPrice = (bufferUsdt * 1e20) / p.qty; // 1e8
        if (p.isLong) {
            return p.entryPrice > bufferPrice ? p.entryPrice - bufferPrice : 0;
        }
        return p.entryPrice + bufferPrice;
    }

    function _isLiquidatable(uint256 id) internal view returns (bool) {
        Position storage p = positions[id];
        uint256 price = markets[p.marketId].price;
        uint256 liq = liquidationPrice(id);
        return p.isLong ? price <= liq : price >= liq;
    }

    function _openPosition(uint256 id) internal view returns (Position storage p) {
        require(id < positions.length, "bad id");
        p = positions[id];
        if (!p.open) revert PositionNotOpen();
    }

    function _close(uint256 id, string memory reason) internal {
        _settle(id, 10_000, reason);
    }

    /// Settle fractionBps of a position at the current contract
    /// price. 10_000 = full close (manual / trigger / liquidation).
    function _settle(uint256 id, uint256 fractionBps, string memory reason) internal {
        Position storage p = positions[id];
        // Settle at the live price too: no exit (manual, partial,
        // trigger or liquidation) at a stale reference price. If
        // the keeper is down the owner syncs once or disables the
        // guard with setMaxPriceAge(0).
        _requireFreshPrice(p.marketId);
        uint256 price = markets[p.marketId].price;
        bool full = fractionBps >= 10_000;
        uint256 marginClosed = full ? p.margin : (p.margin * fractionBps) / 10_000;
        uint256 qtyClosed = full ? p.qty : (p.qty * fractionBps) / 10_000;
        if (marginClosed == 0 || qtyClosed == 0) revert ZeroAmount();
        int256 pnl = (int256(qtyClosed) * (p.isLong
            ? int256(price) - int256(p.entryPrice)
            : int256(p.entryPrice) - int256(price))) / int256(1e20);
        uint256 fee = keccak256(bytes(reason)) == keccak256("liquidation") ? 0
            : ((qtyClosed * price * 1e6) / (1e18 * PRICE_DECIMALS) * FEE_BPS) / 10_000;
        uint256 payout = int256(marginClosed) + pnl > int256(fee)
            ? uint256(int256(marginClosed) + pnl - int256(fee)) : 0;
        // Vault accounting: losses + fees in, profits out (minted).
        vaultReserve += int256(marginClosed) + int256(fee) - int256(payout);
        if (full) {
            p.open = false;
        } else {
            p.margin -= marginClosed;
            p.qty -= qtyClosed;
        }
        if (payout > 0) {
            // Mint the payout so other users' balances stay backed.
            IMintable(address(usdt)).mint(address(this), payout);
            balance[p.owner] += payout;
        }
        _recordVolume(p.owner, marginClosed * p.leverage);
        _emitSettled(id, fractionBps, price, pnl, fee, payout, reason);
    }

    function _emitSettled(
        uint256 id, uint256 fractionBps, uint256 price, int256 pnl,
        uint256 fee, uint256 payout, string memory reason
    ) internal {
        Position storage p = positions[id];
        if (fractionBps >= 10_000) {
            emit PositionClosed(id, p.owner, price, pnl, fee, payout, reason);
        } else {
            emit PositionPartiallyClosed(
                id, p.owner, fractionBps, price, pnl, fee, payout, p.margin);
        }
    }

    function _recordVolume(address user, uint256 notional) internal {
        cumulativeVolume[user] += notional;
        uint256 thresholds = cumulativeVolume[user] / VOLUME_THRESHOLD;
        if (thresholds > _thresholdsAwarded[user]) {
            uint256 points = (thresholds - _thresholdsAwarded[user]) * POINTS_PER_THRESHOLD;
            _thresholdsAwarded[user] = thresholds;
            volumePoints[user] += points;
            emit VolumePointsAwarded(user, points, cumulativeVolume[user]);
            if (pointsContract != address(0)) {
                try IFuturesPoints(pointsContract).awardPoints(user, points, "futures") {} catch {}
            }
        }
    }
}
