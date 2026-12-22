// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {ILuminaPoints} from "./interfaces/ILuminaPoints.sol";
import {IModeration} from "./interfaces/IModeration.sol";

/// @title DailyCheckIn
/// @notice One check-in per UTC day, awarding LuminaPoints (this contract
///         must be a points minter; reason "checkin"). The user pays the
///         transaction gas; there is no fee to the protocol.
///
///         Streaks: checking in on consecutive UTC days increments the
///         streak; missing a day resets it to 1 on the next check-in.
///         Points follow a repeating 30-day cycle over the streak:
///         cycle day 7 and 15 pay `bonusMidPoints` (default 50), cycle
///         day 30 pays `bonus30Points` (default 100), every other cycle
///         day pays `basePoints` (default 10). So streak day 31 pays the
///         base rate again, day 37 pays the mid bonus, etc.
///
///         Pause blocks check-ins (existing streaks are unaffected except
///         that paused days count as missed days). Owner starts as the
///         project deployer (0xb8f3e17e51ba0fe1fe927a1a0c3f11000cc271f6);
///         move to a multisig before any mainnet use.
contract DailyCheckIn is Ownable, Pausable, ReentrancyGuard {
    error ZeroAddress();
    error AlreadyCheckedInToday();
    error InvalidStreakDay();
    error Banned();

    event CheckedIn(address indexed user, uint256 streak, uint256 cycleDay, uint256 points);
    event ScheduleUpdated(uint256 basePoints, uint256 bonusMidPoints, uint256 bonus30Points);
    event ModerationUpdated(address indexed moderation);

    ILuminaPoints public immutable pointsContract;

    uint256 public basePoints = 10;
    uint256 public bonusMidPoints = 50;
    uint256 public bonus30Points = 100;

    mapping(address => uint256) private _streak;
    /// @notice UTC day index (block.timestamp / 86400) of the last check-in,
    ///         0 = never checked in.
    mapping(address => uint256) public lastCheckInDay;
    mapping(address => uint256) public totalCheckIns;
    uint256 public totalCheckInsAll;

    constructor(address pointsContract_, address owner_) Ownable(owner_) {
        if (pointsContract_ == address(0)) revert ZeroAddress();
        pointsContract = ILuminaPoints(pointsContract_);
    }

    /// @notice Moderation registry (0 = enforcement disabled). Banned users
    ///         cannot check in (their streak decays as days are missed).
    address public moderation;

    function setModeration(address moderation_) external onlyOwner {
        moderation = moderation_;
        emit ModerationUpdated(moderation_);
    }

    function _today() internal view returns (uint256) {
        return block.timestamp / 1 days;
    }

    /// @notice Points earned on a given streak day (1-based), following the
    ///         30-day cycle.
    function pointsForStreakDay(uint256 streakDay) public view returns (uint256) {
        if (streakDay == 0) revert InvalidStreakDay();
        uint256 cycleDay = ((streakDay - 1) % 30) + 1;
        if (cycleDay == 30) return bonus30Points;
        if (cycleDay == 7 || cycleDay == 15) return bonusMidPoints;
        return basePoints;
    }

    /// @notice Live streak: 0 if the user never checked in or missed a day
    ///         (i.e. last check-in was before yesterday).
    function currentStreak(address user) public view returns (uint256) {
        uint256 last = lastCheckInDay[user];
        if (last == 0) return 0;
        uint256 today = _today();
        if (last == today || last == today - 1) return _streak[user];
        return 0;
    }

    /// @notice Whether the user can check in today (day rule only; also
    ///         check `paused()` — pause blocks check-ins).
    function canCheckInToday(address user) external view returns (bool) {
        return lastCheckInDay[user] != _today();
    }

    /// @notice Points the user's NEXT check-in would earn: today if they
    ///         have not checked in yet, otherwise tomorrow assuming the
    ///         streak continues.
    function nextReward(address user) external view returns (uint256) {
        uint256 last = lastCheckInDay[user];
        uint256 today = _today();
        uint256 nextStreak;
        if (last == today || last == today - 1) {
            nextStreak = _streak[user] + 1;
        } else {
            nextStreak = 1;
        }
        return pointsForStreakDay(nextStreak);
    }

    /// @notice Check in for today (UTC). Reverts if already checked in.
    function checkIn() external whenNotPaused nonReentrant {
        if (moderation != address(0) && IModeration(moderation).isBanned(msg.sender)) revert Banned();
        uint256 today = _today();
        uint256 last = lastCheckInDay[msg.sender];
        if (last == today) revert AlreadyCheckedInToday();
        uint256 streak = (last != 0 && last == today - 1) ? _streak[msg.sender] + 1 : 1;
        uint256 cycleDay = ((streak - 1) % 30) + 1;
        uint256 earned = pointsForStreakDay(streak);

        _streak[msg.sender] = streak;
        lastCheckInDay[msg.sender] = today;
        totalCheckIns[msg.sender] += 1;
        totalCheckInsAll += 1;

        if (earned > 0) {
            pointsContract.awardPoints(msg.sender, earned, "checkin");
        }
        emit CheckedIn(msg.sender, streak, cycleDay, earned);
    }

    function setSchedule(uint256 base, uint256 bonusMid, uint256 bonus30) external onlyOwner {
        basePoints = base;
        bonusMidPoints = bonusMid;
        bonus30Points = bonus30;
        emit ScheduleUpdated(base, bonusMid, bonus30);
    }

    function pause() external onlyOwner {
        _pause();
    }

    function unpause() external onlyOwner {
        _unpause();
    }
}
