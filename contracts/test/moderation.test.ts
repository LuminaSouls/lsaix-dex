import { expect } from "chai";
import { ethers } from "hardhat";
import { loadFixture, time } from "@nomicfoundation/hardhat-toolbox/network-helpers";

/**
 * Moderation (warn/ban/flag/auto-ban), confiscation into escrow with the
 * appeal flow, auto-flagging of abuse, and points-holder enumeration.
 */
const SOUL = (n: string) => ethers.parseEther(n);
const USDC = (n: string) => ethers.parseUnits(n, 6);
const ETH = (n: string) => ethers.parseEther(n);
const TOK = (n: string) => ethers.parseEther(n);
const DAY = 86400;
const DEADLINE = () => Math.floor(Date.now() / 1000) + 10 * 365 * DAY;

async function fixture() {
  const [owner, alice, bob, carol, attacker, feeWallet] = await ethers.getSigners();
  const weth = await ethers.deployContract("WETH");
  const soul = await ethers.deployContract("SoulToken", [owner.address]);
  const usdc = await ethers.deployContract("TestUSDC", [owner.address]);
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
  const tokenFactory = await ethers.deployContract("TokenFactory", [feeWallet.address, owner.address]);
  const locker = await ethers.deployContract("LpLocker");
  const launchpad = await ethers.deployContract("Launchpad", [
    await factory.getAddress(),
    await router.getAddress(),
    await weth.getAddress(),
    await locker.getAddress(),
    feeWallet.address,
    owner.address,
  ]);
  const moderation = await ethers.deployContract("Moderation", [owner.address]);
  const escrow = await ethers.deployContract("ConfiscationEscrow", [
    owner.address,
    feeWallet.address,
    await points.getAddress(),
    await moderation.getAddress(),
    await soul.getAddress(),
  ]);
  const addrs: Record<string, string> = {};
  for (const [k, c] of Object.entries({
    weth, soul, usdc, factory, router, points, staking, checkIn, faucet, tokenFactory, locker, launchpad, moderation, escrow,
  })) addrs[k] = await c.getAddress();

  await factory.setFeeTo(feeWallet.address);
  await points.setReporter(addrs.router, true);
  await points.setMinter(addrs.staking, true);
  await points.setMinter(addrs.checkIn, true);
  await router.setPointsConfig(addrs.points, addrs.usdc);
  for (const c of [router, points, staking, checkIn, faucet, tokenFactory, launchpad]) {
    await c.setModeration(addrs.moderation);
  }
  for (const c of [points, staking, launchpad]) {
    await c.setEscrow(addrs.escrow);
    await escrow.setSeizor(await c.getAddress(), true);
  }
  await moderation.setFlagger(addrs.points, true);
  await moderation.setFlagger(addrs.faucet, true);
  await moderation.setUnbanner(addrs.escrow, true);

  for (const user of [alice, bob, carol, attacker]) {
    await soul.transfer(user.address, SOUL("100000"));
    await usdc.transfer(user.address, USDC("100000"));
    await soul.connect(user).approve(addrs.router, ethers.MaxUint256);
    await usdc.connect(user).approve(addrs.router, ethers.MaxUint256);
  }
  await soul.approve(addrs.router, ethers.MaxUint256);
  await usdc.approve(addrs.router, ethers.MaxUint256);
  await router.addLiquidity(addrs.soul, addrs.usdc, SOUL("100000"), USDC("50000"), 0, 0, owner.address, DEADLINE());
  await router.addLiquidityETH(addrs.soul, SOUL("10000"), 0, 0, owner.address, DEADLINE(), { value: ETH("10") });
  await soul.approve(addrs.staking, SOUL("100000"));
  await staking.fundRewards(SOUL("100000"));
  await soul.transfer(addrs.faucet, SOUL("10000"));
  await usdc.transfer(addrs.faucet, USDC("100000"));
  const pairSoulUsdc = await ethers.getContractAt("LuminaPair", await factory.getPair(addrs.soul, addrs.usdc));
  return {
    owner, alice, bob, carol, attacker, feeWallet,
    weth, soul, usdc, factory, router, points, staking, checkIn, faucet,
    tokenFactory, locker, launchpad, moderation, escrow, addrs, pairSoulUsdc,
  };
}

type Ctx = Awaited<ReturnType<typeof fixture>>;

/** Default presale: soft 2 / hard 4 ETH, 1000 tok/ETH, listing 800, 70% liq. */
async function createPresale(ctx: Ctx, creator = ctx.carol, tokenAddr?: string) {
  const { launchpad } = ctx;
  let token: any;
  if (tokenAddr) {
    token = await ethers.getContractAt("TestToken", tokenAddr);
  } else {
    token = await ethers.deployContract("TestToken", ["Presale Token", "PRE", 18, TOK("1000000"), creator.address]);
  }
  const now = await time.latest();
  const params = {
    token: await token.getAddress(),
    tokensPerEth: TOK("1000"),
    listingTokensPerEth: TOK("800"),
    softCap: ETH("2"),
    hardCap: ETH("4"),
    minContribution: ETH("0.1"),
    maxContribution: ETH("2"),
    startTime: now - 60,
    endTime: now + 7 * DAY,
    liquidityBps: 7000,
    lockDuration: 180 * DAY,
  };
  await token.connect(creator).approve(await launchpad.getAddress(), ethers.MaxUint256);
  const id = await launchpad.presaleCount();
  await launchpad
    .connect(creator)
    .createPresale(
      params.token, params.tokensPerEth, params.listingTokensPerEth, params.softCap, params.hardCap,
      params.minContribution, params.maxContribution, params.startTime, params.endTime,
      params.liquidityBps, params.lockDuration, "ipfs://pre"
    );
  return { id, token, params };
}

describe("Moderation: warn/ban/unban", () => {
  it("warn records status/count/reason/actor and does not block; clearWarnings resets", async () => {
    const ctx = await loadFixture(fixture);
    const { owner, alice, moderation, router, addrs } = ctx;
    await expect(moderation.warn(alice.address, "spam in chat"))
      .to.emit(moderation, "Warned")
      .withArgs(alice.address, 1, "spam in chat", owner.address, await time.latest().then((t) => t + 1));
    expect(await moderation.statusOf(alice.address)).to.equal(1);
    expect(await moderation.isBanned(alice.address)).to.equal(false);
    expect(await moderation.warningCount(alice.address)).to.equal(1);
    const [status, warnings, reason, , actor] = await moderation.getRecord(alice.address);
    expect(status).to.equal(1);
    expect(warnings).to.equal(1);
    expect(reason).to.equal("spam in chat");
    expect(actor).to.equal(owner.address);
    // Warned user can still swap.
    await router.connect(alice).swapExactTokensForTokens(USDC("100"), 0, [addrs.usdc, addrs.soul], alice.address, DEADLINE());
    await moderation.warn(alice.address, "second warning");
    expect(await moderation.warningCount(alice.address)).to.equal(2);
    await moderation.clearWarnings(alice.address);
    expect(await moderation.warningCount(alice.address)).to.equal(0);
    expect(await moderation.statusOf(alice.address)).to.equal(0);
  });

  it("ban blocks swap/addLiquidity/stake/claims/contribute/create/claim/token/faucet/checkin/redeem/social", async () => {
    const ctx = await loadFixture(fixture);
    const {
      alice, bob, carol, moderation, router, staking, launchpad, tokenFactory, faucet,
      checkIn, points, soul, addrs,
    } = ctx;
    // Prepare state alice will try to use while banned.
    await soul.connect(alice).approve(addrs.staking, ethers.MaxUint256);
    await staking.connect(alice).stake(SOUL("1000"), 0);
    await time.increase(DAY);
    const { id } = await createPresale(ctx);
    await launchpad.connect(alice).contribute(id, { value: ETH("1") });
    await launchpad.connect(bob).contribute(id, { value: ETH("1") });
    await time.increase(7 * DAY + 1);
    await launchpad.connect(carol).finalize(id);
    const code = "BAN-TEST-CODE-123";
    await points.createCode(ethers.keccak256(ethers.toUtf8Bytes(code)), 10, 10, 0);

    await moderation.ban(alice.address, "cheating");
    expect(await moderation.statusOf(alice.address)).to.equal(2);
    expect(await moderation.isBanned(alice.address)).to.equal(true);

    await expect(router.connect(alice).swapExactTokensForTokens(USDC("1"), 0, [addrs.usdc, addrs.soul], alice.address, DEADLINE()))
      .to.be.revertedWithCustomError(router, "Banned");
    await expect(router.connect(alice).swapExactETHForTokens(0, [addrs.weth, addrs.soul], alice.address, DEADLINE(), { value: ETH("0.1") }))
      .to.be.revertedWithCustomError(router, "Banned");
    await expect(router.connect(alice).addLiquidity(addrs.soul, addrs.usdc, SOUL("1"), USDC("1"), 0, 0, alice.address, DEADLINE()))
      .to.be.revertedWithCustomError(router, "Banned");
    await expect(router.connect(alice).addLiquidityETH(addrs.soul, SOUL("1"), 0, 0, alice.address, DEADLINE(), { value: ETH("0.1") }))
      .to.be.revertedWithCustomError(router, "Banned");
    await expect(staking.connect(alice).stake(SOUL("1"), 0)).to.be.revertedWithCustomError(staking, "Banned");
    await expect(staking.connect(alice).claimRewards(0)).to.be.revertedWithCustomError(staking, "Banned");
    await expect(staking.connect(alice).claimStakingPoints(0)).to.be.revertedWithCustomError(staking, "Banned");
    await expect(launchpad.connect(alice).claim(id)).to.be.revertedWithCustomError(launchpad, "Banned");
    const second = await createPresale(ctx);
    await expect(launchpad.connect(alice).contribute(second.id, { value: ETH("0.5") }))
      .to.be.revertedWithCustomError(launchpad, "Banned");
    await expect(
      launchpad.connect(alice).createPresale(
        addrs.soul, TOK("1"), TOK("1"), ETH("1"), ETH("2"), ETH("0.1"), ETH("1"),
        (await time.latest()) - 60, (await time.latest()) + DAY, 7000, DAY, ""
      )
    ).to.be.revertedWithCustomError(launchpad, "Banned");
    await expect(tokenFactory.connect(alice).createToken("Ban", "BAN", TOK("1"), "", { value: ETH("0.001") }))
      .to.be.revertedWithCustomError(tokenFactory, "Banned");
    await expect(faucet.connect(alice).claim()).to.be.revertedWithCustomError(faucet, "Banned");
    expect(await faucet.connect(alice).tryClaim.staticCall()).to.equal(false);
    await expect(checkIn.connect(alice).checkIn()).to.be.revertedWithCustomError(checkIn, "Banned");
    await expect(points.connect(alice).redeemCode(code)).to.be.revertedWithCustomError(points, "Banned");
    expect(await points.connect(alice).tryRedeemCode.staticCall(code)).to.equal(false);
    await expect(points.connect(alice).submitSocialClaim("bannedhandle")).to.be.revertedWithCustomError(points, "Banned");
    // reportTrade silently skips banned users (volume + points unchanged).
    await points.setReporter(ctx.owner.address, true);
    const volBefore = await points.cumulativeVolume(alice.address);
    await points.reportTrade(alice.address, USDC("50000"));
    expect(await points.cumulativeVolume(alice.address)).to.equal(volBefore);
  });

  it("exit paths stay open while banned: removeLiquidity, presale refund, matured unstake principal only", async () => {
    const ctx = await loadFixture(fixture);
    const { alice, bob, moderation, router, staking, launchpad, soul, pairSoulUsdc, addrs } = ctx;
    // Alice provides liquidity + stakes flexible + locked, joins a presale.
    await router.connect(alice).addLiquidity(addrs.soul, addrs.usdc, SOUL("1000"), USDC("500"), 0, 0, alice.address, DEADLINE());
    const lp = await pairSoulUsdc.balanceOf(alice.address);
    await soul.connect(alice).approve(addrs.staking, ethers.MaxUint256);
    await staking.connect(alice).stake(SOUL("1000"), 0); // flexible, position 0
    await staking.connect(alice).stake(SOUL("1000"), 1); // 30d locked, position 1
    const { id } = await createPresale(ctx);
    await launchpad.connect(alice).contribute(id, { value: ETH("1") });
    await time.increase(365 * DAY); // rewards accrue; lock matures too
    await launchpad.cancelPresale(id);

    await moderation.ban(alice.address, "abuse");
    // removeLiquidity allowed.
    await pairSoulUsdc.connect(alice).approve(addrs.router, lp);
    await router.connect(alice).removeLiquidity(addrs.soul, addrs.usdc, lp, 0, 0, alice.address, DEADLINE());
    expect(await pairSoulUsdc.balanceOf(alice.address)).to.equal(0);
    // Presale refund allowed.
    const ethBefore = await ethers.provider.getBalance(alice.address);
    const tx = await launchpad.connect(alice).refund(id);
    const receipt = await tx.wait();
    expect((await ethers.provider.getBalance(alice.address)) - ethBefore + receipt!.gasUsed * receipt!.gasPrice)
      .to.equal(ETH("1"));
    // Matured unstake: principal only, rewards forfeited to pool.
    const poolBefore = await staking.rewardsPoolBalance();
    const soulBefore = await soul.balanceOf(alice.address);
    await staking.connect(alice).unstake(0, false);
    expect((await soul.balanceOf(alice.address)) - soulBefore).to.equal(SOUL("1000"));
    expect(await staking.rewardsPoolBalance()).to.equal(poolBefore); // rewards stayed
    void bob;
  });

  it("banned locked unstake reverts until maturity (confiscation window)", async () => {
    const ctx = await loadFixture(fixture);
    const { alice, moderation, staking, soul, addrs } = ctx;
    await soul.connect(alice).approve(addrs.staking, ethers.MaxUint256);
    await staking.connect(alice).stake(SOUL("1000"), 4); // 120d
    await moderation.ban(alice.address, "abuse");
    await expect(staking.connect(alice).unstake(0, true)).to.be.revertedWithCustomError(staking, "Banned");
    await time.increase(120 * DAY + 1);
    const before = await soul.balanceOf(alice.address);
    await staking.connect(alice).unstake(0, false);
    expect((await soul.balanceOf(alice.address)) - before).to.equal(SOUL("1000")); // principal only
  });

  it("unban restores access; status falls back to Warned if warnings remain", async () => {
    const ctx = await loadFixture(fixture);
    const { alice, moderation, router, faucet, addrs } = ctx;
    await moderation.warn(alice.address, "w1");
    await moderation.ban(alice.address, "b1");
    await moderation.warn(alice.address, "warn while banned");
    expect(await moderation.statusOf(alice.address)).to.equal(2); // still banned
    expect(await moderation.warningCount(alice.address)).to.equal(2);
    await expect(moderation.unban(alice.address, "appeal ok")).to.emit(moderation, "Unbanned");
    expect(await moderation.statusOf(alice.address)).to.equal(1); // Warned fallback
    await router.connect(alice).swapExactTokensForTokens(USDC("10"), 0, [addrs.usdc, addrs.soul], alice.address, DEADLINE());
    await faucet.connect(alice).claim();
    await moderation.clearWarnings(alice.address);
    expect(await moderation.statusOf(alice.address)).to.equal(0);
  });
});

describe("Moderation: flags & auto-ban", () => {
  it("flag by owner/flagger, list/count, clearFlag resets; stranger cannot flag", async () => {
    const ctx = await loadFixture(fixture);
    const { alice, bob, attacker, moderation, points, addrs } = ctx;
    await expect(moderation.connect(attacker).flag(alice.address, "x")).to.be.revertedWithCustomError(moderation, "NotFlagger");
    await moderation.flag(alice.address, "suspicious");
    await moderation.setFlagger(bob.address, true);
    await moderation.connect(bob).flag(alice.address, "again");
    await moderation.flag(bob.address, "also");
    expect(await moderation.isFlagged(alice.address)).to.equal(true);
    expect(await moderation.flagCount(alice.address)).to.equal(2);
    expect(await moderation.flaggedCount()).to.equal(2);
    expect(await moderation.flaggedList()).to.deep.equal([alice.address, bob.address]);
    const [flagged, flags, reason] = await moderation.getFlagInfo(alice.address);
    expect(flagged).to.equal(true);
    expect(flags).to.equal(2);
    expect(reason).to.equal("again");
    await moderation.clearFlag(alice.address);
    expect(await moderation.isFlagged(alice.address)).to.equal(false);
    expect(await moderation.flagCount(alice.address)).to.equal(0);
    expect(await moderation.flaggedList()).to.deep.equal([bob.address]);
    void points; void addrs;
  });

  it("auto-ban off by default; on with threshold bans at threshold", async () => {
    const ctx = await loadFixture(fixture);
    const { alice, bob, moderation } = ctx;
    expect(await moderation.autoBanEnabled()).to.equal(false);
    for (let i = 0; i < 5; i++) await moderation.flag(alice.address, "spam");
    expect(await moderation.isBanned(alice.address)).to.equal(false);
    await moderation.setAutoBan(true, 3);
    await moderation.flag(bob.address, "a");
    await moderation.flag(bob.address, "b");
    expect(await moderation.isBanned(bob.address)).to.equal(false);
    await expect(moderation.flag(bob.address, "c")).to.emit(moderation, "Banned");
    expect(await moderation.isBanned(bob.address)).to.equal(true);
    const [, , reason] = await moderation.getRecord(bob.address);
    expect(reason).to.equal("auto-ban: flag threshold reached");
    await moderation.setAutoBan(false, 0);
    expect(await moderation.autoBanEnabled()).to.equal(false);
  });

  it("promo brute force: tryRedeemCode counts attempts, flags at 10; redeemCode revert records nothing", async () => {
    const ctx = await loadFixture(fixture);
    const { alice, points, moderation } = ctx;
    const code = "REAL-CODE-9x8y7z";
    await points.createCode(ethers.keccak256(ethers.toUtf8Bytes(code)), 25, 5, 0);
    await expect(points.connect(alice).redeemCode("guess-0")).to.be.revertedWithCustomError(points, "CodeNotFound");
    expect(await points.invalidCodeAttempts(alice.address)).to.equal(0); // revert rolls back
    for (let i = 1; i <= 9; i++) {
      expect(await points.connect(alice).tryRedeemCode.staticCall(`guess-${i}`)).to.equal(false);
      await points.connect(alice).tryRedeemCode(`guess-${i}`);
    }
    expect(await points.invalidCodeAttempts(alice.address)).to.equal(9);
    expect(await moderation.isFlagged(alice.address)).to.equal(false);
    await expect(points.connect(alice).tryRedeemCode("guess-10"))
      .to.emit(points, "InvalidCodeAttempt")
      .withArgs(alice.address, ethers.keccak256(ethers.toUtf8Bytes("guess-10")), 10);
    expect(await moderation.isFlagged(alice.address)).to.equal(true);
    expect(await moderation.flagCount(alice.address)).to.equal(1);
    // Valid code via tryRedeemCode still works and returns true.
    expect(await points.connect(alice).tryRedeemCode.staticCall(code)).to.equal(true);
    await points.connect(alice).tryRedeemCode(code);
    expect(await points.points(alice.address)).to.equal(25);
    // Already-redeemed via try path counts as invalid attempt.
    await points.connect(alice).tryRedeemCode(code);
    expect(await points.invalidCodeAttempts(alice.address)).to.equal(11);
  });

  it("faucet tryClaim: success true, cooldown spam counted and flagged at 10", async () => {
    const ctx = await loadFixture(fixture);
    const { alice, faucet, moderation, soul } = ctx;
    expect(await faucet.connect(alice).tryClaim.staticCall()).to.equal(true);
    await faucet.connect(alice).tryClaim();
    expect(await soul.balanceOf(alice.address)).to.equal(SOUL("100002"));
    for (let i = 0; i < 10; i++) {
      expect(await faucet.connect(alice).tryClaim.staticCall()).to.equal(false);
      await faucet.connect(alice).tryClaim();
    }
    expect(await faucet.abuseAttempts(alice.address)).to.equal(10);
    expect(await moderation.isFlagged(alice.address)).to.equal(true);
    // Reverting claim() unchanged.
    await expect(faucet.connect(alice).claim()).to.be.revertedWithCustomError(faucet, "CooldownActive");
    await time.increase(DAY + 1);
    await faucet.connect(alice).claim();
  });
});

describe("Confiscation escrow: seize / appeal / return / release", () => {
  it("confiscate points -> escrow case exact; appeal by banned user; approve returns points + unbans", async () => {
    const ctx = await loadFixture(fixture);
    const { owner, alice, bob, moderation, points, escrow, addrs } = ctx;
    await points.awardPoints(alice.address, 350, "admin");
    await moderation.ban(alice.address, "cheating");
    await expect(points.confiscatePoints(alice.address, "cheating"))
      .to.emit(points, "PointsConfiscated")
      .withArgs(alice.address, 350, "cheating", owner.address);
    expect(await points.points(alice.address)).to.equal(0);
    expect(await points.confiscatedPointsTotal()).to.equal(350);
    const [caseId, active] = await escrow.caseOf(alice.address);
    expect(active).to.equal(true);
    expect(caseId).to.equal(0);
    const c = await escrow.getCase(0);
    expect(c.user).to.equal(alice.address);
    expect(c.status).to.equal(0); // Seized
    expect(c.pointsAmount).to.equal(350);
    expect(c.appealDeadline).to.be.gt(await time.latest());
    // Release too early reverts.
    await expect(escrow.releaseToProject(0)).to.be.revertedWithCustomError(escrow, "ReleaseTooEarly");
    // Only the case user can appeal; banned user CAN appeal.
    await expect(escrow.connect(bob).submitAppeal(0, "ipfs://ev", ethers.ZeroHash, "x"))
      .to.be.revertedWithCustomError(escrow, "NotCaseUser");
    await expect(escrow.connect(alice).submitAppeal(0, "ipfs://evidence", ethers.keccak256(ethers.toUtf8Bytes("ev")), "@alice"))
      .to.emit(escrow, "AppealSubmitted");
    expect((await escrow.getCase(0)).status).to.equal(1);
    // Release blocked while appeal pending, even after deadline.
    await time.increase(31 * DAY);
    await expect(escrow.releaseToProject(0)).to.be.revertedWithCustomError(escrow, "ReleaseTooEarly");
    // Approve: points restored exactly + unban.
    await expect(escrow.approveAppeal(0, true)).to.emit(points, "PointsRestored").withArgs(alice.address, 350);
    expect(await points.points(alice.address)).to.equal(350);
    expect(await moderation.isBanned(alice.address)).to.equal(false);
    expect((await escrow.getCase(0)).status).to.equal(2); // Returned
    const [, activeAfter] = await escrow.caseOf(alice.address);
    expect(activeAfter).to.equal(false);
    // Double return / release impossible.
    await expect(escrow.approveAppeal(0, true)).to.be.revertedWithCustomError(escrow, "InvalidStatus");
    await expect(escrow.releaseToProject(0)).to.be.revertedWithCustomError(escrow, "ReleaseTooEarly");
    await expect(escrow.connect(alice).submitAppeal(0, "", ethers.ZeroHash, ""))
      .to.be.revertedWithCustomError(escrow, "InvalidStatus");
    void addrs;
  });

  it("confiscate staking -> escrow holds exact SOUL principal+rewards; approve returns exact + points", async () => {
    const ctx = await loadFixture(fixture);
    const { alice, moderation, staking, points, escrow, soul, addrs } = ctx;
    await soul.connect(alice).approve(addrs.staking, ethers.MaxUint256);
    await staking.connect(alice).stake(SOUL("1000"), 0);
    await staking.connect(alice).stake(SOUL("2000"), 1);
    await time.increase(365 * DAY);
    const pending0 = await staking.pendingRewards(alice.address, 0); // 50
    const pending1 = await staking.pendingRewards(alice.address, 1); // 240
    await moderation.ban(alice.address, "abuse");
    const escrowBefore = await soul.balanceOf(addrs.escrow);
    const tx = await staking.confiscate(alice.address, "abuse");
    await tx.wait();
    const expectedSoul = SOUL("3000") + pending0 + pending1;
    // Rewards computed at confiscation block may differ by ~1s accrual.
    const seized = (await soul.balanceOf(addrs.escrow)) - escrowBefore;
    expect(seized).to.be.closeTo(expectedSoul, SOUL("0.01"));
    const c = await escrow.getCase(0);
    expect(c.soulAmount).to.equal(seized);
    expect(c.pointsAmount).to.be.gt(0); // staking points snapshot
    expect(await staking.totalStaked()).to.equal(0);
    expect((await staking.getPosition(alice.address, 0)).active).to.equal(false);
    expect((await staking.getPosition(alice.address, 1)).active).to.equal(false);
    expect(await escrow.totalLiabilities(addrs.soul)).to.equal(seized);
    // Appeal + approve returns exact SOUL and restores points snapshot.
    await escrow.connect(alice).submitAppeal(0, "ipfs://ev", ethers.ZeroHash, "");
    const aliceBefore = await soul.balanceOf(alice.address);
    const pointsBefore = await points.points(alice.address);
    await escrow.approveAppeal(0, true);
    expect((await soul.balanceOf(alice.address)) - aliceBefore).to.equal(seized);
    expect((await points.points(alice.address)) - pointsBefore).to.equal(c.pointsAmount);
    expect(await escrow.totalLiabilities(addrs.soul)).to.equal(0);
    expect(await moderation.isBanned(alice.address)).to.equal(false);
  });

  it("confiscate presale allocation (finalized) -> escrow tokens; claim blocked; approve returns tokens", async () => {
    const ctx = await loadFixture(fixture);
    const { alice, bob, carol, moderation, launchpad, escrow, addrs } = ctx;
    const { id, token } = await createPresale(ctx);
    await launchpad.connect(alice).contribute(id, { value: ETH("1.5") });
    await launchpad.connect(bob).contribute(id, { value: ETH("1") });
    await time.increase(7 * DAY + 1);
    await launchpad.connect(carol).finalize(id);
    await moderation.ban(alice.address, "sybil");
    await expect(launchpad.confiscatePresale(id, alice.address, "sybil"))
      .to.emit(launchpad, "PresaleConfiscated")
      .withArgs(id, alice.address, TOK("1500"), 0, "sybil", ctx.owner.address);
    expect(await token.balanceOf(addrs.escrow)).to.equal(TOK("1500"));
    expect(await launchpad.hasClaimed(id, alice.address)).to.equal(true);
    await moderation.unban(alice.address, "test claim block");
    await expect(launchpad.connect(alice).claim(id)).to.be.revertedWithCustomError(launchpad, "AlreadyClaimed");
    await expect(launchpad.confiscatePresale(id, alice.address, "again"))
      .to.be.revertedWithCustomError(launchpad, "NothingToConfiscate");
    // Appeal approve returns exact tokens.
    await escrow.connect(alice).submitAppeal(0, "ipfs://ev", ethers.ZeroHash, "");
    await escrow.approveAppeal(0, false);
    expect(await token.balanceOf(alice.address)).to.equal(TOK("1500"));
    expect(await token.balanceOf(addrs.escrow)).to.equal(0);
    // Bob unaffected.
    await launchpad.connect(bob).claim(id);
    expect(await token.balanceOf(bob.address)).to.equal(TOK("1000"));
  });

  it("confiscate refundable ETH (failed sale); reject appeal -> grace -> release to project exact", async () => {
    const ctx = await loadFixture(fixture);
    const { alice, feeWallet, launchpad, escrow, addrs } = ctx;
    const { id } = await createPresale(ctx);
    await launchpad.connect(alice).contribute(id, { value: ETH("1") }); // below softcap
    await time.increase(7 * DAY + 1);
    expect(await launchpad.presaleState(id)).to.equal(3);
    await launchpad.confiscatePresale(id, alice.address, "abuse");
    expect(await ethers.provider.getBalance(addrs.escrow)).to.equal(ETH("1"));
    expect((await escrow.getCase(0)).ethAmount).to.equal(ETH("1"));
    await expect(launchpad.connect(alice).refund(id)).to.be.revertedWithCustomError(launchpad, "AlreadyRefunded");
    await escrow.connect(alice).submitAppeal(0, "ipfs://ev", ethers.ZeroHash, "");
    await expect(escrow.rejectAppeal(0, "evidence insufficient")).to.emit(escrow, "AppealRejected");
    expect((await escrow.getCase(0)).status).to.equal(3); // Rejected
    await expect(escrow.releaseToProject(0)).to.be.revertedWithCustomError(escrow, "ReleaseTooEarly");
    await time.increase(7 * DAY + 1); // grace period
    const feeBefore = await ethers.provider.getBalance(feeWallet.address);
    await expect(escrow.releaseToProject(0)).to.emit(escrow, "ReleasedToProject");
    expect((await ethers.provider.getBalance(feeWallet.address)) - feeBefore).to.equal(ETH("1"));
    expect((await escrow.getCase(0)).status).to.equal(4); // Released
    await expect(escrow.releaseToProject(0)).to.be.revertedWithCustomError(escrow, "ReleaseTooEarly");
    await expect(escrow.approveAppeal(0, true)).to.be.revertedWithCustomError(escrow, "InvalidStatus");
  });

  it("no appeal: release only after appeal window expiry; points stay burned", async () => {
    const ctx = await loadFixture(fixture);
    const { alice, feeWallet, points, staking, escrow, soul, addrs } = ctx;
    await points.awardPoints(alice.address, 100, "admin");
    await soul.connect(alice).approve(addrs.staking, ethers.MaxUint256);
    await staking.connect(alice).stake(SOUL("500"), 0);
    await points.confiscatePoints(alice.address, "abuse");
    await staking.confiscate(alice.address, "abuse"); // appends to same case
    expect(await escrow.caseCount()).to.equal(1);
    const c = await escrow.getCase(0);
    expect(c.pointsAmount).to.be.gte(100);
    expect(c.soulAmount).to.be.gte(SOUL("500"));
    await time.increase(30 * DAY - 60);
    await expect(escrow.releaseToProject(0)).to.be.revertedWithCustomError(escrow, "ReleaseTooEarly");
    await time.increase(120);
    const feeBefore = await soul.balanceOf(feeWallet.address);
    await escrow.releaseToProject(0);
    expect((await soul.balanceOf(feeWallet.address)) - feeBefore).to.equal(c.soulAmount);
    expect(await points.points(alice.address)).to.equal(0); // burned
    expect(await escrow.casesByStatus(4)).to.deep.equal([0n]);
  });

  it("multiple seizures append to one active case with asset list; new case after return", async () => {
    const ctx = await loadFixture(fixture);
    const { alice, bob, carol, points, staking, launchpad, escrow, soul, addrs } = ctx;
    await points.awardPoints(alice.address, 10, "admin");
    await soul.connect(alice).approve(addrs.staking, ethers.MaxUint256);
    await staking.connect(alice).stake(SOUL("100"), 0);
    const { id, token } = await createPresale(ctx);
    await launchpad.connect(alice).contribute(id, { value: ETH("1") });
    await launchpad.connect(bob).contribute(id, { value: ETH("1.5") });
    await time.increase(7 * DAY + 1);
    await launchpad.connect(carol).finalize(id);

    await points.confiscatePoints(alice.address, "r1");
    await staking.confiscate(alice.address, "r2");
    await launchpad.confiscatePresale(id, alice.address, "r3");
    expect(await escrow.caseCount()).to.equal(1);
    const [tokens, amounts] = await escrow.getCaseAssets(0);
    expect([...tokens]).to.have.members([addrs.soul, await token.getAddress()]);
    expect(amounts[tokens.indexOf(addrs.soul)]).to.be.gte(SOUL("100"));
    expect(amounts[tokens.indexOf(await token.getAddress())]).to.equal(TOK("1000"));
    // Return everything, then a fresh seizure opens case 1.
    await escrow.connect(alice).submitAppeal(0, "", ethers.ZeroHash, "");
    await escrow.approveAppeal(0, false);
    expect(await token.balanceOf(alice.address)).to.equal(TOK("1000"));
    await points.confiscatePoints(alice.address, "again");
    expect(await escrow.caseCount()).to.equal(2);
    const [caseId, active] = await escrow.caseOf(alice.address);
    expect(active).to.equal(true);
    expect(caseId).to.equal(1);
  });

  it("confiscation reverts when escrow not configured (never direct to project)", async () => {
    const ctx = await loadFixture(fixture);
    const { owner, alice, soul, addrs } = ctx;
    const points2 = await ethers.deployContract("LuminaPoints", [owner.address]);
    await points2.awardPoints(alice.address, 5, "admin");
    await expect(points2.confiscatePoints(alice.address, "x")).to.be.revertedWithCustomError(points2, "EscrowNotSet");
    expect(await points2.points(alice.address)).to.equal(5);
    const staking2 = await ethers.deployContract("LuminaStaking", [addrs.soul, addrs.points, owner.address]);
    await expect(staking2.confiscate(alice.address, "x")).to.be.revertedWithCustomError(staking2, "EscrowNotSet");
    const launchpad2 = await ethers.deployContract("Launchpad", [
      addrs.factory, addrs.router, addrs.weth, addrs.locker, owner.address, owner.address,
    ]);
    await expect(launchpad2.confiscatePresale(0, alice.address, "x")).to.be.revertedWithCustomError(launchpad2, "EscrowNotSet");
    void soul;
  });

  it("non-owner cannot decide/release; appeal windows configurable", async () => {
    const ctx = await loadFixture(fixture);
    const { alice, attacker, points, escrow } = ctx;
    await points.awardPoints(alice.address, 10, "admin");
    await points.confiscatePoints(alice.address, "x");
    await escrow.connect(alice).submitAppeal(0, "", ethers.ZeroHash, "");
    await expect(escrow.connect(attacker).approveAppeal(0, true)).to.be.revertedWithCustomError(escrow, "OwnableUnauthorizedAccount");
    await expect(escrow.connect(attacker).rejectAppeal(0, "x")).to.be.revertedWithCustomError(escrow, "OwnableUnauthorizedAccount");
    await expect(escrow.connect(attacker).releaseToProject(0)).to.be.revertedWithCustomError(escrow, "OwnableUnauthorizedAccount");
    expect(await escrow.appealWindow()).to.equal(30 * DAY);
    expect(await escrow.gracePeriod()).to.equal(7 * DAY);
    await escrow.setAppealWindow(14 * DAY);
    await escrow.setGracePeriod(3 * DAY);
    expect(await escrow.appealWindow()).to.equal(14 * DAY);
    expect(await escrow.gracePeriod()).to.equal(3 * DAY);
  });
});

describe("LuminaPoints: holder enumeration & event completeness (leaderboard)", () => {
  it("holders tracked once per earner; balances reconstructable from events incl. confiscate/restore", async () => {
    const ctx = await loadFixture(fixture);
    const { alice, bob, carol, points, escrow, checkIn } = ctx;
    await points.awardPoints(alice.address, 100, "admin");
    await points.awardPoints(alice.address, 50, "admin"); // same holder once
    await checkIn.connect(bob).checkIn(); // 10 via minter
    const code = "HOLDER-CODE-1";
    await points.createCode(ethers.keccak256(ethers.toUtf8Bytes(code)), 30, 5, 0);
    await points.connect(carol).redeemCode(code);
    expect(await points.pointsHolderCount()).to.equal(3);
    expect(await points.pointsHolders()).to.deep.equal([alice.address, bob.address, carol.address]);
    expect(await points.isPointsHolder(alice.address)).to.equal(true);
    expect(await points.pointsHolderAt(1)).to.equal(bob.address);

    await points.confiscatePoints(alice.address, "abuse");
    expect(await points.pointsHolderCount()).to.equal(3); // holder kept, balance 0
    await escrow.connect(alice).submitAppeal(0, "", ethers.ZeroHash, "");
    await escrow.approveAppeal(0, false);
    expect(await points.points(alice.address)).to.equal(150);

    // Event-sourced reconstruction: awarded - confiscated + restored.
    const awarded = await points.queryFilter(points.filters.PointsAwarded());
    const confiscated = await points.queryFilter(points.filters.PointsConfiscated());
    const restored = await points.queryFilter(points.filters.PointsRestored());
    const balance = new Map<string, bigint>();
    const add = (u: string, v: bigint) => balance.set(u, (balance.get(u) ?? 0n) + v);
    for (const e of awarded) add((e as any).args.user, (e as any).args.amount);
    for (const e of confiscated) add((e as any).args.user, -(e as any).args.amount);
    for (const e of restored) add((e as any).args.user, (e as any).args.amount);
    for (const holder of await points.pointsHolders()) {
      expect(balance.get(holder) ?? 0n).to.equal(await points.points(holder));
    }
  });
});
