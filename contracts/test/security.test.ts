import { expect } from "chai";
import { ethers } from "hardhat";
import { loadFixture, time } from "@nomicfoundation/hardhat-toolbox/network-helpers";

/**
 * Exploit-style regression tests from the security audit. Each test names
 * the attack it attempts; fixes are in the contracts, accepted risks are
 * documented in contracts/README.md ("Security audit" section).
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
  await router.setSoulToken(await soul.getAddress());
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

describe("Security: reentrancy", () => {
  it("flash-swap callback cannot reenter same pair (mint/skim/sync/swap locked); unpaid flash reverts", async () => {
    const ctx = await loadFixture(fixture);
    const { alice, soul, usdc, pairSoulUsdc, addrs } = ctx;
    const flash = await ethers.deployContract("FlashAttacker");
    const flashAddr = await flash.getAddress();
    // Borrow 100 SOUL, repay 100 SOUL (k preserved exactly).
    await soul.transfer(flashAddr, SOUL("100"));
    const token0 = await pairSoulUsdc.token0();
    const [amount0Out, amount1Out] = token0 === addrs.soul ? [SOUL("100"), 0n] : [0n, SOUL("100")];
    await flash.configure(addrs.pairSoulUsdc ?? (await pairSoulUsdc.getAddress()), addrs.soul, SOUL("100"));
    await flash.attack(amount0Out, amount1Out);
    expect(await flash.mintReentrySucceeded()).to.equal(false);
    expect(await flash.skimReentrySucceeded()).to.equal(false);
    expect(await flash.syncReentrySucceeded()).to.equal(false);
    expect(await flash.swapReentrySucceeded()).to.equal(false);
    expect(await soul.balanceOf(flashAddr)).to.equal(SOUL("100")); // borrowed + repaid, no profit

    // Unpaid flash swap: no repayment -> k invariant reverts everything.
    const flash2 = await ethers.deployContract("FlashAttacker");
    await flash2.configure(await pairSoulUsdc.getAddress(), addrs.soul, 0);
    await expect(flash2.attack(amount0Out, amount1Out)).to.be.revertedWithCustomError(pairSoulUsdc, "InsufficientInputAmount");
    expect(await soul.balanceOf(await flash2.getAddress())).to.equal(0);
    void alice; void usdc;
  });

  it("hook token cannot skim during pair swap/burn, and mint-time hook theft reverts atomically", async () => {
    const ctx = await loadFixture(fixture);
    const { owner, alice, attacker, usdc, factory, router, addrs } = ctx;
    const hook = await ethers.deployContract("HookToken", [TOK("1000000")]);
    const hookAddr = await hook.getAddress();
    await hook.transfer(alice.address, TOK("10000"));
    await hook.approve(addrs.router, ethers.MaxUint256);
    await router.addLiquidity(hookAddr, addrs.usdc, TOK("10000"), USDC("5000"), 0, 0, owner.address, DEADLINE());
    const pairAddr = await factory.getPair(hookAddr, addrs.usdc);
    const pair = await ethers.getContractAt("LuminaPair", pairAddr);

    // Swap HOOK out: transfer pair->alice fires hook trying pair.skim(attacker).
    await hook.arm(pairAddr, pair.interface.encodeFunctionData("skim", [attacker.address]), pairAddr);
    await usdc.connect(alice).approve(addrs.router, ethers.MaxUint256);
    await router.connect(alice).swapExactTokensForTokens(USDC("100"), 0, [addrs.usdc, hookAddr], alice.address, DEADLINE());
    expect(await hook.hookCalls()).to.equal(1);
    expect(await hook.lastHookSuccess()).to.equal(false); // pair lock held
    expect(await hook.balanceOf(attacker.address)).to.equal(0);

    // Mint-time hook: addLiquidity(usdc, hook) transfers usdc first, then the
    // hook transfer fires pair.mint(attacker) which would steal the LP; the
    // router's own mint then finds nothing and the whole tx reverts.
    await hook.connect(alice).approve(addrs.router, ethers.MaxUint256);
    const aliceHookBefore = await hook.balanceOf(alice.address);
    const aliceUsdcBefore = await usdc.balanceOf(alice.address);
    await hook.arm(pairAddr, pair.interface.encodeFunctionData("mint", [attacker.address]), pairAddr);
    await expect(
      router.connect(alice).addLiquidity(addrs.usdc, hookAddr, USDC("500"), TOK("1000"), 0, 0, alice.address, DEADLINE())
    ).to.be.reverted;
    expect(await hook.balanceOf(alice.address)).to.equal(aliceHookBefore);
    expect(await usdc.balanceOf(alice.address)).to.equal(aliceUsdcBefore);
    expect(await pair.balanceOf(attacker.address)).to.equal(0);
  });

  it("ETH refund receivers cannot reenter router/tokenFactory/launchpad for a second payout", async () => {
    const ctx = await loadFixture(fixture);
    const { alice, router, tokenFactory, launchpad, soul, addrs } = ctx;
    const receiver = await ethers.deployContract("ReentrantReceiver", { value: ETH("10") });
    const receiverAddr = await receiver.getAddress();

    // swapETHForExactTokens with excess: refund receive() reenters same swap (0 value).
    const amounts = await router.getAmountsIn(SOUL("10"), [addrs.weth, addrs.soul]);
    const swapData = router.interface.encodeFunctionData("swapETHForExactTokens", [
      SOUL("10"), [addrs.weth, addrs.soul], receiverAddr, DEADLINE(),
    ]);
    await receiver.armEthAttack(addrs.router, swapData);
    const soulBefore = await soul.balanceOf(receiverAddr);
    await receiver.executeOrRevert(addrs.router, swapData, { value: amounts[0] + ETH("1") });
    expect(await receiver.lastAttackSuccess()).to.equal(false);
    expect((await soul.balanceOf(receiverAddr)) - soulBefore).to.equal(SOUL("10")); // exactly once

    // TokenFactory overpayment refund reentry.
    const createData = tokenFactory.interface.encodeFunctionData("createToken", ["Reenter", "RE", TOK("1000"), ""]);
    await receiver.armEthAttack(addrs.tokenFactory, createData);
    const createdBefore = await tokenFactory.tokensCreated();
    await receiver.executeOrRevert(addrs.tokenFactory, createData, { value: ETH("0.01") });
    expect(await receiver.lastAttackSuccess()).to.equal(false);
    expect(await tokenFactory.tokensCreated()).to.equal(createdBefore + 1n);

    // Launchpad contribute excess refund + failed-sale refund reentry.
    const { id, params } = await createPresale(ctx);
    const contributeData = launchpad.interface.encodeFunctionData("contribute", [id]);
    await receiver.armEthAttack(addrs.launchpad, contributeData);
    // maxContribution is 2 ETH; send 3 -> 1 refunded, reentry attempt fails.
    await receiver.executeOrRevert(addrs.launchpad, contributeData, { value: ETH("3") });
    expect(await receiver.lastAttackSuccess()).to.equal(false);
    expect(await launchpad.contributionOf(id, receiverAddr)).to.equal(ETH("2"));
    await launchpad.connect(alice).contribute(id, { value: ETH("0.5") }); // total 2.5 >= soft
    await time.increaseTo(params.endTime + 1);
    // Cancel by owner -> refunds; receiver refund reentry must fail (guard + flag).
    await launchpad.cancelPresale(id);
    const refundData = launchpad.interface.encodeFunctionData("refund", [id]);
    await receiver.armEthAttack(addrs.launchpad, refundData);
    const ethBefore = await ethers.provider.getBalance(receiverAddr);
    await receiver.executeOrRevert(addrs.launchpad, refundData);
    expect(await receiver.lastAttackSuccess()).to.equal(false);
    expect((await ethers.provider.getBalance(receiverAddr)) - ethBefore).to.equal(ETH("2")); // once
    await expect(receiver.executeOrRevert(addrs.launchpad, refundData)).to.be.reverted;
  });

  it("finalize remainder receiver cannot reenter finalize; claim hook cannot double-claim", async () => {
    const ctx = await loadFixture(fixture);
    const { alice, launchpad, addrs } = ctx;
    const creator = await ethers.deployContract("ReentrantReceiver", { value: ETH("1") });
    const creatorAddr = await creator.getAddress();
    const token = await ethers.deployContract("TestToken", ["HookPre", "HP", 18, TOK("1000000"), creatorAddr]);
    const tokenAddr = await token.getAddress();
    await creator.approveToken(tokenAddr, addrs.launchpad, ethers.MaxUint256);
    const now = await time.latest();
    const createData = launchpad.interface.encodeFunctionData("createPresale", [
      tokenAddr, TOK("1000"), TOK("800"), ETH("2"), ETH("4"), ETH("0.1"), ETH("2"),
      now - 60, now + 7 * DAY, 7000, 180 * DAY, "",
    ]);
    await creator.executeOrRevert(addrs.launchpad, createData);
    const id = 0n;
    await launchpad.connect(alice).contribute(id, { value: ETH("2") });
    await time.increase(7 * DAY + 1);
    const finalizeData = launchpad.interface.encodeFunctionData("finalize", [id]);
    await creator.armEthAttack(addrs.launchpad, finalizeData);
    await creator.executeOrRevert(addrs.launchpad, finalizeData);
    expect(await creator.lastAttackSuccess()).to.equal(false);
    expect(await launchpad.presaleState(id)).to.equal(4);
    await launchpad.connect(alice).claim(id);
    expect(await token.balanceOf(alice.address)).to.equal(TOK("2000"));
    await expect(launchpad.connect(alice).claim(id)).to.be.revertedWithCustomError(launchpad, "AlreadyClaimed");
  });

  it("faucet/staking hook-token reentry blocked by guards; WETH withdraw reentry gets nothing extra", async () => {
    const ctx = await loadFixture(fixture);
    const { alice, faucet, points, weth, addrs } = ctx;
    const hook = await ethers.deployContract("HookToken", [TOK("1000000")]);
    const hookAddr = await hook.getAddress();
    await faucet.setTokenAmount(hookAddr, TOK("10"));
    await hook.transfer(addrs.faucet, TOK("1000"));
    await hook.arm(addrs.faucet, faucet.interface.encodeFunctionData("claim", []), addrs.faucet);
    await faucet.connect(alice).claim();
    expect(await hook.hookCalls()).to.equal(1);
    expect(await hook.lastHookSuccess()).to.equal(false);
    expect(await hook.balanceOf(alice.address)).to.equal(TOK("10")); // once

    // Staking with hook token as the staked asset.
    const staking2 = await ethers.deployContract("LuminaStaking", [hookAddr, addrs.points, ctx.owner.address]);
    await points.setMinter(await staking2.getAddress(), true);
    await hook.transfer(alice.address, TOK("10000"));
    await hook.connect(alice).approve(await staking2.getAddress(), ethers.MaxUint256);
    await hook.approve(await staking2.getAddress(), ethers.MaxUint256);
    await staking2.fundRewards(TOK("10000"));
    await staking2.connect(alice).stake(TOK("1000"), 0);
    await time.increase(365 * DAY);
    await hook.arm(
      await staking2.getAddress(),
      staking2.interface.encodeFunctionData("unstake", [0, false]),
      await staking2.getAddress()
    );
    await staking2.connect(alice).claimRewards(0); // 50 HOOK rewards
    expect(await hook.lastHookSuccess()).to.equal(false);
    const pos = await staking2.getPosition(alice.address, 0);
    expect(pos.active).to.equal(true); // unstake reentry did not happen
    await staking2.connect(alice).unstake(0, false);

    // WETH withdraw: burn-before-send means reentry has no balance.
    const receiver = await ethers.deployContract("ReentrantReceiver", { value: ETH("5") });
    const receiverAddr = await receiver.getAddress();
    await receiver.executeOrRevert(addrs.weth, weth.interface.encodeFunctionData("deposit", []), { value: ETH("2") });
    await receiver.armEthAttack(addrs.weth, weth.interface.encodeFunctionData("withdraw", [ETH("2")]));
    const ethBefore = await ethers.provider.getBalance(receiverAddr);
    await receiver.executeOrRevert(addrs.weth, weth.interface.encodeFunctionData("withdraw", [ETH("2")]));
    expect(await receiver.lastAttackSuccess()).to.equal(false);
    expect((await ethers.provider.getBalance(receiverAddr)) - ethBefore).to.equal(ETH("2"));
    expect(await weth.balanceOf(receiverAddr)).to.equal(0);
  });
});

describe("Security: access control", () => {
  it("attacker cannot call any owner/feeToSetter/reporter/minter/flagger/seizor function", async () => {
    const ctx = await loadFixture(fixture);
    const {
      attacker, alice, factory, router, points, staking, checkIn, faucet, tokenFactory,
      launchpad, locker, moderation, escrow, pairSoulUsdc, addrs,
    } = ctx;
    const a = attacker.address;
    const ownable = "OwnableUnauthorizedAccount";
    const calls: Array<[any, () => Promise<any>, string]> = [
      [factory, () => factory.connect(attacker).setFeeTo(a), "Forbidden"],
      [factory, () => factory.connect(attacker).setFeeToSetter(a), "Forbidden"],
      [router, () => router.connect(attacker).setFeeBps(0), "Forbidden"],
      [router, () => router.connect(attacker).setPointsConfig(a, a), "Forbidden"],
      [router, () => router.connect(attacker).setModeration(a), "Forbidden"],
      [pairSoulUsdc, () => pairSoulUsdc.connect(attacker).initialize(a, a), "Forbidden"],
      [points, () => points.connect(attacker).setReporter(a, true), ownable],
      [points, () => points.connect(attacker).setMinter(a, true), ownable],
      [points, () => points.connect(attacker).setVolumeRates(1, 1000000), ownable],
      [points, () => points.connect(attacker).setSocialPoints(1000000), ownable],
      [points, () => points.connect(attacker).pause(), ownable],
      [points, () => points.connect(attacker).unpause(), ownable],
      [points, () => points.connect(attacker).createCode(ethers.ZeroHash, 100, 100, 0), ownable],
      [points, () => points.connect(attacker).deactivateCode(ethers.ZeroHash), ownable],
      [points, () => points.connect(attacker).approveSocialClaim(a), ownable],
      [points, () => points.connect(attacker).rejectSocialClaim(a), ownable],
      [points, () => points.connect(attacker).confiscatePoints(alice.address, "x"), ownable],
      [points, () => points.connect(attacker).setModeration(a), ownable],
      [points, () => points.connect(attacker).setEscrow(a), ownable],
      [points, () => points.connect(attacker).restorePoints(a, 1000000), "NotEscrow"],
      [points, () => points.connect(attacker).awardPoints(a, 1000000, "admin"), "NotMinter"],
      [points, () => points.connect(attacker).reportTrade(a, USDC("1000000")), "NotReporter"],
      [staking, () => staking.connect(attacker).setTierApr(0, 100000), ownable],
      [staking, () => staking.connect(attacker).pause(), ownable],
      [staking, () => staking.connect(attacker).fundRewards(1), ownable],
      [staking, () => staking.connect(attacker).confiscate(alice.address, "x"), ownable],
      [staking, () => staking.connect(attacker).setModeration(a), ownable],
      [staking, () => staking.connect(attacker).setEscrow(a), ownable],
      [checkIn, () => checkIn.connect(attacker).setSchedule(1000000, 0, 0), ownable],
      [checkIn, () => checkIn.connect(attacker).pause(), ownable],
      [checkIn, () => checkIn.connect(attacker).setModeration(a), ownable],
      [faucet, () => faucet.connect(attacker).setAmounts(SOUL("1000000"), 0), ownable],
      [faucet, () => faucet.connect(attacker).setTokenAmount(addrs.soul, SOUL("1000000")), ownable],
      [faucet, () => faucet.connect(attacker).setCooldown(0), ownable],
      [faucet, () => faucet.connect(attacker).pause(), ownable],
      [faucet, () => faucet.connect(attacker).rescueTokens(addrs.soul, a, 1), ownable],
      [faucet, () => faucet.connect(attacker).setModeration(a), ownable],
      [tokenFactory, () => tokenFactory.connect(attacker).setCreationFee(0), ownable],
      [tokenFactory, () => tokenFactory.connect(attacker).setFeeTo(a), ownable],
      [tokenFactory, () => tokenFactory.connect(attacker).setModeration(a), ownable],
      [launchpad, () => launchpad.connect(attacker).setProjectFeeBps(0), ownable],
      [launchpad, () => launchpad.connect(attacker).setFeeTo(a), ownable],
      [launchpad, () => launchpad.connect(attacker).pause(), ownable],
      [launchpad, () => launchpad.connect(attacker).setModeration(a), ownable],
      [launchpad, () => launchpad.connect(attacker).setEscrow(a), ownable],
      [launchpad, () => launchpad.connect(attacker).confiscatePresale(0, alice.address, "x"), ownable],
      [moderation, () => moderation.connect(attacker).warn(alice.address, "x"), ownable],
      [moderation, () => moderation.connect(attacker).ban(alice.address, "x"), ownable],
      [moderation, () => moderation.connect(attacker).unban(a, "x"), "NotUnbanner"],
      [moderation, () => moderation.connect(attacker).clearWarnings(a), ownable],
      [moderation, () => moderation.connect(attacker).clearFlag(a), ownable],
      [moderation, () => moderation.connect(attacker).setFlagger(a, true), ownable],
      [moderation, () => moderation.connect(attacker).setUnbanner(a, true), ownable],
      [moderation, () => moderation.connect(attacker).setAutoBan(true, 1), ownable],
      [moderation, () => moderation.connect(attacker).flag(alice.address, "x"), "NotFlagger"],
      [escrow, () => escrow.connect(attacker).setSeizor(a, true), ownable],
      [escrow, () => escrow.connect(attacker).setFeeTo(a), ownable],
      [escrow, () => escrow.connect(attacker).setAppealWindow(1), ownable],
      [escrow, () => escrow.connect(attacker).setGracePeriod(0), ownable],
      [escrow, () => escrow.connect(attacker).approveAppeal(0, true), ownable],
      [escrow, () => escrow.connect(attacker).rejectAppeal(0, "x"), ownable],
      [escrow, () => escrow.connect(attacker).releaseToProject(0), ownable],
      [escrow, () => escrow.connect(attacker).openCase(a, "x", 0, ethers.ZeroAddress, 0), "NotSeizor"],
    ];
    for (const [contract, call, err] of calls) {
      await expect(call()).to.be.revertedWithCustomError(contract, err);
    }
    // Locker: stranger cannot withdraw someone else's lock.
    const { id } = await createPresale(ctx);
    void id;
    await ctx.soul.approve(addrs.locker, SOUL("10"));
    await locker.lock(addrs.soul, SOUL("10"), (await time.latest()) + DAY, alice.address);
    await expect(locker.connect(attacker).withdraw(0)).to.be.revertedWithCustomError(locker, "NotBeneficiary");
    // Cancel by stranger.
    await expect(launchpad.connect(attacker).cancelPresale(0)).to.be.revertedWithCustomError(
      launchpad, "NotCreatorOrOwner"
    );
  });
});

describe("Security: double-spend & replay", () => {
  it("promo code: reuse, case and whitespace variants all fail", async () => {
    const ctx = await loadFixture(fixture);
    const { alice, bob, points } = ctx;
    const code = "Lumina-Launch-2026-X9f27Q";
    await points.createCode(ethers.keccak256(ethers.toUtf8Bytes(code)), 77, 10, 0);
    await points.connect(alice).redeemCode(code);
    expect(await points.points(alice.address)).to.equal(77);
    await expect(points.connect(alice).redeemCode(code)).to.be.revertedWithCustomError(points, "CodeAlreadyRedeemed");
    // Variants hash differently -> unknown code, not a bypass.
    await expect(points.connect(alice).redeemCode(code.toLowerCase())).to.be.revertedWithCustomError(points, "CodeNotFound");
    await expect(points.connect(alice).redeemCode(` ${code} `)).to.be.revertedWithCustomError(points, "CodeNotFound");
    await points.connect(bob).redeemCode(code); // different user, within cap
    expect(await points.points(bob.address)).to.equal(77);
  });

  it("social handle: case variants collide; @/whitespace variants are distinct (owner verifies)", async () => {
    const ctx = await loadFixture(fixture);
    const { alice, bob, carol, points } = ctx;
    await points.connect(alice).submitSocialClaim("LuminaFan");
    await expect(points.connect(bob).submitSocialClaim("luminafan")).to.be.revertedWithCustomError(points, "HandleTaken");
    await expect(points.connect(bob).submitSocialClaim("LUMINAFAN")).to.be.revertedWithCustomError(points, "HandleTaken");
    // Distinct strings on-chain; the owner must normalize @/spaces off-chain
    // before approving (documented accepted risk, approval is the gate).
    await points.connect(bob).submitSocialClaim("@luminafan");
    await points.connect(carol).submitSocialClaim(" luminafan ");
    await expect(points.connect(alice).submitSocialClaim("other")).to.be.revertedWithCustomError(points, "ClaimAlreadyExists");
  });

  it("staking double claimRewards/claimStakingPoints/unstake all fail", async () => {
    const ctx = await loadFixture(fixture);
    const { alice, staking, soul, addrs } = ctx;
    await soul.connect(alice).approve(addrs.staking, ethers.MaxUint256);
    await staking.connect(alice).stake(SOUL("10000"), 0);
    await time.increase(365 * DAY);
    await staking.connect(alice).claimRewards(0);
    // Second claim can only pay the ~1 second of fresh linear accrual
    // (dust), never the same rewards twice.
    expect(await staking.pendingRewards(alice.address, 0)).to.be.lt(SOUL("0.001"));
    await staking.connect(alice).claimStakingPoints(0);
    await expect(staking.connect(alice).claimStakingPoints(0)).to.be.revertedWithCustomError(staking, "NoPointsToClaim");
    await staking.connect(alice).unstake(0, false);
    await expect(staking.connect(alice).unstake(0, false)).to.be.revertedWithCustomError(staking, "PositionInactive");
    await expect(staking.connect(alice).claimRewards(0)).to.be.revertedWithCustomError(staking, "PositionInactive");
  });

  it("faucet cooldown is per-address: contract wallets each claim (Sybil = accepted, testnet)", async () => {
    const ctx = await loadFixture(fixture);
    const { alice, faucet, soul, addrs } = ctx;
    await faucet.connect(alice).claim();
    await expect(faucet.connect(alice).claim()).to.be.revertedWithCustomError(faucet, "CooldownActive");
    for (let i = 0; i < 3; i++) {
      const claimer = await ethers.deployContract("FaucetClaimer");
      await claimer.claim(addrs.faucet);
      expect(await soul.balanceOf(await claimer.getAddress())).to.equal(SOUL("2"));
      await expect(claimer.claim(addrs.faucet)).to.be.revertedWithCustomError(faucet, "CooldownActive");
    }
  });

  it("check-in UTC boundary: 23:59:59 and 00:00:01 next day are two streak days, same-day repeat fails", async () => {
    const ctx = await loadFixture(fixture);
    const { alice, checkIn, points } = ctx;
    const now = await time.latest();
    const nextMidnight = (Math.floor(now / DAY) + 1) * DAY;
    await time.setNextBlockTimestamp(nextMidnight - 1);
    await checkIn.connect(alice).checkIn();
    await time.setNextBlockTimestamp(nextMidnight + 1);
    await checkIn.connect(alice).checkIn();
    expect(await checkIn.currentStreak(alice.address)).to.equal(2);
    expect(await points.points(alice.address)).to.equal(20);
    await expect(checkIn.connect(alice).checkIn()).to.be.revertedWithCustomError(checkIn, "AlreadyCheckedInToday");
  });
});

describe("Security: presale manipulation", () => {
  it("creator cannot finalize early/below softcap, contribute after end, or cancel after softcap", async () => {
    const ctx = await loadFixture(fixture);
    const { alice, bob, carol, launchpad } = ctx;
    const { id, params } = await createPresale(ctx);
    await launchpad.connect(alice).contribute(id, { value: ETH("1") });
    await expect(launchpad.connect(carol).finalize(id)).to.be.revertedWithCustomError(launchpad, "CannotFinalize");
    // Creator cancel before softcap: allowed.
    const second = await createPresale(ctx);
    await launchpad.connect(carol).cancelPresale(second.id);
    expect(await launchpad.presaleState(second.id)).to.equal(5);
    // Reach softcap: creator cancel now blocked, owner cancel still works.
    await launchpad.connect(bob).contribute(id, { value: ETH("1") });
    await expect(launchpad.connect(carol).cancelPresale(id)).to.be.revertedWithCustomError(
      launchpad, "CreatorCannotCancelAfterSoftCap"
    );
    await time.increaseTo(params.endTime + 1);
    await expect(launchpad.connect(alice).contribute(id, { value: ETH("0.5") })).to.be.revertedWithCustomError(
      launchpad, "SaleNotActive"
    );
    await launchpad.cancelPresale(id); // owner emergency brake
    await launchpad.connect(alice).refund(id);
    await launchpad.connect(bob).refund(id);
  });

  it("fee-on-transfer presale token is rejected at creation (balance-delta deposit check)", async () => {
    const ctx = await loadFixture(fixture);
    const { carol, launchpad, addrs } = ctx;
    const feeToken = await ethers.deployContract("FeeOnTransferToken", [TOK("1000000"), 1000]); // 10% tax
    await feeToken.transfer(carol.address, TOK("100000"));
    await feeToken.connect(carol).approve(addrs.launchpad, ethers.MaxUint256);
    const now = await time.latest();
    await expect(
      launchpad.connect(carol).createPresale(
        await feeToken.getAddress(), TOK("1000"), TOK("800"), ETH("2"), ETH("4"),
        ETH("0.1"), ETH("2"), now - 60, now + 7 * DAY, 7000, 180 * DAY, ""
      )
    ).to.be.revertedWithCustomError(launchpad, "DepositShortfall");
    expect(await launchpad.presaleCount()).to.equal(0);
  });

  it("weird-decimals (6) presale token works: rates are token-wei per ETH", async () => {
    const ctx = await loadFixture(fixture);
    const { alice, carol, launchpad } = ctx;
    const token6 = await ethers.deployContract("TestToken", ["Six", "SIX", 6, ethers.parseUnits("1000000", 6), carol.address]);
    const now = await time.latest();
    // 1000 tokens (6-dec) per ETH = 1000e6 token-wei per ETH.
    await token6.connect(carol).approve(await launchpad.getAddress(), ethers.MaxUint256);
    await launchpad.connect(carol).createPresale(
      await token6.getAddress(), ethers.parseUnits("1000", 6), ethers.parseUnits("800", 6),
      ETH("2"), ETH("4"), ETH("0.1"), ETH("2"), now - 60, now + 7 * DAY, 7000, 180 * DAY, ""
    );
    await launchpad.connect(alice).contribute(0, { value: ETH("2") });
    await time.increase(7 * DAY + 1);
    await launchpad.connect(carol).finalize(0);
    await launchpad.connect(alice).claim(0);
    expect(await token6.balanceOf(alice.address)).to.equal(ethers.parseUnits("2000", 6));
  });

  it("pre-seeded skewed pair cannot extract liquidity ETH at finalize; timeout refund protects contributors", async () => {
    const ctx = await loadFixture(fixture);
    const { alice, bob, carol, launchpad, router, addrs } = ctx;
    const { id, token, params } = await createPresale(ctx);
    await launchpad.connect(alice).contribute(id, { value: ETH("2") });
    await launchpad.connect(bob).contribute(id, { value: ETH("0.5") });
    // Creator pre-seeds token/WETH at a rigged price: 1 token / 5 ETH
    // (listing rate is 800 token/ETH). Without the 85% minimum-use rule,
    // finalize would put ~all liquidity ETH in the pool against a sliver
    // of tokens and return the rest to the creator.
    await token.connect(carol).approve(addrs.router, ethers.MaxUint256);
    await router.connect(carol).addLiquidityETH(await token.getAddress(), TOK("1"), 0, 0, carol.address, DEADLINE(), {
      value: ETH("5"),
    });
    await time.increaseTo(params.endTime + 1);
    await expect(launchpad.connect(carol).finalize(id)).to.be.reverted; // InsufficientAAmount
    // Contributors are not locked forever: after FINALIZE_WINDOW they refund.
    await time.increase(7 * DAY + 1);
    expect(await launchpad.finalizeExpired(id)).to.equal(true);
    await expect(launchpad.connect(carol).finalize(id)).to.be.revertedWithCustomError(launchpad, "CannotFinalize");
    const before = await ethers.provider.getBalance(alice.address);
    const tx = await launchpad.connect(alice).refund(id);
    const receipt = await tx.wait();
    expect((await ethers.provider.getBalance(alice.address)) - before + receipt!.gasUsed * receipt!.gasPrice)
      .to.equal(ETH("2"));
    await launchpad.connect(carol).reclaimTokens(id);
  });

  it("fair pre-seeded pair (at listing rate) still finalizes", async () => {
    const ctx = await loadFixture(fixture);
    const { alice, carol, launchpad, router, addrs } = ctx;
    const { id, token, params } = await createPresale(ctx);
    await launchpad.connect(alice).contribute(id, { value: ETH("2.5") > ETH("2") ? ETH("2") : ETH("2") });
    await token.connect(carol).approve(addrs.router, ethers.MaxUint256);
    // 800 token / 1 ETH = listing rate.
    await router.connect(carol).addLiquidityETH(await token.getAddress(), TOK("800"), 0, 0, carol.address, DEADLINE(), {
      value: ETH("1"),
    });
    await time.increaseTo(params.endTime + 1);
    await launchpad.connect(carol).finalize(id);
    expect(await launchpad.presaleState(id)).to.equal(4);
    await launchpad.connect(alice).claim(id);
    expect(await token.balanceOf(alice.address)).to.equal(TOK("2000"));
  });

  it("creator who never finalizes cannot lock ETH: refund+reclaim after FINALIZE_WINDOW", async () => {
    const ctx = await loadFixture(fixture);
    const { alice, carol, launchpad } = ctx;
    const { id, params } = await createPresale(ctx);
    await launchpad.connect(alice).contribute(id, { value: ETH("2") });
    await time.increaseTo(params.endTime + 1);
    await expect(launchpad.connect(alice).refund(id)).to.be.revertedWithCustomError(launchpad, "NotFailedOrCancelled");
    await time.increase(7 * DAY + 1);
    await launchpad.connect(alice).refund(id);
    await expect(launchpad.connect(alice).refund(id)).to.be.revertedWithCustomError(launchpad, "AlreadyRefunded");
    await launchpad.connect(carol).reclaimTokens(id);
  });

  it("LP locker: early/stranger/double withdraw fail; fee-on-transfer lock records only received amount", async () => {
    const ctx = await loadFixture(fixture);
    const { alice, bob, locker, soul, addrs } = ctx;
    await soul.approve(addrs.locker, SOUL("100"));
    await locker.lock(addrs.soul, SOUL("100"), (await time.latest()) + DAY, alice.address);
    await expect(locker.connect(alice).withdraw(0)).to.be.revertedWithCustomError(locker, "StillLocked");
    await time.increase(DAY + 1);
    await expect(locker.connect(bob).withdraw(0)).to.be.revertedWithCustomError(locker, "NotBeneficiary");
    await locker.connect(alice).withdraw(0);
    await expect(locker.connect(alice).withdraw(0)).to.be.revertedWithCustomError(locker, "AlreadyWithdrawn");

    // FoT token: lock 1000, only 900 arrive; recorded/withdrawn is 900, so
    // it cannot drain another lock of the same token.
    const feeToken = await ethers.deployContract("FeeOnTransferToken", [TOK("1000000"), 1000]);
    await feeToken.approve(addrs.locker, ethers.MaxUint256);
    await locker.lock(await feeToken.getAddress(), TOK("1000"), (await time.latest()) + DAY, alice.address);
    const lock = await locker.getLock(1);
    expect(lock.amount).to.equal(TOK("900"));
    await time.increase(DAY + 1);
    const before = await feeToken.balanceOf(alice.address);
    await locker.connect(alice).withdraw(1);
    // 900 sent, 10% tax on the way out -> 810 received.
    expect((await feeToken.balanceOf(alice.address)) - before).to.equal(TOK("810"));
  });
});

describe("Security: points farming", () => {
  it("wash trading cost: 10 points costs the 2.5% SOUL fee; sell-back earns no volume", async () => {
    const ctx = await loadFixture(fixture);
    const { alice, feeWallet, router, points, usdc, soul, addrs } = ctx;
    const feeBefore = await soul.balanceOf(feeWallet.address);
    const feeSoul = await router.getSoulFeeExactIn(USDC("10000"), [addrs.usdc, addrs.soul]);
    await router.connect(alice).swapExactTokensForTokens(USDC("10000"), 0, [addrs.usdc, addrs.soul], alice.address, DEADLINE());
    expect(await points.points(alice.address)).to.equal(10);
    expect(feeSoul).to.be.gt(0);
    expect((await soul.balanceOf(feeWallet.address)) - feeBefore).to.equal(feeSoul); // 2.5% in SOUL
    // Sell the SOUL back: path[0] != tUSDC, no volume, another 2.5% fee in SOUL.
    const soulOut = await soul.balanceOf(alice.address);
    await router.connect(alice).swapExactTokensForTokens(SOUL("100"), 0, [addrs.soul, addrs.usdc], alice.address, DEADLINE());
    expect(await points.cumulativeVolume(alice.address)).to.equal(USDC("10000"));
    expect(await points.points(alice.address)).to.equal(10);
    void soulOut;
  });

  it("donation+sync spot manipulation and skewed worthless-token pool earn zero volume", async () => {
    const ctx = await loadFixture(fixture);
    const { attacker, router, points, usdc, addrs } = ctx;
    // Attacker creates worthless token, seeds X/tUSDC skewed: 1 X / 20,000 tUSDC.
    const x = await ethers.deployContract("TestToken", ["Worthless", "X", 18, TOK("1000000"), attacker.address]);
    const xAddr = await x.getAddress();
    await x.connect(attacker).approve(addrs.router, ethers.MaxUint256);
    await router.connect(attacker).addLiquidity(xAddr, addrs.usdc, TOK("1"), USDC("20000"), 0, 0, attacker.address, DEADLINE());
    // Swap 1 X -> ~6,500 tUSDC out. Old output-leg reporting would credit
    // ~6,500 volume for a worthless input; now volume is tUSDC-in only.
    const usdcBefore = await usdc.balanceOf(attacker.address);
    await router.connect(attacker).swapExactTokensForTokens(TOK("1"), 0, [xAddr, addrs.usdc], attacker.address, DEADLINE());
    expect((await usdc.balanceOf(attacker.address)) - usdcBefore).to.be.gt(USDC("6000"));
    expect(await points.cumulativeVolume(attacker.address)).to.equal(0);
    expect(await points.points(attacker.address)).to.equal(0);
    // Donate + sync to inflate spot, then swap X->SOUL via tUSDC path start X: still zero.
    await usdc.connect(attacker).transfer(await ctx.factory.getPair(xAddr, addrs.usdc), USDC("50000"));
    const pair = await ethers.getContractAt("LuminaPair", await ctx.factory.getPair(xAddr, addrs.usdc));
    await pair.sync();
    await router.connect(attacker).swapExactTokensForTokens(TOK("0.1"), 0, [xAddr, addrs.soul], attacker.address, DEADLINE())
      .catch(() => {}); // may revert on liquidity; volume must stay 0 either way
    expect(await points.cumulativeVolume(attacker.address)).to.equal(0);
  });

  it("self-swap through own pool still pays the 2.5% fee out of the attacker's pocket", async () => {
    const ctx = await loadFixture(fixture);
    const { attacker, feeWallet, router, points, usdc, soul, addrs } = ctx;
    const x = await ethers.deployContract("TestToken", ["Own", "OWN", 18, TOK("1000000"), attacker.address]);
    const xAddr = await x.getAddress();
    await x.connect(attacker).approve(addrs.router, ethers.MaxUint256);
    await router.connect(attacker).addLiquidity(xAddr, addrs.usdc, TOK("100000"), USDC("50000"), 0, 0, attacker.address, DEADLINE());
    const feeBefore = await soul.balanceOf(feeWallet.address);
    const feeSoul = await router.getSoulFeeExactIn(USDC("10000"), [addrs.usdc, xAddr]);
    await router.connect(attacker).swapExactTokensForTokens(USDC("10000"), 0, [addrs.usdc, xAddr], attacker.address, DEADLINE());
    expect(await points.points(attacker.address)).to.equal(10);
    // SOUL fee left to the project wallet even though attacker is sole LP.
    expect(feeSoul).to.be.gt(0);
    expect((await soul.balanceOf(feeWallet.address)) - feeBefore).to.equal(feeSoul);
  });

  it("staking: stake/unstake cycling and many-small-positions rounding favor the protocol", async () => {
    const ctx = await loadFixture(fixture);
    const { alice, staking, points, soul, addrs } = ctx;
    await soul.connect(alice).approve(addrs.staking, ethers.MaxUint256);
    // Immediate cycle: ~0 rewards, 0 points.
    for (let i = 0; i < 3; i++) {
      await staking.connect(alice).stake(SOUL("1000"), 0);
      await staking.connect(alice).unstake(i, false);
    }
    expect(await points.points(alice.address)).to.equal(0);
    // 10 positions x 10 SOUL for 1 day: each accrues 0.1 pt, whole = 0.
    for (let i = 0; i < 10; i++) await staking.connect(alice).stake(SOUL("10"), 0);
    await time.increase(DAY);
    for (let i = 3; i < 13; i++) {
      expect(await staking.pendingStakingPoints(alice.address, i)).to.equal(0);
      await staking.connect(alice).unstake(i, false);
    }
    expect(await points.points(alice.address)).to.equal(0); // fractional dust forfeited on unstake
    // Single 100 SOUL position for 1 day = exactly 1 point.
    await staking.connect(alice).stake(SOUL("100"), 0);
    await time.increase(DAY);
    expect(await staking.pendingStakingPoints(alice.address, 13)).to.equal(1);
  });

  it("points threshold exact boundary: 9,999 + 1 tUSDC crosses exactly once", async () => {
    const ctx = await loadFixture(fixture);
    const { alice, router, points, addrs } = ctx;
    await router.connect(alice).swapExactTokensForTokens(USDC("9999"), 0, [addrs.usdc, addrs.soul], alice.address, DEADLINE());
    expect(await points.points(alice.address)).to.equal(0);
    await router.connect(alice).swapExactTokensForTokens(USDC("1"), 0, [addrs.usdc, addrs.soul], alice.address, DEADLINE());
    expect(await points.cumulativeVolume(alice.address)).to.equal(USDC("10000"));
    expect(await points.points(alice.address)).to.equal(10);
  });
});

describe("Security: AMM core", () => {
  it("donation can be skimmed by anyone (UniV2 semantics); sync moves reserves to balances", async () => {
    const ctx = await loadFixture(fixture);
    const { alice, attacker, soul, pairSoulUsdc } = ctx;
    const pairAddr = await pairSoulUsdc.getAddress();
    const [r0Before, r1Before] = await pairSoulUsdc.getReserves();
    await soul.connect(alice).transfer(pairAddr, SOUL("100")); // donation, no sync
    const attackerBefore = await soul.balanceOf(attacker.address);
    await pairSoulUsdc.connect(attacker).skim(attacker.address);
    expect((await soul.balanceOf(attacker.address)) - attackerBefore).to.equal(SOUL("100"));
    const [r0After, r1After] = await pairSoulUsdc.getReserves();
    expect(r0After).to.equal(r0Before);
    expect(r1After).to.equal(r1Before);
    // Donate + sync: reserves (and thus price) move.
    await soul.connect(alice).transfer(pairAddr, SOUL("1000"));
    await pairSoulUsdc.sync();
    const soulIsToken0 = (await pairSoulUsdc.token0()) === ctx.addrs.soul;
    const [r0, r1] = await pairSoulUsdc.getReserves();
    expect(soulIsToken0 ? r0 - r0Before : r1 - r1Before).to.equal(SOUL("1000"));
  });

  it("first-depositor inflation: victim mint rounding to zero reverts, funds recoverable via skim", async () => {
    const ctx = await loadFixture(fixture);
    const { attacker, alice, factory, router, addrs } = ctx;
    const a = await ethers.deployContract("TestToken", ["A", "A", 18, TOK("10000000"), attacker.address]);
    const b = await ethers.deployContract("TestToken", ["B", "B", 18, TOK("10000000"), attacker.address]);
    const [aAddr, bAddr] = [await a.getAddress(), await b.getAddress()];
    await a.connect(attacker).transfer(alice.address, TOK("10000"));
    await b.connect(attacker).transfer(alice.address, TOK("10000"));
    await a.connect(attacker).approve(addrs.router, ethers.MaxUint256);
    await b.connect(attacker).approve(addrs.router, ethers.MaxUint256);
    // Attacker seeds minimum: sqrt(1001*1001)-1000 = 1 wei LP.
    await router.connect(attacker).addLiquidity(aAddr, bAddr, 1001n, 1001n, 0, 0, attacker.address, DEADLINE());
    const pairAddr = await factory.getPair(aAddr, bAddr);
    const pair = await ethers.getContractAt("LuminaPair", pairAddr);
    expect(await pair.balanceOf(attacker.address)).to.equal(1);
    // Donate huge A and sync to inflate LP price.
    await a.connect(attacker).transfer(pairAddr, TOK("1000000"));
    await pair.sync();
    // Victim direct-mints a moderate amount: liquidity rounds to 0 -> revert.
    await a.connect(alice).transfer(pairAddr, TOK("100"));
    await b.connect(alice).transfer(pairAddr, TOK("100"));
    await expect(pair.connect(alice).mint(alice.address)).to.be.revertedWithCustomError(
      pair, "InsufficientLiquidityMinted"
    );
    // Victim recovers the exact deposit via skim (excess above reserves).
    const aBefore = await a.balanceOf(alice.address);
    const bBefore = await b.balanceOf(alice.address);
    await pair.connect(alice).skim(alice.address);
    expect((await a.balanceOf(alice.address)) - aBefore).to.equal(TOK("100"));
    expect((await b.balanceOf(alice.address)) - bBefore).to.equal(TOK("100"));
  });

  it("reserve overflow: sync reverts above uint112, skim recovers, pair usable again", async () => {
    const ctx = await loadFixture(fixture);
    const { owner, factory, router, usdc, addrs } = ctx;
    const huge = await ethers.deployContract("HookToken", [2n ** 130n]);
    const hugeAddr = await huge.getAddress();
    await huge.approve(addrs.router, ethers.MaxUint256);
    await router.addLiquidity(hugeAddr, addrs.usdc, TOK("1000"), USDC("1000"), 0, 0, owner.address, DEADLINE());
    const pairAddr = await factory.getPair(hugeAddr, addrs.usdc);
    const pair = await ethers.getContractAt("LuminaPair", pairAddr);
    await huge.transfer(pairAddr, 2n ** 120n); // > uint112 max
    await expect(pair.sync()).to.be.revertedWithCustomError(pair, "Overflow");
    await pair.skim(owner.address); // excess out, no _update
    await pair.sync(); // works again
    const [r0, r1] = await pair.getReserves();
    expect(r0 > 0n && r1 > 0n).to.equal(true);
    void usdc;
  });

  it("swap to pair itself is a no-op (no theft); swap to token contract and over-reserve out revert", async () => {
    const ctx = await loadFixture(fixture);
    const { attacker, soul, usdc, pairSoulUsdc, addrs } = ctx;
    const pairAddr = await pairSoulUsdc.getAddress();
    const soulIsToken0 = (await pairSoulUsdc.token0()) === addrs.soul;
    const [r0, r1] = await pairSoulUsdc.getReserves();
    const soulReserve = soulIsToken0 ? r0 : r1;
    const pairSoulBefore = await soul.balanceOf(pairAddr);
    // Output to the pair itself counts as its own input: balances unchanged.
    const [o0, o1] = soulIsToken0 ? [SOUL("10"), 0n] : [0n, SOUL("10")];
    await pairSoulUsdc.connect(attacker).swap(o0, o1, pairAddr, "0x");
    expect(await soul.balanceOf(pairAddr)).to.equal(pairSoulBefore);
    expect(await soul.balanceOf(attacker.address)).to.equal(SOUL("100000"));
    await expect(pairSoulUsdc.swap(o0, o1, addrs.soul, "0x")).to.be.revertedWithCustomError(pairSoulUsdc, "InvalidTo");
    const [big0, big1] = soulIsToken0 ? [soulReserve, 0n] : [0n, soulReserve];
    await expect(pairSoulUsdc.swap(big0, big1, attacker.address, "0x")).to.be.revertedWithCustomError(
      pairSoulUsdc, "InsufficientLiquidity"
    );
    void usdc;
  });

  it("exact-out rounding favors protocol; fee dust: 39 units fee-free, 40 units pay 1", async () => {
    const ctx = await loadFixture(fixture);
    const { alice, feeWallet, router, usdc, soul, pairSoulUsdc, addrs } = ctx;
    const [r0Before, r1Before] = await pairSoulUsdc.getReserves();
    const amounts = await router.getAmountsIn(SOUL("100"), [addrs.usdc, addrs.soul]);
    const usdcBefore = await usdc.balanceOf(alice.address);
    await router.connect(alice).swapTokensForExactTokens(SOUL("100"), amounts[0], [addrs.usdc, addrs.soul], alice.address, DEADLINE());
    expect(usdcBefore - (await usdc.balanceOf(alice.address))).to.equal(amounts[0]);
    const [r0After, r1After] = await pairSoulUsdc.getReserves();
    expect(r0After * r1After >= r0Before * r1Before).to.equal(true); // k never decreases
    // amountInMax one wei short reverts.
    const amounts2 = await router.getAmountsIn(SOUL("100"), [addrs.usdc, addrs.soul]);
    await expect(
      router.connect(alice).swapTokensForExactTokens(SOUL("100"), amounts2[0] - 1n, [addrs.usdc, addrs.soul], alice.address, DEADLINE())
    ).to.be.revertedWithCustomError(router, "ExcessiveInputAmount");
    // Fee dust (selling SOUL, fee in SOUL wei): 39 wei fee-free, 40 pays 1.
    expect(await router.getSoulFeeExactIn(39n, [addrs.soul, addrs.usdc])).to.equal(0);
    expect(await router.getSoulFeeExactIn(40n, [addrs.soul, addrs.usdc])).to.equal(1);
    void feeWallet;
    void soul;
  });
});

describe("Security: ETH handling", () => {
  it("force-sent ETH does not corrupt launchpad/router/tokenFactory accounting", async () => {
    const ctx = await loadFixture(fixture);
    const { alice, carol, launchpad, router, tokenFactory, soul, addrs } = ctx;
    const feed = await ethers.deployContract("ForceFeed");
    await feed.boom(addrs.launchpad, { value: ETH("5") });
    await feed.boom(addrs.router, { value: ETH("5") });
    await feed.boom(addrs.tokenFactory, { value: ETH("5") });
    const { id, token, params } = await createPresale(ctx);
    await launchpad.connect(alice).contribute(id, { value: ETH("2") });
    await time.increaseTo(params.endTime + 1);
    const carolBefore = await ethers.provider.getBalance(carol.address);
    const tx = await launchpad.connect(carol).finalize(id);
    const receipt = await tx.wait();
    // Creator remainder is computed from `raised`, not balance: 2 - 0.04 fee
    // - 1.372 liquidity = 0.588 ETH, forced 5 ETH stays stranded.
    expect((await ethers.provider.getBalance(carol.address)) - carolBefore + receipt!.gasUsed * receipt!.gasPrice)
      .to.equal(ETH("0.588"));
    await launchpad.connect(alice).claim(id);
    expect(await token.balanceOf(alice.address)).to.equal(TOK("2000"));
    // Router swap exact despite stranded ETH.
    const soulBefore = await soul.balanceOf(alice.address);
    const quoted = await router.getAmountsOut(ETH("0.1"), [addrs.weth, addrs.soul]);
    await router.connect(alice).swapExactETHForTokens(quoted[1], [addrs.weth, addrs.soul], alice.address, DEADLINE(), {
      value: ETH("0.1"),
    });
    expect((await soul.balanceOf(alice.address)) - soulBefore).to.equal(quoted[1]);
    // TokenFactory exact fee still works.
    await tokenFactory.connect(alice).createToken("Force", "FRC", TOK("1"), "", { value: ETH("0.001") });
  });

  it("refund to ETH-rejecting receiver: overpay reverts (self-DoS only), exact payment works", async () => {
    const ctx = await loadFixture(fixture);
    const { launchpad, tokenFactory, addrs } = ctx;
    const rejecter = await ethers.deployContract("RejectETH", { value: ETH("10") });
    const rejecterAddr = await rejecter.getAddress();
    const { id } = await createPresale(ctx);
    const contributeData = launchpad.interface.encodeFunctionData("contribute", [id]);
    // 3 ETH > max 2: excess refund reverts -> whole contribute reverts.
    const [okOver] = await rejecter.execute.staticCall(addrs.launchpad, contributeData, ETH("3"));
    expect(okOver).to.equal(false);
    await rejecter.execute(addrs.launchpad, contributeData, ETH("3"));
    expect(await launchpad.contributionOf(id, rejecterAddr)).to.equal(0);
    // Exact max contribution succeeds.
    await rejecter.execute(addrs.launchpad, contributeData, ETH("2"));
    expect(await launchpad.contributionOf(id, rejecterAddr)).to.equal(ETH("2"));
    // TokenFactory: overpay reverts, exact fee succeeds.
    const createData = tokenFactory.interface.encodeFunctionData("createToken", ["NoEth", "NE", TOK("1"), ""]);
    const [okCreate] = await rejecter.execute.staticCall(addrs.tokenFactory, createData, ETH("0.01"));
    expect(okCreate).to.equal(false);
    await rejecter.execute(addrs.tokenFactory, createData, ETH("0.001"));
    expect(await tokenFactory.tokensCreated()).to.equal(1);
    // Failed-sale refund to rejecter reverts; contribution stays recorded
    // (owner can confiscate to escrow; release path does not need receiver).
    await launchpad.cancelPresale(id);
    const refundData = launchpad.interface.encodeFunctionData("refund", [id]);
    const [okRefund] = await rejecter.execute.staticCall(addrs.launchpad, refundData, 0);
    expect(okRefund).to.equal(false);
    expect(await launchpad.hasRefunded(id, rejecterAddr)).to.equal(false);
  });

  it("feeTo rejecting ETH no longer blocks ETH-in swaps (fee in SOUL); finalize still blocked until fixed", async () => {
    const ctx = await loadFixture(fixture);
    const { alice, carol, factory, router, launchpad, feeWallet, addrs } = ctx;
    const rejecter = await ethers.deployContract("RejectETH", { value: ETH("1") });
    await factory.setFeeTo(await rejecter.getAddress());
    // ETH-in swap works: platform fee is SOUL (ERC20), not ETH.
    await router.connect(alice).swapExactETHForTokens(0, [addrs.weth, addrs.soul], alice.address, DEADLINE(), { value: ETH("0.1") });
    // Token-in swap still works (fee paid in SOUL).
    await router.connect(alice).swapExactTokensForTokens(USDC("100"), 0, [addrs.usdc, addrs.soul], alice.address, DEADLINE());
    await factory.setFeeTo(feeWallet.address);
    await router.connect(alice).swapExactETHForTokens(0, [addrs.weth, addrs.soul], alice.address, DEADLINE(), { value: ETH("0.1") });

    const { id, params } = await createPresale(ctx);
    await launchpad.connect(alice).contribute(id, { value: ETH("2") });
    await time.increaseTo(params.endTime + 1);
    await launchpad.setFeeTo(await rejecter.getAddress());
    await expect(launchpad.connect(carol).finalize(id)).to.be.revertedWithCustomError(launchpad, "TransferFailed");
    await launchpad.setFeeTo(feeWallet.address);
    await launchpad.connect(carol).finalize(id); // fixed within finalize window
    expect(await launchpad.presaleState(id)).to.equal(4);
  });
});

describe("Security: integer/rounding dust", () => {
  it("presale claim dust floors; staking dust rewards revert instead of paying 0", async () => {
    const ctx = await loadFixture(fixture);
    const { alice, carol, launchpad, staking, soul, addrs } = ctx;
    const token = await ethers.deployContract("TestToken", ["Dust", "DST", 18, TOK("1000000"), carol.address]);
    const now = await time.latest();
    await token.connect(carol).approve(addrs.launchpad, ethers.MaxUint256);
    // 15 token-wei per ETH: 0.1 ETH contribution -> floor(1.5) = 1 wei.
    await launchpad.connect(carol).createPresale(
      await token.getAddress(), 15n, TOK("800"), ETH("0.1"), ETH("1"), ETH("0.1"), ETH("1"),
      now - 60, now + 7 * DAY, 1000, 180 * DAY, ""
    );
    await launchpad.connect(alice).contribute(0, { value: ETH("0.1") });
    await time.increase(7 * DAY + 1);
    await launchpad.connect(carol).finalize(0);
    await launchpad.connect(alice).claim(0);
    expect(await token.balanceOf(alice.address)).to.equal(1n); // floored
    expect(await launchpad.hasClaimed(0, alice.address)).to.equal(true);

    await soul.connect(alice).approve(addrs.staking, ethers.MaxUint256);
    await staking.connect(alice).stake(1000n, 0); // 1000 wei SOUL
    await time.increase(DAY);
    expect(await staking.pendingRewards(alice.address, 0)).to.equal(0);
    await expect(staking.connect(alice).claimRewards(0)).to.be.revertedWithCustomError(staking, "NoRewardsToClaim");
    await staking.connect(alice).unstake(0, false); // principal back in full
  });
});

describe("Security: SOUL platform fee attacks", () => {
  it("spot manipulation can shrink but not zero the SOUL fee (documented testnet limit)", async () => {
    const ctx = await loadFixture(fixture);
    const { attacker, router, usdc, soul, pairSoulUsdc, addrs } = ctx;
    const x = await ethers.deployContract("TestToken", ["Own2", "OWN2", 18, TOK("1000000"), attacker.address]);
    const xAddr = await x.getAddress();
    await x.connect(attacker).approve(addrs.router, ethers.MaxUint256);
    await router.connect(attacker).addLiquidity(xAddr, addrs.usdc, TOK("100000"), USDC("50000"), 0, 0, attacker.address, DEADLINE());
    const feeBefore = await router.getSoulFeeExactIn(USDC("10000"), [addrs.usdc, xAddr]);
    // Donate tUSDC into SOUL/tUSDC + sync: SOUL spot price rises, so the
    // SOUL-denominated fee for a tUSDC-input trade shrinks.
    await usdc.connect(attacker).transfer(await pairSoulUsdc.getAddress(), USDC("50000"));
    await pairSoulUsdc.sync();
    const feeAfter = await router.getSoulFeeExactIn(USDC("10000"), [addrs.usdc, xAddr]);
    expect(feeAfter).to.be.lt(feeBefore);
    expect(feeAfter).to.be.gt(0); // never fee-free; donation cost >> fee saved
    void soul;
  });

  it("circular buy/sell SOUL loses the 2.5% SOUL fee both ways (no free wash)", async () => {
    const ctx = await loadFixture(fixture);
    const { alice, feeWallet, router, usdc, soul, addrs } = ctx;
    const feeBefore = await soul.balanceOf(feeWallet.address);
    const usdcBefore = await usdc.balanceOf(alice.address);
    await router.connect(alice).swapExactTokensForTokens(USDC("10000"), 0, [addrs.usdc, addrs.soul], alice.address, DEADLINE());
    const soulBought = (await router.getAmountsOut(SOUL("1"), [addrs.soul, addrs.usdc]))[1];
    void soulBought;
    await router.connect(alice).swapExactTokensForTokens(SOUL("100"), 0, [addrs.soul, addrs.usdc], alice.address, DEADLINE());
    expect((await soul.balanceOf(feeWallet.address)) - feeBefore).to.be.gt(SOUL("2.5")); // both legs paid
    expect(await usdc.balanceOf(alice.address)).to.be.lt(usdcBefore); // round trip loses value
  });

  it("only feeToSetter can set the SOUL fee token / fee bps", async () => {
    const ctx = await loadFixture(fixture);
    const { attacker, router, addrs } = ctx;
    await expect(router.connect(attacker).setSoulToken(addrs.usdc))
      .to.be.revertedWithCustomError(router, "Forbidden");
    await expect(router.connect(attacker).setFeeBps(0))
      .to.be.revertedWithCustomError(router, "Forbidden");
  });
});
