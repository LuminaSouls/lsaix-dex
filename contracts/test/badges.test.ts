import { expect } from "chai";
import { ethers } from "hardhat";
import { loadFixture, time } from "@nomicfoundation/hardhat-toolbox/network-helpers";

const ETH = (n: string) => ethers.parseEther(n);
const USDC = (n: string) => ethers.parseUnits(n, 6);
const DAY = 86400;

// ConditionType enum values (LuminaBadges)
const COND = {
  PointsReached: 0,
  StreakDays: 1,
  TradeVolume: 2,
  StakeAmount: 3,
  PresaleParticipation: 4,
  LeaderboardRank: 5,
  ManualWhitelist: 6,
  FirstCheckIn: 7,
};

async function badgesFixture() {
  const [owner, alice, bob, carol, feeTo] = await ethers.getSigners();
  const soul = await ethers.deployContract("SoulToken", [owner.address]);
  const points = await ethers.deployContract("LuminaPoints", [owner.address]);
  const staking = await ethers.deployContract("LuminaStaking", [
    await soul.getAddress(),
    await points.getAddress(),
    owner.address,
  ]);
  const checkIn = await ethers.deployContract("DailyCheckIn", [await points.getAddress(), owner.address]);
  const moderation = await ethers.deployContract("Moderation", [owner.address]);
  const weth = await ethers.deployContract("WETH");
  const factory = await ethers.deployContract("LuminaFactory", [owner.address]);
  const router = await ethers.deployContract("LuminaRouter", [await factory.getAddress(), await weth.getAddress()]);
  const locker = await ethers.deployContract("LpLocker");
  const launchpad = await ethers.deployContract("Launchpad", [
    await factory.getAddress(),
    await router.getAddress(),
    await weth.getAddress(),
    await locker.getAddress(),
    feeTo.address,
    owner.address,
  ]);
  const badges = await ethers.deployContract("LuminaBadges", [owner.address, feeTo.address]);

  await points.setMinter(await checkIn.getAddress(), true);
  await points.setReporter(owner.address, true);
  await badges.setConfig(
    await points.getAddress(),
    await checkIn.getAddress(),
    await staking.getAddress(),
    await launchpad.getAddress(),
    await moderation.getAddress(),
    feeTo.address
  );

  const addrs = {
    soul: await soul.getAddress(),
    points: await points.getAddress(),
    staking: await staking.getAddress(),
    checkIn: await checkIn.getAddress(),
    moderation: await moderation.getAddress(),
    launchpad: await launchpad.getAddress(),
    badges: await badges.getAddress(),
  };
  return { owner, alice, bob, carol, feeTo, soul, points, staking, checkIn, moderation, launchpad, badges, addrs };
}

type Fixture = Awaited<ReturnType<typeof badgesFixture>>;

/** Create a badge with defaults (manual whitelist, free, unlimited, open, active). */
async function createBadge(f: Fixture, overrides: Record<string, unknown> = {}): Promise<bigint> {
  const args = {
    name: "Test Badge",
    description: "A badge for tests",
    imageURI: "https://luminasouls.xyz/badges/test.webp",
    metadataHash: ethers.ZeroHash,
    conditionType: COND.ManualWhitelist,
    threshold: 0n,
    claimPriceWei: 0n,
    maxSupply: 0n,
    claimStart: 0n,
    claimEnd: 0n,
    active: true,
    ...overrides,
  };
  await f.badges.createBadge(
    args.name as string,
    args.description as string,
    args.imageURI as string,
    args.metadataHash as string,
    args.conditionType as number,
    args.threshold as bigint,
    args.claimPriceWei as bigint,
    args.maxSupply as bigint,
    args.claimStart as bigint,
    args.claimEnd as bigint,
    args.active as boolean
  );
  return f.badges.badgeCount();
}

describe("LuminaBadges", function () {
  it("creates badges admin-only, with event, getBadge tuple and uri", async function () {
    const f = await loadFixture(badgesFixture);
    await expect(
      f.badges
        .connect(f.alice)
        .createBadge("X", "d", "img", ethers.ZeroHash, COND.ManualWhitelist, 0, 0, 0, 0, 0, true)
    ).to.be.revertedWithCustomError(f.badges, "OwnableUnauthorizedAccount");

    const hash = ethers.keccak256(ethers.toUtf8Bytes("metadata"));
    await expect(
      f.badges.createBadge(
        "First Day / اليوم الأول",
        "First check-in",
        "https://luminasouls.xyz/badges/first-day.webp",
        hash,
        COND.FirstCheckIn,
        1,
        ETH("0.001"),
        0,
        0,
        0,
        true
      )
    )
      .to.emit(f.badges, "BadgeCreated")
      .withArgs(1n, "First Day / اليوم الأول", COND.FirstCheckIn, 1n, ETH("0.001"));

    expect(await f.badges.badgeCount()).to.equal(1n);
    const b = await f.badges.getBadge(1);
    expect(b.name).to.equal("First Day / اليوم الأول");
    expect(b.description).to.equal("First check-in");
    expect(b.imageURI).to.equal("https://luminasouls.xyz/badges/first-day.webp");
    expect(b.metadataHash).to.equal(hash);
    expect(b.conditionType).to.equal(BigInt(COND.FirstCheckIn));
    expect(b.threshold).to.equal(1n);
    expect(b.claimPriceWei).to.equal(ETH("0.001"));
    expect(b.maxSupply).to.equal(0n);
    expect(b.minted).to.equal(0n);
    expect(b.claimStart).to.equal(0n);
    expect(b.claimEnd).to.equal(0n);
    expect(b.active).to.equal(true);
    expect(await f.badges.uri(1)).to.equal("https://luminasouls.xyz/badges/first-day.webp");
    expect(await f.badges.mintedCount(1)).to.equal(0n);
    expect(await f.badges.hasClaimed(f.alice.address, 1)).to.equal(false);
  });

  it("rejects empty name and inverted window; unknown ids revert / canClaim false", async function () {
    const f = await loadFixture(badgesFixture);
    await expect(
      f.badges.createBadge("", "d", "img", ethers.ZeroHash, COND.ManualWhitelist, 0, 0, 0, 0, 0, true)
    ).to.be.revertedWithCustomError(f.badges, "EmptyName");
    const now = await time.latest();
    await expect(
      f.badges.createBadge("X", "d", "img", ethers.ZeroHash, COND.ManualWhitelist, 0, 0, 0, now + 100, now, true)
    ).to.be.revertedWithCustomError(f.badges, "InvalidWindow");
    await expect(f.badges.claim(0)).to.be.revertedWithCustomError(f.badges, "InvalidBadge");
    await expect(f.badges.claim(99)).to.be.revertedWithCustomError(f.badges, "InvalidBadge");
    await expect(f.badges.getBadge(99)).to.be.revertedWithCustomError(f.badges, "InvalidBadge");
    await expect(f.badges.isEligible(f.alice.address, 99)).to.be.revertedWithCustomError(f.badges, "InvalidBadge");
    expect(await f.badges.canClaim(f.alice.address, 99)).to.equal(false);
  });

  it("points condition: eligibility follows LuminaPoints balance", async function () {
    const f = await loadFixture(badgesFixture);
    const id = await createBadge(f, { conditionType: COND.PointsReached, threshold: 100n });
    expect(await f.badges.isEligible(f.alice.address, id)).to.equal(false);
    await expect(f.badges.connect(f.alice).claim(id)).to.be.revertedWithCustomError(f.badges, "NotEligible");
    await f.points.awardPoints(f.alice.address, 100, "admin");
    expect(await f.badges.isEligible(f.alice.address, id)).to.equal(true);
    expect(await f.badges.canClaim(f.alice.address, id)).to.equal(true);
    await expect(f.badges.connect(f.alice).claim(id))
      .to.emit(f.badges, "BadgeClaimed")
      .withArgs(f.alice.address, id, 0n)
      .and.to.emit(f.badges, "TransferSingle")
      .withArgs(f.alice.address, ethers.ZeroAddress, f.alice.address, id, 1n);
    expect(await f.badges.balanceOf(f.alice.address, id)).to.equal(1n);
    expect(await f.badges.hasClaimed(f.alice.address, id)).to.equal(true);
    expect(await f.badges.mintedCount(id)).to.equal(1n);
    // whitelist cannot bypass an on-chain condition
    await f.badges.setWhitelist(id, [f.bob.address], true);
    expect(await f.badges.isEligible(f.bob.address, id)).to.equal(false);
  });

  it("first check-in condition + paid claim forwards ETH to feeTo", async function () {
    const f = await loadFixture(badgesFixture);
    const id = await createBadge(f, {
      name: "First Day / اليوم الأول",
      imageURI: "https://luminasouls.xyz/badges/first-day.webp",
      conditionType: COND.FirstCheckIn,
      threshold: 1n,
      claimPriceWei: ETH("0.001"),
    });
    expect(await f.badges.isEligible(f.alice.address, id)).to.equal(false);
    await f.checkIn.connect(f.alice).checkIn();
    expect(await f.badges.isEligible(f.alice.address, id)).to.equal(true);
    await expect(f.badges.connect(f.alice).claim(id, { value: ETH("0.001") })).to.changeEtherBalances(
      [f.alice, f.feeTo, f.badges],
      [ETH("-0.001"), ETH("0.001"), 0n]
    );
    expect(await f.badges.balanceOf(f.alice.address, id)).to.equal(1n);
    expect(await f.badges.totalClaimFeesCollected()).to.equal(ETH("0.001"));
    expect(await f.badges.pendingFees()).to.equal(0n);
  });

  it("streak condition reads the live DailyCheckIn streak", async function () {
    const f = await loadFixture(badgesFixture);
    const id = await createBadge(f, { conditionType: COND.StreakDays, threshold: 2n });
    await f.checkIn.connect(f.alice).checkIn();
    expect(await f.badges.isEligible(f.alice.address, id)).to.equal(false);
    await time.increase(DAY);
    await f.checkIn.connect(f.alice).checkIn();
    expect(await f.checkIn.currentStreak(f.alice.address)).to.equal(2n);
    expect(await f.badges.isEligible(f.alice.address, id)).to.equal(true);
    await f.badges.connect(f.alice).claim(id);
    expect(await f.badges.balanceOf(f.alice.address, id)).to.equal(1n);
  });

  it("trade volume condition reads cumulative tUSDC volume", async function () {
    const f = await loadFixture(badgesFixture);
    const id = await createBadge(f, { conditionType: COND.TradeVolume, threshold: USDC("5000") });
    expect(await f.badges.isEligible(f.alice.address, id)).to.equal(false);
    await f.points.reportTrade(f.alice.address, USDC("5000"));
    expect(await f.badges.isEligible(f.alice.address, id)).to.equal(true);
    await f.badges.connect(f.alice).claim(id);
    expect(await f.badges.balanceOf(f.alice.address, id)).to.equal(1n);
  });

  it("stake amount condition reads totalStakedOf (active principal)", async function () {
    const f = await loadFixture(badgesFixture);
    const id = await createBadge(f, { conditionType: COND.StakeAmount, threshold: ETH("50") });
    await f.soul.transfer(f.alice.address, ETH("100"));
    await f.soul.connect(f.alice).approve(f.addrs.staking, ETH("50"));
    await f.staking.connect(f.alice).stake(ETH("50"), 0);
    expect(await f.staking.totalStakedOf(f.alice.address)).to.equal(ETH("50"));
    expect(await f.badges.isEligible(f.alice.address, id)).to.equal(true);
    expect(await f.badges.isEligible(f.bob.address, id)).to.equal(false);
    await f.badges.connect(f.alice).claim(id);
    expect(await f.badges.balanceOf(f.alice.address, id)).to.equal(1n);
    // unstaking drops the view back to zero
    await f.staking.connect(f.alice).unstake(0, false);
    expect(await f.staking.totalStakedOf(f.alice.address)).to.equal(0n);
  });

  it("presale participation: on-chain contribution scan + whitelist fallback", async function () {
    const f = await loadFixture(badgesFixture);
    const token = await ethers.deployContract("TestToken", ["Presale Token", "PRE", 18, ETH("1000000"), f.owner.address]);
    const now = await time.latest();
    // required deposit: hardCap 1 ETH * 1000 + 10% liquidity share * 1000 = 1100 tokens
    await token.approve(f.addrs.launchpad, ETH("1100"));
    await f.launchpad.createPresale(
      await token.getAddress(),
      ETH("1000"),
      ETH("1000"),
      ETH("0.1"),
      ETH("1"),
      ETH("0.01"),
      ETH("1"),
      now,
      now + 7 * DAY,
      1000,
      30 * DAY,
      "ipfs://presale"
    );
    const id = await createBadge(f, { conditionType: COND.PresaleParticipation, threshold: 1n });
    const id2 = await createBadge(f, { conditionType: COND.PresaleParticipation, threshold: 2n });
    expect(await f.badges.isEligible(f.alice.address, id)).to.equal(false);
    await f.launchpad.connect(f.alice).contribute(0, { value: ETH("0.1") });
    expect(await f.badges.isEligible(f.alice.address, id)).to.equal(true);
    expect(await f.badges.isEligible(f.alice.address, id2)).to.equal(false); // only 1 presale
    expect(await f.badges.isEligible(f.bob.address, id)).to.equal(false);
    await f.badges.setWhitelist(id, [f.bob.address], true); // off-chain fallback
    expect(await f.badges.isEligible(f.bob.address, id)).to.equal(true);
    await f.badges.connect(f.alice).claim(id);
    await f.badges.connect(f.bob).claim(id);
    expect(await f.badges.mintedCount(id)).to.equal(2n);
  });

  it("manual whitelist and leaderboard badges are whitelist-gated (batch set)", async function () {
    const f = await loadFixture(badgesFixture);
    const manual = await createBadge(f, { conditionType: COND.ManualWhitelist });
    const board = await createBadge(f, { conditionType: COND.LeaderboardRank, threshold: 100n });
    expect(await f.badges.isEligible(f.alice.address, manual)).to.equal(false);
    await expect(f.badges.setWhitelist(manual, [f.alice.address, f.bob.address], true))
      .to.emit(f.badges, "WhitelistSet")
      .withArgs(manual, f.alice.address, true);
    expect(await f.badges.whitelisted(manual, f.bob.address)).to.equal(true);
    await f.badges.connect(f.alice).claim(manual);
    await f.badges.connect(f.bob).claim(manual);
    // leaderboard: only whitelisted snapshot wallets
    await expect(f.badges.connect(f.alice).claim(board)).to.be.revertedWithCustomError(f.badges, "NotEligible");
    await f.badges.setWhitelist(board, [f.alice.address], true);
    await f.badges.connect(f.alice).claim(board);
    // de-whitelisting blocks a not-yet-claimed wallet
    await f.badges.setWhitelist(manual, [f.carol.address], true);
    await f.badges.setWhitelist(manual, [f.carol.address], false);
    await expect(f.badges.connect(f.carol).claim(manual)).to.be.revertedWithCustomError(f.badges, "NotEligible");
    // non-owner cannot whitelist
    await expect(
      f.badges.connect(f.alice).setWhitelist(manual, [f.carol.address], true)
    ).to.be.revertedWithCustomError(f.badges, "OwnableUnauthorizedAccount");
  });

  it("exact payment: under/over revert, zero-price rejects value and claims free", async function () {
    const f = await loadFixture(badgesFixture);
    const paid = await createBadge(f, { claimPriceWei: ETH("0.001") });
    await f.badges.setWhitelist(paid, [f.alice.address], true);
    await expect(f.badges.connect(f.alice).claim(paid, { value: ETH("0.0009") }))
      .to.be.revertedWithCustomError(f.badges, "IncorrectPayment")
      .withArgs(ETH("0.001"), ETH("0.0009"));
    await expect(f.badges.connect(f.alice).claim(paid, { value: ETH("0.002") }))
      .to.be.revertedWithCustomError(f.badges, "IncorrectPayment")
      .withArgs(ETH("0.001"), ETH("0.002"));
    await expect(f.badges.connect(f.alice).claim(paid)).to.be.revertedWithCustomError(f.badges, "IncorrectPayment");

    const free = await createBadge(f);
    await f.badges.setWhitelist(free, [f.alice.address], true);
    await expect(f.badges.connect(f.alice).claim(free, { value: 1n })).to.be.revertedWithCustomError(
      f.badges,
      "IncorrectPayment"
    );
    await f.badges.connect(f.alice).claim(free);
    expect(await f.badges.balanceOf(f.alice.address, free)).to.equal(1n);
  });

  it("feeTo rejecting ETH parks fees (pull pattern) instead of trapping the claim", async function () {
    const f = await loadFixture(badgesFixture);
    const rejecter = await ethers.deployContract("RejectETH");
    await f.badges.setFeeTo(await rejecter.getAddress());
    const id = await createBadge(f, { claimPriceWei: ETH("0.001") });
    await f.badges.setWhitelist(id, [f.alice.address], true);
    await expect(f.badges.connect(f.alice).claim(id, { value: ETH("0.001") }))
      .to.emit(f.badges, "FeesParked")
      .withArgs(ETH("0.001"), ETH("0.001"));
    expect(await f.badges.balanceOf(f.alice.address, id)).to.equal(1n); // claim still minted
    expect(await f.badges.pendingFees()).to.equal(ETH("0.001"));
    await expect(f.badges.withdrawFees()).to.be.revertedWithCustomError(f.badges, "FeeTransferFailed");
    await f.badges.setFeeTo(f.feeTo.address);
    // anyone may push the parked fees to the fixed feeTo
    await expect(f.badges.connect(f.bob).withdrawFees()).to.changeEtherBalances(
      [f.badges, f.feeTo],
      [ETH("-0.001"), ETH("0.001")]
    );
    expect(await f.badges.pendingFees()).to.equal(0n);
    await expect(f.badges.withdrawFees()).to.be.revertedWithCustomError(f.badges, "NoFeesToWithdraw");
  });

  it("double claim reverts", async function () {
    const f = await loadFixture(badgesFixture);
    const id = await createBadge(f);
    await f.badges.setWhitelist(id, [f.alice.address], true);
    await f.badges.connect(f.alice).claim(id);
    expect(await f.badges.canClaim(f.alice.address, id)).to.equal(false);
    await expect(f.badges.connect(f.alice).claim(id)).to.be.revertedWithCustomError(f.badges, "AlreadyClaimed");
  });

  it("supply cap exhausts", async function () {
    const f = await loadFixture(badgesFixture);
    const id = await createBadge(f, { maxSupply: 1n });
    await f.badges.setWhitelist(id, [f.alice.address, f.bob.address], true);
    await f.badges.connect(f.alice).claim(id);
    expect(await f.badges.canClaim(f.bob.address, id)).to.equal(false);
    await expect(f.badges.connect(f.bob).claim(id)).to.be.revertedWithCustomError(f.badges, "SupplyExhausted");
  });

  it("claim window: not started / ended revert, inside works", async function () {
    const f = await loadFixture(badgesFixture);
    const now = await time.latest();
    const id = await createBadge(f, { claimStart: BigInt(now + 3600), claimEnd: BigInt(now + 7200) });
    await f.badges.setWhitelist(id, [f.alice.address, f.bob.address], true);
    await expect(f.badges.connect(f.alice).claim(id)).to.be.revertedWithCustomError(f.badges, "ClaimNotStarted");
    await time.increase(3600);
    await f.badges.connect(f.alice).claim(id);
    await time.increase(3601);
    await expect(f.badges.connect(f.bob).claim(id)).to.be.revertedWithCustomError(f.badges, "ClaimEnded");
  });

  it("inactive (paused) badge reverts until reactivated", async function () {
    const f = await loadFixture(badgesFixture);
    const id = await createBadge(f, { active: false });
    await f.badges.setWhitelist(id, [f.alice.address], true);
    expect(await f.badges.canClaim(f.alice.address, id)).to.equal(false);
    await expect(f.badges.connect(f.alice).claim(id)).to.be.revertedWithCustomError(f.badges, "BadgeInactive");
    await expect(f.badges.connect(f.alice).setBadgeActive(id, true)).to.be.revertedWithCustomError(
      f.badges,
      "OwnableUnauthorizedAccount"
    );
    await expect(f.badges.setBadgeActive(id, true)).to.emit(f.badges, "BadgeUpdated").withArgs(id);
    await f.badges.connect(f.alice).claim(id);
    expect(await f.badges.balanceOf(f.alice.address, id)).to.equal(1n);
  });

  it("soulbound: transfers and approvals revert; ERC1155 interface ids hold", async function () {
    const f = await loadFixture(badgesFixture);
    const id = await createBadge(f);
    await f.badges.setWhitelist(id, [f.alice.address], true);
    await f.badges.connect(f.alice).claim(id);
    await expect(
      f.badges.connect(f.alice).safeTransferFrom(f.alice.address, f.bob.address, id, 1, "0x")
    ).to.be.revertedWithCustomError(f.badges, "Soulbound");
    await expect(
      f.badges.connect(f.alice).safeBatchTransferFrom(f.alice.address, f.bob.address, [id], [1], "0x")
    ).to.be.revertedWithCustomError(f.badges, "Soulbound");
    await expect(f.badges.connect(f.alice).setApprovalForAll(f.bob.address, true)).to.be.revertedWithCustomError(
      f.badges,
      "Soulbound"
    );
    expect(await f.badges.isApprovedForAll(f.alice.address, f.bob.address)).to.equal(false);
    expect(await f.badges.supportsInterface("0x01ffc9a7")).to.equal(true); // ERC165
    expect(await f.badges.supportsInterface("0xd9b67a26")).to.equal(true); // ERC1155
    expect(await f.badges.supportsInterface("0x0e89341c")).to.equal(true); // ERC1155MetadataURI
    expect(await f.badges.supportsInterface("0xffffffff")).to.equal(false);
    expect(await f.badges.balanceOfBatch([f.alice.address, f.bob.address], [id, id])).to.deep.equal([1n, 0n]);
  });

  it("banned user cannot claim until unbanned", async function () {
    const f = await loadFixture(badgesFixture);
    const id = await createBadge(f);
    await f.badges.setWhitelist(id, [f.alice.address], true);
    await f.moderation.ban(f.alice.address, "test");
    expect(await f.badges.canClaim(f.alice.address, id)).to.equal(false);
    await expect(f.badges.connect(f.alice).claim(id)).to.be.revertedWithCustomError(f.badges, "Banned");
    await f.moderation.unban(f.alice.address, "appeal approved");
    await f.badges.connect(f.alice).claim(id);
    expect(await f.badges.balanceOf(f.alice.address, id)).to.equal(1n);
  });

  it("admin edit: price/image/threshold change applies; minted badges survive edits", async function () {
    const f = await loadFixture(badgesFixture);
    const id = await createBadge(f, { conditionType: COND.PointsReached, threshold: 10n, claimPriceWei: ETH("0.001") });
    await f.points.awardPoints(f.alice.address, 10, "admin");
    await f.badges.connect(f.alice).claim(id, { value: ETH("0.001") });

    await expect(
      f.badges
        .connect(f.alice)
        .updateBadge(id, "New", "d2", "img2", ethers.ZeroHash, COND.PointsReached, 9999, ETH("0.002"), 0, 0, 0, true)
    ).to.be.revertedWithCustomError(f.badges, "OwnableUnauthorizedAccount");

    await expect(
      f.badges.updateBadge(
        id,
        "Renamed",
        "d2",
        "https://luminasouls.xyz/badges/renamed.webp",
        ethers.ZeroHash,
        COND.PointsReached,
        9999,
        ETH("0.002"),
        0,
        0,
        0,
        true
      )
    )
      .to.emit(f.badges, "BadgeUpdated")
      .withArgs(id);
    const b = await f.badges.getBadge(id);
    expect(b.name).to.equal("Renamed");
    expect(b.threshold).to.equal(9999n);
    expect(b.claimPriceWei).to.equal(ETH("0.002"));
    expect(b.minted).to.equal(1n);
    expect(await f.badges.uri(id)).to.equal("https://luminasouls.xyz/badges/renamed.webp");
    // already-minted badge is not revoked by the harsher condition
    expect(await f.badges.balanceOf(f.alice.address, id)).to.equal(1n);
    // new threshold/price govern new claims
    await f.points.awardPoints(f.bob.address, 10, "admin");
    await expect(f.badges.connect(f.bob).claim(id, { value: ETH("0.002") })).to.be.revertedWithCustomError(
      f.badges,
      "NotEligible"
    );
    // maxSupply below minted reverts
    await expect(
      f.badges.updateBadge(id, "Renamed", "d2", "img", ethers.ZeroHash, COND.PointsReached, 9999, 0, 0, 0, 0, true)
    ).to.not.be.reverted; // 0 = unlimited is fine
    const id2 = await createBadge(f, { maxSupply: 5n });
    await f.badges.setWhitelist(id2, [f.alice.address, f.bob.address], true);
    await f.badges.connect(f.alice).claim(id2);
    await f.badges.connect(f.bob).claim(id2);
    await expect(
      f.badges.updateBadge(id2, "T", "d", "img", ethers.ZeroHash, COND.ManualWhitelist, 0, 0, 1, 0, 0, true)
    ).to.be.revertedWithCustomError(f.badges, "InvalidSupply");
  });

  it("owner revoke burns the badge, frees supply, and blocks re-claim", async function () {
    const f = await loadFixture(badgesFixture);
    const id = await createBadge(f, { maxSupply: 1n });
    await f.badges.setWhitelist(id, [f.alice.address, f.bob.address], true);
    await f.badges.connect(f.alice).claim(id);
    await expect(f.badges.connect(f.bob).revokeBadge(f.alice.address, id)).to.be.revertedWithCustomError(
      f.badges,
      "OwnableUnauthorizedAccount"
    );
    await expect(f.badges.revokeBadge(f.alice.address, id))
      .to.emit(f.badges, "BadgeRevoked")
      .withArgs(f.alice.address, id);
    expect(await f.badges.balanceOf(f.alice.address, id)).to.equal(0n);
    expect(await f.badges.mintedCount(id)).to.equal(0n);
    await expect(f.badges.revokeBadge(f.alice.address, id)).to.be.revertedWithCustomError(
      f.badges,
      "NoBadgeToRevoke"
    );
    // claimed flag stays set: alice cannot re-claim, bob can take the freed slot
    await expect(f.badges.connect(f.alice).claim(id)).to.be.revertedWithCustomError(f.badges, "AlreadyClaimed");
    await f.badges.connect(f.bob).claim(id);
    expect(await f.badges.balanceOf(f.bob.address, id)).to.equal(1n);
  });

  it("setConfig is owner-only, feeTo must be non-zero, unwired sources never qualify", async function () {
    const f = await loadFixture(badgesFixture);
    await expect(
      f.badges
        .connect(f.alice)
        .setConfig(ethers.ZeroAddress, ethers.ZeroAddress, ethers.ZeroAddress, ethers.ZeroAddress, ethers.ZeroAddress, f.feeTo.address)
    ).to.be.revertedWithCustomError(f.badges, "OwnableUnauthorizedAccount");
    await expect(
      f.badges.setConfig(f.addrs.points, f.addrs.checkIn, f.addrs.staking, f.addrs.launchpad, f.addrs.moderation, ethers.ZeroAddress)
    ).to.be.revertedWithCustomError(f.badges, "ZeroAddress");
    await expect(
      f.badges.setConfig(ethers.ZeroAddress, ethers.ZeroAddress, ethers.ZeroAddress, ethers.ZeroAddress, ethers.ZeroAddress, f.feeTo.address)
    ).to.emit(f.badges, "ConfigUpdated");
    const id = await createBadge(f, { conditionType: COND.PointsReached, threshold: 0n });
    await f.points.awardPoints(f.alice.address, 1000, "admin");
    expect(await f.badges.isEligible(f.alice.address, id)).to.equal(false); // points unwired
  });
});
