import { expect } from "chai";
import { ethers } from "hardhat";
import { loadFixture, time } from "@nomicfoundation/hardhat-toolbox/network-helpers";

const SOUL = (n: string) => ethers.parseEther(n);
const USDC = (n: string) => ethers.parseUnits(n, 6);
const ETH = (n: string) => ethers.parseEther(n);
const DAY = 86400;
const DEADLINE = () => Math.floor(Date.now() / 1000) + 10 * 365 * 86400; // far future: other suites time-travel
const codeHash = (code: string) => ethers.keccak256(ethers.toUtf8Bytes(code));

async function rewardsFixture() {
  const [owner, alice, bob, carol] = await ethers.getSigners();
  const weth = await ethers.deployContract("WETH");
  const soul = await ethers.deployContract("SoulToken", [owner.address]);
  const usdc = await ethers.deployContract("TestUSDC", [owner.address]);
  const usdt = await ethers.deployContract("TestToken", ["Test Tether USD", "tUSDT", 6, USDC("100000000"), owner.address]);
  const dai = await ethers.deployContract("TestToken", ["Test Dai", "tDAI", 18, SOUL("100000000"), owner.address]);
  const wbtc = await ethers.deployContract("TestToken", [
    "Test Wrapped Bitcoin",
    "tWBTC",
    8,
    ethers.parseUnits("21000000", 8),
    owner.address,
  ]);
  const link = await ethers.deployContract("TestToken", ["Test Chainlink", "tLINK", 18, SOUL("100000000"), owner.address]);
  const factory = await ethers.deployContract("LuminaFactory", [owner.address]);
  const router = await ethers.deployContract("LuminaRouter", [await factory.getAddress(), await weth.getAddress()]);
  const points = await ethers.deployContract("LuminaPoints", [owner.address]);
  const staking = await ethers.deployContract("LuminaStaking", [
    await soul.getAddress(),
    await points.getAddress(),
    owner.address,
  ]);
  const checkIn = await ethers.deployContract("DailyCheckIn", [await points.getAddress(), owner.address]);
  const faucet = await ethers.deployContract("Faucet", [
    owner.address,
    await soul.getAddress(),
    await usdc.getAddress(),
    SOUL("2"),
    USDC("1000"),
    DAY,
  ]);

  const addrs = {
    weth: await weth.getAddress(),
    soul: await soul.getAddress(),
    usdc: await usdc.getAddress(),
    usdt: await usdt.getAddress(),
    dai: await dai.getAddress(),
    wbtc: await wbtc.getAddress(),
    link: await link.getAddress(),
    factory: await factory.getAddress(),
    router: await router.getAddress(),
    points: await points.getAddress(),
    staking: await staking.getAddress(),
    checkIn: await checkIn.getAddress(),
    faucet: await faucet.getAddress(),
  };

  await factory.setFeeTo(owner.address);
  await router.setSoulToken(addrs.soul);
  await points.setReporter(addrs.router, true);
  await points.setReporter(owner.address, true); // direct reportTrade tests
  await points.setMinter(addrs.staking, true);
  await points.setMinter(addrs.checkIn, true);
  await router.setPointsConfig(addrs.points, addrs.usdc);

  // Faucet: configure all six tokens and fund them.
  await faucet.setTokenAmount(addrs.usdt, USDC("1000"));
  await faucet.setTokenAmount(addrs.dai, SOUL("1000"));
  await faucet.setTokenAmount(addrs.wbtc, ethers.parseUnits("0.01", 8));
  await faucet.setTokenAmount(addrs.link, SOUL("50"));
  await soul.transfer(addrs.faucet, SOUL("50000"));
  await usdc.transfer(addrs.faucet, USDC("1000000"));
  await usdt.transfer(addrs.faucet, USDC("1000000"));
  await dai.transfer(addrs.faucet, SOUL("1000000"));
  await wbtc.transfer(addrs.faucet, ethers.parseUnits("10", 8));
  await link.transfer(addrs.faucet, SOUL("50000"));

  // User balances.
  await soul.transfer(alice.address, SOUL("50000"));
  await soul.transfer(bob.address, SOUL("10000"));
  await soul.transfer(carol.address, SOUL("10000"));
  await usdc.transfer(alice.address, USDC("200000"));
  await usdc.transfer(bob.address, USDC("50000"));
  await link.transfer(alice.address, SOUL("10000"));

  // Seed pools: SOUL = 0.5 tUSDC, ETH = 3,000 tUSDC, SOUL = 75 tLINK.
  await soul.approve(addrs.router, ethers.MaxUint256);
  await usdc.approve(addrs.router, ethers.MaxUint256);
  await link.approve(addrs.router, ethers.MaxUint256);
  await router.addLiquidity(addrs.soul, addrs.usdc, SOUL("100000"), USDC("50000"), 0, 0, owner.address, DEADLINE());
  await router.addLiquidityETH(addrs.soul, SOUL("10000"), 0, 0, owner.address, DEADLINE(), { value: ETH("10") });
  await router.addLiquidityETH(addrs.usdc, USDC("30000"), 0, 0, owner.address, DEADLINE(), { value: ETH("10") });
  await router.addLiquidity(addrs.soul, addrs.link, SOUL("1000"), SOUL("75000"), 0, 0, owner.address, DEADLINE());

  // Staking rewards pool: 100,000 SOUL.
  await soul.approve(addrs.staking, SOUL("100000"));
  await staking.fundRewards(SOUL("100000"));

  // User approvals.
  await soul.connect(alice).approve(addrs.router, ethers.MaxUint256);
  await usdc.connect(alice).approve(addrs.router, ethers.MaxUint256);
  await link.connect(alice).approve(addrs.router, ethers.MaxUint256);
  await soul.connect(alice).approve(addrs.staking, ethers.MaxUint256);
  await soul.connect(bob).approve(addrs.staking, ethers.MaxUint256);

  return {
    owner,
    alice,
    bob,
    carol,
    weth,
    soul,
    usdc,
    usdt,
    dai,
    wbtc,
    link,
    factory,
    router,
    points,
    staking,
    checkIn,
    faucet,
    addrs,
  };
}

describe("LuminaPoints: trading volume", () => {
  it("defaults: 10,000 tUSDC threshold, 10 points, partial progress carries over", async () => {
    const { alice, points } = await loadFixture(rewardsFixture);
    expect(await points.volumeThreshold()).to.equal(USDC("10000"));
    expect(await points.pointsPerThreshold()).to.equal(10);

    await expect(points.reportTrade(alice.address, USDC("6000")))
      .to.emit(points, "TradeReported")
      .withArgs(alice.address, USDC("6000"), USDC("6000"));
    expect(await points.points(alice.address)).to.equal(0);
    expect(await points.cumulativeVolume(alice.address)).to.equal(USDC("6000"));

    await expect(points.reportTrade(alice.address, USDC("4000")))
      .to.emit(points, "PointsAwarded")
      .withArgs(alice.address, 10, "trade");
    expect(await points.points(alice.address)).to.equal(10);

    // Crossing two thresholds in one trade awards twice.
    await points.reportTrade(alice.address, USDC("25000"));
    expect(await points.points(alice.address)).to.equal(30);
    expect(await points.cumulativeVolume(alice.address)).to.equal(USDC("35000"));
    expect(await points.totalVolume()).to.equal(USDC("35000"));
    expect(await points.totalPointsIssued()).to.equal(30);
  });

  it("reportTrade is reporter-only; setReporter is owner-only", async () => {
    const { alice, bob, points } = await loadFixture(rewardsFixture);
    await expect(points.connect(alice).reportTrade(alice.address, USDC("1"))).to.be.revertedWithCustomError(
      points,
      "NotReporter"
    );
    await expect(points.connect(alice).setReporter(bob.address, true)).to.be.revertedWithCustomError(
      points,
      "OwnableUnauthorizedAccount"
    );
    await points.setReporter(bob.address, true);
    expect(await points.isReporter(bob.address)).to.equal(true);
    await points.connect(bob).reportTrade(alice.address, USDC("10000"));
    expect(await points.points(alice.address)).to.equal(10);
    await points.setReporter(bob.address, false);
    await expect(points.connect(bob).reportTrade(alice.address, USDC("1"))).to.be.revertedWithCustomError(
      points,
      "NotReporter"
    );
  });

  it("setVolumeRates changes rates; zero rates and non-owner revert", async () => {
    const { alice, points } = await loadFixture(rewardsFixture);
    await expect(points.connect(alice).setVolumeRates(USDC("1000"), 10)).to.be.revertedWithCustomError(
      points,
      "OwnableUnauthorizedAccount"
    );
    await expect(points.setVolumeRates(0, 10)).to.be.revertedWithCustomError(points, "InvalidRates");
    await expect(points.setVolumeRates(USDC("1000"), 0)).to.be.revertedWithCustomError(points, "InvalidRates");
    await points.setVolumeRates(USDC("1000"), 10);
    await points.reportTrade(alice.address, USDC("2500"));
    expect(await points.points(alice.address)).to.equal(20);
  });

  it("awardPoints is owner-or-minter only", async () => {
    const { alice, bob, points } = await loadFixture(rewardsFixture);
    await expect(points.awardPoints(alice.address, 5, "admin"))
      .to.emit(points, "PointsAwarded")
      .withArgs(alice.address, 5, "admin");
    await expect(points.connect(alice).awardPoints(alice.address, 5, "admin")).to.be.revertedWithCustomError(
      points,
      "NotMinter"
    );
    await points.setMinter(bob.address, true);
    await points.connect(bob).awardPoints(alice.address, 7, "staking");
    expect(await points.points(alice.address)).to.equal(12);
    await points.setMinter(bob.address, false);
    await expect(points.connect(bob).awardPoints(alice.address, 1, "staking")).to.be.revertedWithCustomError(
      points,
      "NotMinter"
    );
    await expect(points.awardPoints(alice.address, 0, "admin")).to.be.revertedWithCustomError(points, "ZeroAmount");
  });

  it("pause blocks promo redeem + social submit, not reporter/minter awarding", async () => {
    const { alice, points } = await loadFixture(rewardsFixture);
    await points.createCode(codeHash("PAUSED"), 10, 5, 0);
    await points.pause();
    await expect(points.connect(alice).redeemCode("PAUSED")).to.be.revertedWithCustomError(points, "EnforcedPause");
    await expect(points.connect(alice).submitSocialClaim("alice_x")).to.be.revertedWithCustomError(
      points,
      "EnforcedPause"
    );
    // Swaps/staking/check-in must never break because points are paused.
    await points.reportTrade(alice.address, USDC("10000"));
    await points.awardPoints(alice.address, 3, "admin");
    expect(await points.points(alice.address)).to.equal(13);
    await points.unpause();
    await points.connect(alice).redeemCode("PAUSED");
    expect(await points.points(alice.address)).to.equal(23);
  });
});

describe("LuminaPoints: social claims", () => {
  it("submit -> approve awards 50 once; pending list maintained", async () => {
    const { alice, bob, points } = await loadFixture(rewardsFixture);
    expect(await points.socialPoints()).to.equal(50);
    expect(await points.socialClaimState(alice.address)).to.equal(0);
    await expect(points.connect(alice).submitSocialClaim("Alice_X"))
      .to.emit(points, "SocialClaimSubmitted")
      .withArgs(alice.address, "Alice_X");
    await points.connect(bob).submitSocialClaim("bob_x");
    expect(await points.socialClaimState(alice.address)).to.equal(1);
    expect(await points.socialHandle(alice.address)).to.equal("Alice_X");
    expect([...(await points.pendingSocialClaims())]).to.have.members([alice.address, bob.address]);

    await expect(points.connect(alice).submitSocialClaim("other")).to.be.revertedWithCustomError(
      points,
      "ClaimAlreadyExists"
    );

    await expect(points.approveSocialClaim(alice.address))
      .to.emit(points, "SocialClaimApproved")
      .withArgs(alice.address, 50)
      .and.to.emit(points, "PointsAwarded")
      .withArgs(alice.address, 50, "social");
    expect(await points.points(alice.address)).to.equal(50);
    expect(await points.socialClaimState(alice.address)).to.equal(2);
    expect(await points.pendingSocialClaims()).to.deep.equal([bob.address]);

    await expect(points.approveSocialClaim(alice.address)).to.be.revertedWithCustomError(points, "NoPendingClaim");
    await expect(points.connect(alice).submitSocialClaim("alice_again")).to.be.revertedWithCustomError(
      points,
      "ClaimAlreadyExists"
    );
  });

  it("handles are unique case-insensitively; reject frees handle and allows resubmit", async () => {
    const { alice, bob, points } = await loadFixture(rewardsFixture);
    await points.connect(alice).submitSocialClaim("Alice_X");
    await expect(points.connect(bob).submitSocialClaim("alice_x")).to.be.revertedWithCustomError(points, "HandleTaken");
    await expect(points.connect(bob).submitSocialClaim("ALICE_X")).to.be.revertedWithCustomError(points, "HandleTaken");

    await expect(points.rejectSocialClaim(alice.address))
      .to.emit(points, "SocialClaimRejected")
      .withArgs(alice.address);
    expect(await points.socialClaimState(alice.address)).to.equal(0);
    expect(await points.pendingSocialClaims()).to.deep.equal([]);

    await points.connect(bob).submitSocialClaim("alice_x"); // handle freed
    await points.connect(alice).submitSocialClaim("alice_new"); // resubmit allowed
    expect([...(await points.pendingSocialClaims())]).to.have.members([alice.address, bob.address]);
  });

  it("approve/reject/setSocialPoints are owner-only; custom social points", async () => {
    const { alice, points } = await loadFixture(rewardsFixture);
    await points.connect(alice).submitSocialClaim("alice_x");
    await expect(points.connect(alice).approveSocialClaim(alice.address)).to.be.revertedWithCustomError(
      points,
      "OwnableUnauthorizedAccount"
    );
    await expect(points.connect(alice).rejectSocialClaim(alice.address)).to.be.revertedWithCustomError(
      points,
      "OwnableUnauthorizedAccount"
    );
    await expect(points.connect(alice).setSocialPoints(75)).to.be.revertedWithCustomError(
      points,
      "OwnableUnauthorizedAccount"
    );
    await points.setSocialPoints(75);
    await points.approveSocialClaim(alice.address);
    expect(await points.points(alice.address)).to.equal(75);
  });
});

describe("LuminaPoints: discord join claims", () => {
  it("submit ID -> approve awards 50 once, independent of the X claim", async () => {
    const { alice, bob, points } = await loadFixture(rewardsFixture);
    expect(await points.discordPoints()).to.equal(50);
    expect(await points.discordClaimState(alice.address)).to.equal(0);
    // Same user can do BOTH tasks.
    await points.connect(alice).submitSocialClaim("alice_x");
    await expect(points.connect(alice).submitDiscordClaim("Alice.Discord"))
      .to.emit(points, "DiscordClaimSubmitted")
      .withArgs(alice.address, "Alice.Discord");
    await points.connect(bob).submitDiscordClaim("123456789012345678");
    expect(await points.discordClaimState(alice.address)).to.equal(1);
    expect(await points.discordId(alice.address)).to.equal("Alice.Discord");
    expect([...(await points.pendingDiscordClaims())]).to.have.members([alice.address, bob.address]);
    await expect(points.connect(alice).submitDiscordClaim("other")).to.be.revertedWithCustomError(
      points, "ClaimAlreadyExists"
    );
    await expect(points.approveDiscordClaim(alice.address))
      .to.emit(points, "DiscordClaimApproved").withArgs(alice.address, 50)
      .and.to.emit(points, "PointsAwarded").withArgs(alice.address, 50, "discord");
    expect(await points.points(alice.address)).to.equal(50);
    expect(await points.discordClaimState(alice.address)).to.equal(2);
    expect(await points.pendingDiscordClaims()).to.deep.equal([bob.address]);
    // X claim still pending and separately approvable.
    await points.approveSocialClaim(alice.address);
    expect(await points.points(alice.address)).to.equal(100);
    await expect(points.approveDiscordClaim(alice.address)).to.be.revertedWithCustomError(points, "NoPendingClaim");
  });

  it("discord IDs unique case-insensitively; reject frees ID; owner-only review/config", async () => {
    const { alice, bob, points } = await loadFixture(rewardsFixture);
    await points.connect(alice).submitDiscordClaim("AliceDiscord");
    await expect(points.connect(bob).submitDiscordClaim("alicediscord")).to.be.revertedWithCustomError(points, "HandleTaken");
    await expect(points.connect(alice).approveDiscordClaim(alice.address)).to.be.revertedWithCustomError(points, "OwnableUnauthorizedAccount");
    await expect(points.connect(alice).setDiscordPoints(75)).to.be.revertedWithCustomError(points, "OwnableUnauthorizedAccount");
    await expect(points.rejectDiscordClaim(alice.address)).to.emit(points, "DiscordClaimRejected").withArgs(alice.address);
    expect(await points.discordClaimState(alice.address)).to.equal(0);
    expect(await points.pendingDiscordClaims()).to.deep.equal([]);
    await points.connect(bob).submitDiscordClaim("alicediscord"); // ID freed
    await points.setDiscordPoints(75);
    await points.approveDiscordClaim(bob.address);
    expect(await points.points(bob.address)).to.equal(75);
  });
});

describe("LuminaPoints: promo codes", () => {
  it("create/redeem, one per user, max redemptions, counters and views", async () => {
    const { alice, bob, carol, points } = await loadFixture(rewardsFixture);
    const hash = codeHash("WELCOME");
    await expect(points.createCode(hash, 200, 2, 0))
      .to.emit(points, "CodeCreated")
      .withArgs(hash, 200, 2, 0);
    expect(await points.codeHashes()).to.deep.equal([hash]);
    expect(await points.codeCount()).to.equal(1);
    expect(await points.codeHashAt(0)).to.equal(hash);
    expect(await points.totalCodesCreated()).to.equal(1);
    const [pts, max, redeemed, expiry, active, exists] = await points.getCode(hash);
    expect([pts, max, redeemed, expiry, active, exists]).to.deep.equal([200n, 2n, 0n, 0n, true, true]);

    await expect(points.connect(alice).redeemCode("WELCOME"))
      .to.emit(points, "CodeRedeemed")
      .withArgs(alice.address, hash, 200);
    expect(await points.points(alice.address)).to.equal(200);
    expect(await points.hasRedeemed(hash, alice.address)).to.equal(true);
    await expect(points.connect(alice).redeemCode("WELCOME")).to.be.revertedWithCustomError(
      points,
      "CodeAlreadyRedeemed"
    );

    await points.connect(bob).redeemCode("WELCOME");
    await expect(points.connect(carol).redeemCode("WELCOME")).to.be.revertedWithCustomError(points, "CodeExhausted");
    expect(await points.totalCodeRedemptions()).to.equal(2);
    const [, , redeemedAfter] = await points.getCode(hash);
    expect(redeemedAfter).to.equal(2);
  });

  it("expiry, deactivation, unknown code, duplicate creation", async () => {
    const { alice, points } = await loadFixture(rewardsFixture);
    const now = await time.latest();
    await points.createCode(codeHash("SHORT"), 10, 5, now + 100);
    await time.increase(101);
    await expect(points.connect(alice).redeemCode("SHORT")).to.be.revertedWithCustomError(points, "CodeExpired");

    await points.createCode(codeHash("OFF"), 10, 5, 0);
    await expect(points.deactivateCode(codeHash("OFF")))
      .to.emit(points, "CodeDeactivated")
      .withArgs(codeHash("OFF"));
    await expect(points.connect(alice).redeemCode("OFF")).to.be.revertedWithCustomError(points, "CodeInactive");

    await expect(points.connect(alice).redeemCode("NOPE")).to.be.revertedWithCustomError(points, "CodeNotFound");
    await expect(points.createCode(codeHash("OFF"), 10, 5, 0)).to.be.revertedWithCustomError(
      points,
      "CodeAlreadyExists"
    );
    await expect(points.deactivateCode(codeHash("GHOST"))).to.be.revertedWithCustomError(points, "CodeNotFound");
  });

  it("create/deactivate are owner-only; invalid configs revert", async () => {
    const { alice, points } = await loadFixture(rewardsFixture);
    await expect(points.connect(alice).createCode(codeHash("X"), 10, 5, 0)).to.be.revertedWithCustomError(
      points,
      "OwnableUnauthorizedAccount"
    );
    await expect(points.connect(alice).deactivateCode(codeHash("X"))).to.be.revertedWithCustomError(
      points,
      "OwnableUnauthorizedAccount"
    );
    await expect(points.createCode(codeHash("X"), 0, 5, 0)).to.be.revertedWithCustomError(points, "InvalidCodeConfig");
    await expect(points.createCode(codeHash("X"), 10, 0, 0)).to.be.revertedWithCustomError(points, "InvalidCodeConfig");
    const now = await time.latest();
    await expect(points.createCode(codeHash("X"), 10, 5, now - 1)).to.be.revertedWithCustomError(
      points,
      "InvalidCodeConfig"
    );
  });
});

describe("LuminaStaking", () => {
  it("tier config views match spec", async () => {
    const { staking } = await loadFixture(rewardsFixture);
    const durations = [0, 30 * DAY, 60 * DAY, 90 * DAY, 120 * DAY];
    const aprs = [500, 1200, 2000, 3000, 4500];
    const mults = [10000, 15000, 20000, 30000, 40000];
    for (let tier = 0; tier < 5; tier++) {
      expect(await staking.tierDuration(tier)).to.equal(durations[tier]);
      expect(await staking.tierAprBps(tier)).to.equal(aprs[tier]);
      expect(await staking.tierMultiplierBps(tier)).to.equal(mults[tier]);
    }
    await expect(staking.tierDuration(5)).to.be.revertedWithCustomError(staking, "InvalidTier");
    expect(await staking.rewardsPoolBalance()).to.equal(SOUL("100000"));
  });

  it("stake in each tier creates positions with correct unlock times", async () => {
    const { alice, staking } = await loadFixture(rewardsFixture);
    for (let tier = 0; tier < 5; tier++) {
      const id = await staking.connect(alice).stake.staticCall(SOUL("100"), tier);
      expect(id).to.equal(tier);
      await expect(staking.connect(alice).stake(SOUL("100"), tier)).to.emit(staking, "Staked");
    }
    expect(await staking.positionCount(alice.address)).to.equal(5);
    expect(await staking.totalStaked()).to.equal(SOUL("500"));
    for (let tier = 0; tier < 5; tier++) {
      const [amount, start, unlock, t, apr, , active] = await staking.getPosition(alice.address, tier);
      expect(amount).to.equal(SOUL("100"));
      expect(unlock - start).to.equal(BigInt([0, 30, 60, 90, 120][tier] * DAY));
      expect(t).to.equal(tier);
      expect(apr).to.equal([500, 1200, 2000, 3000, 4500][tier]);
      expect(active).to.equal(true);
    }
    await expect(staking.connect(alice).stake(SOUL("1"), 5)).to.be.revertedWithCustomError(staking, "InvalidTier");
    await expect(staking.connect(alice).stake(0, 0)).to.be.revertedWithCustomError(staking, "ZeroAmount");
  });

  it("reward accrual math: 1000 SOUL at 5% for 365 days = 50 SOUL; claim pays out", async () => {
    const { alice, soul, staking } = await loadFixture(rewardsFixture);
    await staking.connect(alice).stake(SOUL("1000"), 0);
    const [, start] = await staking.getPosition(alice.address, 0);
    await time.increaseTo(start + BigInt(365 * DAY));
    expect(await staking.pendingRewards(alice.address, 0)).to.equal(SOUL("50"));

    const before = await soul.balanceOf(alice.address);
    await expect(staking.connect(alice).claimRewards(0)).to.emit(staking, "RewardsClaimed");
    const paid = (await soul.balanceOf(alice.address)) - before;
    expect(paid).to.be.gte(SOUL("50"));
    expect(paid).to.be.lt(SOUL("50.01")); // +1s of accrual for the claim block
    expect(await staking.totalRewardsPaid()).to.equal(paid);
    expect(await staking.pendingRewards(alice.address, 0)).to.be.lt(SOUL("0.01"));
    // Position still active with principal intact.
    const [amount, , , , , , active] = await staking.getPosition(alice.address, 0);
    expect(amount).to.equal(SOUL("1000"));
    expect(active).to.equal(true);
  });

  it("claimRewards reverts when the pool is insufficient; funding fixes it", async () => {
    const { owner, alice, soul, points, addrs } = await loadFixture(rewardsFixture);
    const staking2 = await ethers.deployContract("LuminaStaking", [addrs.soul, addrs.points, owner.address]);
    await soul.connect(alice).approve(await staking2.getAddress(), SOUL("1000"));
    await staking2.connect(alice).stake(SOUL("1000"), 0);
    await time.increase(30 * DAY);
    expect(await staking2.pendingRewards(alice.address, 0)).to.be.gt(0);
    await expect(staking2.connect(alice).claimRewards(0)).to.be.revertedWithCustomError(
      staking2,
      "InsufficientRewardsPool"
    );
    await soul.approve(await staking2.getAddress(), SOUL("1000"));
    await expect(staking2.fundRewards(SOUL("1000")))
      .to.emit(staking2, "RewardsFunded")
      .withArgs(owner.address, SOUL("1000"));
    await staking2.connect(alice).claimRewards(0);
    expect(points).to.not.equal(undefined);
  });

  it("flexible unstake returns principal + rewards and auto-claims points", async () => {
    const { alice, soul, points, staking } = await loadFixture(rewardsFixture);
    await staking.connect(alice).stake(SOUL("1000"), 0);
    const [, start] = await staking.getPosition(alice.address, 0);
    await time.increaseTo(start + BigInt(73 * DAY)); // 0.2 years -> 10 SOUL rewards
    expect(await staking.pendingRewards(alice.address, 0)).to.equal(SOUL("10"));
    expect(await staking.pendingStakingPoints(alice.address, 0)).to.equal(730); // 10/day * 73

    const before = await soul.balanceOf(alice.address);
    // Rewards include +1s accrual for the unstake block, so no exact arg.
    await expect(staking.connect(alice).unstake(0, false)).to.emit(staking, "Unstaked");
    const got = (await soul.balanceOf(alice.address)) - before;
    expect(got).to.be.gte(SOUL("1010"));
    expect(got).to.be.lt(SOUL("1010.01"));
    expect(await points.points(alice.address)).to.equal(730);
    expect(await staking.totalStaked()).to.equal(0);
    const [, , , , , , active] = await staking.getPosition(alice.address, 0);
    expect(active).to.equal(false);
    await expect(staking.connect(alice).unstake(0, false)).to.be.revertedWithCustomError(staking, "PositionInactive");
  });

  it("locked unstake reverts without penalty consent; early exit pays 10% penalty, forfeits rewards", async () => {
    const { alice, soul, points, staking } = await loadFixture(rewardsFixture);
    await staking.connect(alice).stake(SOUL("1000"), 2); // 60d lock, 20% APR, 2x points
    const [, start, unlock] = await staking.getPosition(alice.address, 0);
    await time.increaseTo(start + BigInt(10 * DAY));
    await expect(staking.connect(alice).unstake(0, false))
      .to.be.revertedWithCustomError(staking, "PositionLocked")
      .withArgs(unlock);

    const poolBefore = await staking.rewardsPoolBalance();
    const before = await soul.balanceOf(alice.address);
    await expect(staking.connect(alice).unstake(0, true))
      .to.emit(staking, "Unstaked")
      .withArgs(alice.address, 0, SOUL("900"), SOUL("100"), 0);
    expect((await soul.balanceOf(alice.address)) - before).to.equal(SOUL("900"));
    // Penalty lands in the rewards pool; forfeited rewards never left it.
    expect((await staking.rewardsPoolBalance()) - poolBefore).to.equal(SOUL("100"));
    expect(await staking.totalPenaltiesCollected()).to.equal(SOUL("100"));
    expect(await staking.totalRewardsPaid()).to.equal(0);
    // Points still auto-claimed: 1000 SOUL, 2x multiplier, 10 days = 200.
    expect(await points.points(alice.address)).to.equal(200);
  });

  it("matured locked unstake pays principal + full rewards (accruing past unlock)", async () => {
    const { alice, staking } = await loadFixture(rewardsFixture);
    await staking.connect(alice).stake(SOUL("1000"), 1); // 30d, 12%
    const [, start] = await staking.getPosition(alice.address, 0);
    await time.increaseTo(start + BigInt(60 * DAY)); // 30 days past unlock
    // 1000 * 12% * 60/365 = 19.726... rewards keep accruing after unlock.
    const pending = await staking.pendingRewards(alice.address, 0);
    expect(pending).to.be.closeTo(SOUL("19.726"), SOUL("0.001"));
    await expect(staking.connect(alice).unstake(0, false)).to.emit(staking, "Unstaked");
  });

  it("staking points: multiplier applies, fractional accrual carries over", async () => {
    const { alice, points, staking } = await loadFixture(rewardsFixture);
    await staking.connect(alice).stake(SOUL("100"), 4); // 1 pt/day * 4x = 4/day
    await staking.connect(alice).stake(SOUL("50"), 0); // 0.5 pt/day
    await time.increase(10 * DAY);
    expect(await staking.pendingStakingPoints(alice.address, 0)).to.equal(40);
    expect(await staking.pendingStakingPoints(alice.address, 1)).to.equal(5);
    await expect(staking.connect(alice).claimStakingPoints(0))
      .to.emit(staking, "StakingPointsClaimed")
      .withArgs(alice.address, 0, 40);
    expect(await points.points(alice.address)).to.equal(40);
    expect(await staking.pendingStakingPoints(alice.address, 0)).to.equal(0);

    // Fractional: fresh 50 SOUL flexible position, 0.5 pt/day.
    await staking.connect(alice).stake(SOUL("50"), 0);
    await time.increase(DAY);
    expect(await staking.pendingStakingPoints(alice.address, 2)).to.equal(0);
    await expect(staking.connect(alice).claimStakingPoints(2)).to.be.revertedWithCustomError(
      staking,
      "NoPointsToClaim"
    );
    await time.increase(DAY);
    expect(await staking.pendingStakingPoints(alice.address, 2)).to.equal(1);
    await staking.connect(alice).claimStakingPoints(2);
    expect(await points.points(alice.address)).to.equal(41);
  });

  it("pause blocks staking only; claim/unstake still work; admin is owner-only", async () => {
    const { alice, staking } = await loadFixture(rewardsFixture);
    await staking.connect(alice).stake(SOUL("1000"), 0);
    await time.increase(30 * DAY);
    await expect(staking.connect(alice).pause()).to.be.revertedWithCustomError(staking, "OwnableUnauthorizedAccount");
    await expect(staking.connect(alice).setTierApr(0, 1)).to.be.revertedWithCustomError(
      staking,
      "OwnableUnauthorizedAccount"
    );
    await expect(staking.connect(alice).fundRewards(SOUL("1"))).to.be.revertedWithCustomError(
      staking,
      "OwnableUnauthorizedAccount"
    );

    await staking.pause();
    await expect(staking.connect(alice).stake(SOUL("1"), 0)).to.be.revertedWithCustomError(staking, "EnforcedPause");
    await staking.connect(alice).claimRewards(0); // still allowed
    await staking.connect(alice).unstake(0, false); // still allowed
    await staking.unpause();
    await staking.connect(alice).stake(SOUL("1"), 0);
  });

  it("setTierApr affects new positions only; APR cap enforced", async () => {
    const { alice, staking } = await loadFixture(rewardsFixture);
    await staking.connect(alice).stake(SOUL("100"), 1);
    await staking.setTierApr(1, 600);
    expect(await staking.tierAprBps(1)).to.equal(600);
    await staking.connect(alice).stake(SOUL("100"), 1);
    const [, , , , apr0] = await staking.getPosition(alice.address, 0);
    const [, , , , apr1] = await staking.getPosition(alice.address, 1);
    expect(apr0).to.equal(1200);
    expect(apr1).to.equal(600);
    await expect(staking.setTierApr(1, 100001)).to.be.revertedWithCustomError(staking, "InvalidApr");
    await expect(staking.setTierApr(9, 100)).to.be.revertedWithCustomError(staking, "InvalidTier");
  });
});

describe("DailyCheckIn", () => {
  async function dayBase() {
    const latest = await time.latest();
    return Math.floor(latest / DAY) * DAY + DAY + 3600; // tomorrow 01:00 UTC
  }

  it("first check-in earns 10, same-day reverts, views are correct", async () => {
    const { alice, points, checkIn } = await loadFixture(rewardsFixture);
    const base = await dayBase();
    await time.setNextBlockTimestamp(base);
    expect(await checkIn.canCheckInToday(alice.address)).to.equal(true);
    expect(await checkIn.currentStreak(alice.address)).to.equal(0);
    expect(await checkIn.nextReward(alice.address)).to.equal(10);
    await expect(checkIn.connect(alice).checkIn())
      .to.emit(checkIn, "CheckedIn")
      .withArgs(alice.address, 1, 1, 10);
    expect(await points.points(alice.address)).to.equal(10);
    expect(await checkIn.currentStreak(alice.address)).to.equal(1);
    expect(await checkIn.lastCheckInDay(alice.address)).to.equal(Math.floor(base / DAY));
    expect(await checkIn.totalCheckIns(alice.address)).to.equal(1);
    expect(await checkIn.totalCheckInsAll()).to.equal(1);
    expect(await checkIn.canCheckInToday(alice.address)).to.equal(false);
    expect(await checkIn.nextReward(alice.address)).to.equal(10);
    await expect(checkIn.connect(alice).checkIn()).to.be.revertedWithCustomError(checkIn, "AlreadyCheckedInToday");
  });

  it("30-day cycle: day 7/15 = 50, day 30 = 100, day 31 back to 10", async () => {
    const { alice, points, checkIn } = await loadFixture(rewardsFixture);
    expect(await checkIn.pointsForStreakDay(1)).to.equal(10);
    expect(await checkIn.pointsForStreakDay(7)).to.equal(50);
    expect(await checkIn.pointsForStreakDay(15)).to.equal(50);
    expect(await checkIn.pointsForStreakDay(30)).to.equal(100);
    expect(await checkIn.pointsForStreakDay(31)).to.equal(10);
    expect(await checkIn.pointsForStreakDay(37)).to.equal(50);
    expect(await checkIn.pointsForStreakDay(60)).to.equal(100);
    await expect(checkIn.pointsForStreakDay(0)).to.be.revertedWithCustomError(checkIn, "InvalidStreakDay");

    const base = await dayBase();
    const expected: Record<number, number> = { 7: 50, 15: 50, 30: 100, 31: 10 };
    for (let day = 1; day <= 31; day++) {
      await time.setNextBlockTimestamp(base + (day - 1) * DAY);
      const tx = checkIn.connect(alice).checkIn();
      if (expected[day]) {
        await expect(tx)
          .to.emit(checkIn, "CheckedIn")
          .withArgs(alice.address, day, ((day - 1) % 30) + 1, expected[day]);
      } else {
        await tx;
      }
      if (day === 6) expect(await checkIn.nextReward(alice.address)).to.equal(50);
      if (day === 29) expect(await checkIn.nextReward(alice.address)).to.equal(100);
    }
    expect(await checkIn.currentStreak(alice.address)).to.equal(31);
    // 6*10 + 50 + 7*10 + 50 + 14*10 + 100 + 10 = 480
    expect(await points.points(alice.address)).to.equal(480);
    expect(await checkIn.totalCheckIns(alice.address)).to.equal(31);
  });

  it("missing a day resets the streak to 1", async () => {
    const { alice, points, checkIn } = await loadFixture(rewardsFixture);
    const base = await dayBase();
    await time.setNextBlockTimestamp(base);
    await checkIn.connect(alice).checkIn();
    await time.setNextBlockTimestamp(base + DAY);
    await checkIn.connect(alice).checkIn();
    expect(await checkIn.currentStreak(alice.address)).to.equal(2);
    // Skip a day (mine a block there so live views see the new day).
    await time.increaseTo(base + 3 * DAY);
    expect(await checkIn.currentStreak(alice.address)).to.equal(0); // broken, live view
    expect(await checkIn.nextReward(alice.address)).to.equal(10);
    await expect(checkIn.connect(alice).checkIn())
      .to.emit(checkIn, "CheckedIn")
      .withArgs(alice.address, 1, 1, 10);
    expect(await points.points(alice.address)).to.equal(30);
  });

  it("setSchedule is owner-only and applies; pause blocks check-in", async () => {
    const { alice, points, checkIn } = await loadFixture(rewardsFixture);
    await expect(checkIn.connect(alice).setSchedule(1, 2, 3)).to.be.revertedWithCustomError(
      checkIn,
      "OwnableUnauthorizedAccount"
    );
    await expect(checkIn.connect(alice).pause()).to.be.revertedWithCustomError(checkIn, "OwnableUnauthorizedAccount");
    await checkIn.setSchedule(20, 60, 200);
    expect(await checkIn.basePoints()).to.equal(20);
    expect(await checkIn.pointsForStreakDay(7)).to.equal(60);
    expect(await checkIn.pointsForStreakDay(30)).to.equal(200);

    await checkIn.pause();
    await expect(checkIn.connect(alice).checkIn()).to.be.revertedWithCustomError(checkIn, "EnforcedPause");
    await checkIn.unpause();
    await checkIn.connect(alice).checkIn();
    expect(await points.points(alice.address)).to.equal(20);
  });
});

describe("Router trading fee", () => {
  it("token->token: exactly 2.5% to feeTo, quote matches actual", async () => {
    const { alice, bob, soul, usdc, router, factory, addrs } = await loadFixture(rewardsFixture);
    await factory.setFeeTo(bob.address);
    const quoted = await router.getAmountsOut(SOUL("1000"), [addrs.soul, addrs.usdc]);
    const bobBefore = await soul.balanceOf(bob.address);
    const aliceUsdcBefore = await usdc.balanceOf(alice.address);
    await router
      .connect(alice)
      .swapExactTokensForTokens(SOUL("1000"), quoted[1], [addrs.soul, addrs.usdc], alice.address, DEADLINE());
    expect((await soul.balanceOf(bob.address)) - bobBefore).to.equal(SOUL("25"));
    expect((await usdc.balanceOf(alice.address)) - aliceUsdcBefore).to.equal(quoted[1]);
  });

  it("ETH->SOUL: fee taken in SOUL from the output to feeTo", async () => {
    const { alice, bob, soul, router, factory, addrs } = await loadFixture(rewardsFixture);
    await factory.setFeeTo(bob.address);
    const quoted = await router.getAmountsOut(ETH("1"), [addrs.weth, addrs.soul]);
    const bobSoulBefore = await soul.balanceOf(bob.address);
    const feeSoul = await router.getSoulFeeExactIn(ETH("1"), [addrs.weth, addrs.soul]);
    const aliceSoulBefore = await soul.balanceOf(alice.address);
    await expect(
      router.connect(alice).swapExactETHForTokens(0, [addrs.weth, addrs.soul], alice.address, DEADLINE(), {
        value: ETH("1"),
      })
    )
      .to.emit(router, "FeeCollected")
      .withArgs(addrs.soul, feeSoul, alice.address);
    expect((await soul.balanceOf(bob.address)) - bobSoulBefore).to.equal(feeSoul);
    expect((await soul.balanceOf(alice.address)) - aliceSoulBefore).to.equal(quoted[1]);
  });

  it("token->ETH: fee in input token, ETH out matches quote", async () => {
    const { alice, bob, soul, router, factory, addrs } = await loadFixture(rewardsFixture);
    await factory.setFeeTo(bob.address);
    const quoted = await router.getAmountsOut(SOUL("1000"), [addrs.soul, addrs.weth]);
    const bobBefore = await soul.balanceOf(bob.address);
    const aliceEthBefore = await ethers.provider.getBalance(alice.address);
    const tx = await router
      .connect(alice)
      .swapExactTokensForETH(SOUL("1000"), quoted[1], [addrs.soul, addrs.weth], alice.address, DEADLINE());
    const receipt = await tx.wait();
    const gas = receipt!.gasUsed * receipt!.gasPrice;
    expect((await soul.balanceOf(bob.address)) - bobBefore).to.equal(SOUL("25"));
    expect((await ethers.provider.getBalance(alice.address)) - aliceEthBefore + gas).to.equal(quoted[1]);
  });

  it("multi-hop charges the SOUL fee once (on top, at spot)", async () => {
    const { alice, bob, soul, usdc, weth, router, factory, addrs } = await loadFixture(rewardsFixture);
    await factory.setFeeTo(bob.address);
    const path = [addrs.usdc, addrs.soul, addrs.weth];
    const quoted = await router.getAmountsOut(USDC("1000"), path);
    const bobUsdcBefore = await usdc.balanceOf(bob.address);
    const bobSoulBefore = await soul.balanceOf(bob.address);
    const feeSoul = await router.getSoulFeeExactIn(USDC("1000"), path);
    await router.connect(alice).swapExactTokensForTokens(USDC("1000"), 0, path, alice.address, DEADLINE());
    expect(await usdc.balanceOf(bob.address)).to.equal(bobUsdcBefore); // fee is in SOUL, not input token
    expect((await soul.balanceOf(bob.address)) - bobSoulBefore).to.equal(feeSoul); // 2.5% of value, once
    expect(await weth.balanceOf(alice.address)).to.equal(quoted[2]);
  });

  it("exact-out grosses up the input for the fee; spend and output match quote", async () => {
    const { alice, bob, soul, usdc, router, factory, addrs } = await loadFixture(rewardsFixture);
    await factory.setFeeTo(bob.address);
    const amountsIn = await router.getAmountsIn(USDC("100"), [addrs.soul, addrs.usdc]);
    const aliceSoulBefore = await soul.balanceOf(alice.address);
    const aliceUsdcBefore = await usdc.balanceOf(alice.address);
    const bobBefore = await soul.balanceOf(bob.address);
    await router
      .connect(alice)
      .swapTokensForExactTokens(USDC("100"), amountsIn[0], [addrs.soul, addrs.usdc], alice.address, DEADLINE());
    expect(aliceSoulBefore - (await soul.balanceOf(alice.address))).to.equal(amountsIn[0]); // gross spent
    expect((await usdc.balanceOf(alice.address)) - aliceUsdcBefore).to.equal(USDC("100")); // exact out
    const fee = (await soul.balanceOf(bob.address)) - bobBefore;
    expect(fee).to.be.closeTo(amountsIn[0] / 40n, SOUL("0.01")); // ~2.5% of gross
  });

  it("setFeeBps: feeToSetter only, hard cap 500; fee/points admin guards", async () => {
    const { alice, bob, soul, router, factory, addrs } = await loadFixture(rewardsFixture);
    await factory.setFeeTo(bob.address);
    await expect(router.connect(alice).setFeeBps(100)).to.be.revertedWithCustomError(router, "Forbidden");
    await expect(router.setFeeBps(501)).to.be.revertedWithCustomError(router, "FeeTooHigh");
    await expect(factory.connect(alice).setFeeTo(alice.address)).to.be.revertedWithCustomError(factory, "Forbidden");
    await expect(router.connect(alice).setPointsConfig(addrs.points, addrs.usdc)).to.be.revertedWithCustomError(
      router,
      "Forbidden"
    );

    await expect(router.setFeeBps(500)).to.emit(router, "FeeBpsUpdated").withArgs(500);
    const bobBefore = await soul.balanceOf(bob.address);
    await router
      .connect(alice)
      .swapExactTokensForTokens(SOUL("1000"), 0, [addrs.soul, addrs.usdc], alice.address, DEADLINE());
    expect((await soul.balanceOf(bob.address)) - bobBefore).to.equal(SOUL("50")); // 5%
  });
});

describe("Router points reporting", () => {
  it("swap with a tUSDC leg reports that leg's volume and awards points", async () => {
    const { alice, router, points, addrs } = await loadFixture(rewardsFixture);
    await router
      .connect(alice)
      .swapExactTokensForTokens(USDC("20000"), 0, [addrs.usdc, addrs.soul], alice.address, DEADLINE());
    expect(await points.cumulativeVolume(alice.address)).to.equal(USDC("20000"));
    expect(await points.points(alice.address)).to.equal(20);
  });

  it("swap not starting with tUSDC reports no volume (spot conversion removed: manipulable)", async () => {
    const { alice, router, points, addrs } = await loadFixture(rewardsFixture);
    // HARDENED (security audit): volume is reported only when tUSDC is the
    // swap input. Spot-price conversion let a sole-LP attacker donate+sync
    // a shallow pair to inflate reported volume at near-zero cost, then
    // recover the donation by burning LP. See test/security.test.ts.
    await router
      .connect(alice)
      .swapExactTokensForTokens(SOUL("1000"), 0, [addrs.soul, addrs.weth], alice.address, DEADLINE());
    expect(await points.cumulativeVolume(alice.address)).to.equal(0);
    await router.connect(alice).swapExactETHForTokens(0, [addrs.weth, addrs.soul], alice.address, DEADLINE(), {
      value: ETH("1"),
    });
    expect(await points.cumulativeVolume(alice.address)).to.equal(0);
    // Even a tUSDC *output* leg reports nothing (skewed-pool volume fake).
    await router
      .connect(alice)
      .swapExactTokensForTokens(SOUL("1000"), 0, [addrs.soul, addrs.usdc], alice.address, DEADLINE());
    expect(await points.cumulativeVolume(alice.address)).to.equal(0);
  });

  it("no tUSDC pair for the input token: reporting skipped, swap succeeds", async () => {
    const { alice, router, points, addrs } = await loadFixture(rewardsFixture);
    // There is a SOUL/tLINK pool but no tLINK/tUSDC pool.
    await router
      .connect(alice)
      .swapExactTokensForTokens(SOUL("750"), 0, [addrs.link, addrs.soul], alice.address, DEADLINE());
    expect(await points.cumulativeVolume(alice.address)).to.equal(0);
  });

  it("points failure never reverts a swap (reporter revoked)", async () => {
    const { alice, router, points, addrs } = await loadFixture(rewardsFixture);
    await points.setReporter(addrs.router, false);
    await router
      .connect(alice)
      .swapExactTokensForTokens(USDC("20000"), 0, [addrs.usdc, addrs.soul], alice.address, DEADLINE());
    expect(await points.cumulativeVolume(alice.address)).to.equal(0);
    expect(await points.points(alice.address)).to.equal(0);
  });
});

describe("Test tokens & multi-token faucet", () => {
  it("tUSDT/tDAI/tWBTC/tLINK decimals and supplies", async () => {
    const { usdt, dai, wbtc, link } = await loadFixture(rewardsFixture);
    expect(await usdt.symbol()).to.equal("tUSDT");
    expect(await usdt.decimals()).to.equal(6);
    expect(await usdt.totalSupply()).to.equal(USDC("100000000"));
    expect(await dai.symbol()).to.equal("tDAI");
    expect(await dai.decimals()).to.equal(18);
    expect(await wbtc.symbol()).to.equal("tWBTC");
    expect(await wbtc.decimals()).to.equal(8);
    expect(await wbtc.totalSupply()).to.equal(ethers.parseUnits("21000000", 8));
    expect(await link.symbol()).to.equal("tLINK");
    expect(await link.decimals()).to.equal(18);
  });

  it("claim sends all six configured tokens; getFaucetTokens lists them", async () => {
    const { alice, soul, usdc, usdt, dai, wbtc, link, faucet, addrs } = await loadFixture(rewardsFixture);
    const [tokens, amounts] = await faucet.getFaucetTokens();
    expect([...tokens]).to.have.members([addrs.soul, addrs.usdc, addrs.usdt, addrs.dai, addrs.wbtc, addrs.link]);
    expect([...amounts]).to.have.deep.members([
      SOUL("2"),
      USDC("1000"),
      USDC("1000"),
      SOUL("1000"),
      ethers.parseUnits("0.01", 8),
      SOUL("50"),
    ]);
    expect(await faucet.soulAmount()).to.equal(SOUL("2"));
    expect(await faucet.usdcAmount()).to.equal(USDC("1000"));

    const before = {
      soul: await soul.balanceOf(alice.address),
      usdc: await usdc.balanceOf(alice.address),
      usdt: await usdt.balanceOf(alice.address),
      dai: await dai.balanceOf(alice.address),
      wbtc: await wbtc.balanceOf(alice.address),
      link: await link.balanceOf(alice.address),
    };
    await faucet.connect(alice).claim();
    expect((await soul.balanceOf(alice.address)) - before.soul).to.equal(SOUL("2"));
    expect((await usdc.balanceOf(alice.address)) - before.usdc).to.equal(USDC("1000"));
    expect((await usdt.balanceOf(alice.address)) - before.usdt).to.equal(USDC("1000"));
    expect((await dai.balanceOf(alice.address)) - before.dai).to.equal(SOUL("1000"));
    expect((await wbtc.balanceOf(alice.address)) - before.wbtc).to.equal(ethers.parseUnits("0.01", 8));
    expect((await link.balanceOf(alice.address)) - before.link).to.equal(SOUL("50"));
    await expect(faucet.connect(alice).claim()).to.be.revertedWithCustomError(faucet, "CooldownActive");
  });

  it("setTokenAmount updates/removes tokens; owner-only; legacy getters stay in sync", async () => {
    const { alice, bob, dai, link, faucet, addrs } = await loadFixture(rewardsFixture);
    await expect(faucet.connect(alice).setTokenAmount(addrs.link, SOUL("5"))).to.be.revertedWithCustomError(
      faucet,
      "OwnableUnauthorizedAccount"
    );
    await faucet.setTokenAmount(addrs.link, SOUL("5"));
    await faucet.setTokenAmount(addrs.dai, 0); // remove tDAI
    expect(await faucet.faucetTokenCount()).to.equal(5);
    expect(await faucet.tokenAmount(addrs.dai)).to.equal(0);
    expect(await faucet.tokenAmount(addrs.link)).to.equal(SOUL("5"));

    const bobDaiBefore = await dai.balanceOf(bob.address);
    const bobLinkBefore = await link.balanceOf(bob.address);
    await faucet.connect(bob).claim();
    expect(await dai.balanceOf(bob.address)).to.equal(bobDaiBefore);
    expect((await link.balanceOf(bob.address)) - bobLinkBefore).to.equal(SOUL("5"));

    await faucet.setAmounts(SOUL("3"), USDC("7"));
    expect(await faucet.soulAmount()).to.equal(SOUL("3"));
    expect(await faucet.usdcAmount()).to.equal(USDC("7"));
    expect(await faucet.tokenAmount(addrs.soul)).to.equal(SOUL("3"));
  });
});
