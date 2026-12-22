import { expect } from "chai";
import { ethers } from "hardhat";
import { loadFixture, time } from "@nomicfoundation/hardhat-toolbox/network-helpers";

const TOK = (n: string) => ethers.parseEther(n);
const ETH = (n: string) => ethers.parseEther(n);
const DAY = 86400;

async function launchpadFixture() {
  const [owner, creator, alice, bob, carol, feeWallet] = await ethers.getSigners();
  const weth = await ethers.deployContract("WETH");
  const factory = await ethers.deployContract("LuminaFactory", [owner.address]);
  const router = await ethers.deployContract("LuminaRouter", [await factory.getAddress(), await weth.getAddress()]);
  const locker = await ethers.deployContract("LpLocker");
  const tokenFactory = await ethers.deployContract("TokenFactory", [feeWallet.address, owner.address]);
  const launchpad = await ethers.deployContract("Launchpad", [
    await factory.getAddress(),
    await router.getAddress(),
    await weth.getAddress(),
    await locker.getAddress(),
    feeWallet.address,
    owner.address,
  ]);
  const addrs = {
    weth: await weth.getAddress(),
    factory: await factory.getAddress(),
    router: await router.getAddress(),
    locker: await locker.getAddress(),
    tokenFactory: await tokenFactory.getAddress(),
    launchpad: await launchpad.getAddress(),
  };
  await factory.setFeeTo(owner.address);

  // Creator launches a token: 1,000,000 supply.
  const createTx = await tokenFactory
    .connect(creator)
    .createToken("Moon Soul", "MOON", TOK("1000000"), "ipfs://moon", { value: ETH("0.001") });
  const receipt = await createTx.wait();
  const created = receipt!.logs
    .map((log) => {
      try {
        return tokenFactory.interface.parseLog(log);
      } catch {
        return null;
      }
    })
    .find((e) => e?.name === "TokenCreated");
  const tokenAddr: string = created!.args.token;
  const token = await ethers.getContractAt("LaunchedToken", tokenAddr);
  await token.connect(creator).approve(addrs.launchpad, ethers.MaxUint256);

  return { owner, creator, alice, bob, carol, feeWallet, weth, factory, router, locker, tokenFactory, launchpad, token, tokenAddr, addrs };
}

/** Default presale: 1000 tok/ETH, listing 800/ETH, soft 2, hard 4, 70% liquidity. */
async function createDefaultPresale(ctx: Awaited<ReturnType<typeof launchpadFixture>>, overrides: any = {}) {
  const now = await time.latest();
  const params = {
    token: ctx.tokenAddr,
    tokensPerEth: TOK("1000"),
    listingTokensPerEth: TOK("800"),
    softCap: ETH("2"),
    hardCap: ETH("4"),
    minContribution: ETH("0.1"),
    maxContribution: ETH("2"),
    startTime: now,
    endTime: now + 7 * DAY,
    liquidityBps: 7000,
    lockDuration: 180 * DAY,
    metadataURI: "ipfs://presale",
    ...overrides,
  };
  const id = await ctx.launchpad
    .connect(ctx.creator)
    .createPresale.staticCall(
      params.token,
      params.tokensPerEth,
      params.listingTokensPerEth,
      params.softCap,
      params.hardCap,
      params.minContribution,
      params.maxContribution,
      params.startTime,
      params.endTime,
      params.liquidityBps,
      params.lockDuration,
      params.metadataURI
    );
  await ctx.launchpad
    .connect(ctx.creator)
    .createPresale(
      params.token,
      params.tokensPerEth,
      params.listingTokensPerEth,
      params.softCap,
      params.hardCap,
      params.minContribution,
      params.maxContribution,
      params.startTime,
      params.endTime,
      params.liquidityBps,
      params.lockDuration,
      params.metadataURI
    );
  return { id, params };
}

describe("TokenFactory", () => {
  it("creates a standard token, fee to feeTo, excess refunded", async () => {
    const { creator, feeWallet, tokenFactory } = await loadFixture(launchpadFixture);
    expect(await tokenFactory.creationFee()).to.equal(ETH("0.001"));
    expect(await tokenFactory.tokensCreated()).to.equal(1); // fixture token

    const feeBefore = await ethers.provider.getBalance(feeWallet.address);
    const creatorBefore = await ethers.provider.getBalance(creator.address);
    const tx = await tokenFactory
      .connect(creator)
      .createToken("Star Soul", "STAR", TOK("500000"), "ipfs://star", { value: ETH("0.01") });
    const receipt = await tx.wait();
    const gas = receipt!.gasUsed * receipt!.gasPrice;
    // Only the 0.001 fee is kept; 0.009 excess refunded.
    expect((await ethers.provider.getBalance(feeWallet.address)) - feeBefore).to.equal(ETH("0.001"));
    expect(creatorBefore - (await ethers.provider.getBalance(creator.address))).to.equal(ETH("0.001") + gas);
    expect(await tokenFactory.tokensCreated()).to.equal(2);

    const tokenAddr = await tokenFactory.tokenAt(1);
    const token = await ethers.getContractAt("LaunchedToken", tokenAddr);
    expect(await token.name()).to.equal("Star Soul");
    expect(await token.symbol()).to.equal("STAR");
    expect(await token.decimals()).to.equal(18);
    expect(await token.totalSupply()).to.equal(TOK("500000"));
    expect(await token.balanceOf(creator.address)).to.equal(TOK("500000"));
    expect(await token.creator()).to.equal(creator.address);
    expect(await token.metadataURI()).to.equal("ipfs://star");
    expect([...(await tokenFactory.allTokens())]).to.include(tokenAddr);
  });

  it("insufficient fee and invalid inputs revert; fee admin is owner-only", async () => {
    const { owner, creator, alice, feeWallet, tokenFactory } = await loadFixture(launchpadFixture);
    await expect(
      tokenFactory.connect(creator).createToken("X", "X", TOK("1"), "", { value: ETH("0.0005") })
    ).to.be.revertedWithCustomError(tokenFactory, "InsufficientFee");
    await expect(
      tokenFactory.connect(creator).createToken("", "X", TOK("1"), "", { value: ETH("0.001") })
    ).to.be.revertedWithCustomError(tokenFactory, "EmptyNameOrSymbol");
    await expect(
      tokenFactory.connect(creator).createToken("X", "X", 0, "", { value: ETH("0.001") })
    ).to.be.revertedWithCustomError(tokenFactory, "ZeroSupply");
    await expect(tokenFactory.connect(alice).setCreationFee(ETH("0.002"))).to.be.revertedWithCustomError(
      tokenFactory,
      "OwnableUnauthorizedAccount"
    );
    await expect(tokenFactory.connect(alice).setFeeTo(alice.address)).to.be.revertedWithCustomError(
      tokenFactory,
      "OwnableUnauthorizedAccount"
    );
    await tokenFactory.setCreationFee(ETH("0.002"));
    expect(await tokenFactory.creationFee()).to.equal(ETH("0.002"));
    await tokenFactory.setFeeTo(owner.address);
    expect(await tokenFactory.feeTo()).to.equal(owner.address);
    expect(feeWallet.address).to.not.equal(owner.address);
  });
});

describe("Launchpad presale creation & contributions", () => {
  it("createPresale pulls the exact required tokens and stores the record", async () => {
    const ctx = await loadFixture(launchpadFixture);
    const { creator, token, launchpad, addrs } = ctx;
    const creatorBefore = await token.balanceOf(creator.address);
    const { id, params } = await createDefaultPresale(ctx);
    expect(id).to.equal(0);
    // required = 4*1000 + (4*70%)*800 = 4000 + 2240 = 6240
    expect(creatorBefore - (await token.balanceOf(creator.address))).to.equal(TOK("6240"));
    expect(await token.balanceOf(addrs.launchpad)).to.equal(TOK("6240"));
    expect(await launchpad.tokensDeposited(id)).to.equal(TOK("6240"));
    expect(await launchpad.presaleCount()).to.equal(1);

    const p = await launchpad.getPresale(id);
    expect(p.creator).to.equal(creator.address);
    expect(p.token).to.equal(ctx.tokenAddr);
    expect(p.tokensPerEth).to.equal(TOK("1000"));
    expect(p.listingTokensPerEth).to.equal(TOK("800"));
    expect(p.softCap).to.equal(ETH("2"));
    expect(p.hardCap).to.equal(ETH("4"));
    expect(p.minContribution).to.equal(ETH("0.1"));
    expect(p.maxContribution).to.equal(ETH("2"));
    expect(p.startTime).to.equal(params.startTime);
    expect(p.endTime).to.equal(params.endTime);
    expect(p.liquidityBps).to.equal(7000);
    expect(p.lockDuration).to.equal(180 * DAY);
    expect(p.raised).to.equal(0);
    expect(p.participants).to.equal(0);
    expect(p.state).to.equal(1); // active
    expect(p.metadataURI).to.equal("ipfs://presale");
    expect(await launchpad.presaleState(id)).to.equal(1);
  });

  it("invalid presale configs revert without pulling tokens", async () => {
    const ctx = await loadFixture(launchpadFixture);
    const { creator, token, launchpad } = ctx;
    const before = await token.balanceOf(creator.address);
    await expect(createDefaultPresale(ctx, { softCap: ETH("5") })).to.be.revertedWithCustomError(
      launchpad,
      "InvalidConfig"
    );
    await expect(createDefaultPresale(ctx, { liquidityBps: 999 })).to.be.revertedWithCustomError(
      launchpad,
      "InvalidConfig"
    );
    await expect(createDefaultPresale(ctx, { liquidityBps: 10001 })).to.be.revertedWithCustomError(
      launchpad,
      "InvalidConfig"
    );
    const now = await time.latest();
    await expect(createDefaultPresale(ctx, { startTime: now + 100, endTime: now + 50 })).to.be.revertedWithCustomError(
      launchpad,
      "InvalidConfig"
    );
    await expect(createDefaultPresale(ctx, { tokensPerEth: 0 })).to.be.revertedWithCustomError(
      launchpad,
      "InvalidConfig"
    );
    expect(await token.balanceOf(creator.address)).to.equal(before);
    expect(await launchpad.presaleCount()).to.equal(0);
  });

  it("contribute enforces window, min, per-wallet max (partial + refund) and hard cap", async () => {
    const ctx = await loadFixture(launchpadFixture);
    const { alice, bob, carol, launchpad } = ctx;
    const now = await time.latest();
    const { id: upcomingId } = await createDefaultPresale(ctx, { startTime: now + DAY, endTime: now + 8 * DAY });
    expect(await launchpad.presaleState(upcomingId)).to.equal(0);
    await expect(launchpad.connect(alice).contribute(upcomingId, { value: ETH("1") })).to.be.revertedWithCustomError(
      launchpad,
      "SaleNotActive"
    );

    const { id } = await createDefaultPresale(ctx);
    await expect(launchpad.connect(alice).contribute(id, { value: ETH("0.05") })).to.be.revertedWithCustomError(
      launchpad,
      "BelowMinContribution"
    );
    await expect(launchpad.connect(alice).contribute(id, { value: ETH("1") }))
      .to.emit(launchpad, "Contributed")
      .withArgs(id, alice.address, ETH("1"), ETH("1"));
    // Top-up beyond the 2 ETH wallet max: 1 accepted, 0.5 refunded.
    const aliceEthBefore = await ethers.provider.getBalance(alice.address);
    const tx = await launchpad.connect(alice).contribute(id, { value: ETH("1.5") });
    const receipt = await tx.wait();
    const gas = receipt!.gasUsed * receipt!.gasPrice;
    expect(aliceEthBefore - (await ethers.provider.getBalance(alice.address))).to.equal(ETH("1") + gas);
    expect(await launchpad.contributionOf(id, alice.address)).to.equal(ETH("2"));
    await expect(launchpad.connect(alice).contribute(id, { value: ETH("0.1") })).to.be.revertedWithCustomError(
      launchpad,
      "MaxContributionReached"
    );

    await launchpad.connect(bob).contribute(id, { value: ETH("2") }); // hard cap reached
    const p = await launchpad.getPresale(id);
    expect(p.raised).to.equal(ETH("4"));
    expect(p.participants).to.equal(2);
    expect(p.state).to.equal(2); // awaiting finalize
    await expect(launchpad.connect(carol).contribute(id, { value: ETH("0.5") })).to.be.revertedWithCustomError(
      launchpad,
      "SaleNotActive"
    );
    expect(await launchpad.totalRaisedAll()).to.equal(ETH("4"));
  });

  it("contribution partially fills the hard cap and refunds the excess", async () => {
    const ctx = await loadFixture(launchpadFixture);
    const { alice, bob, launchpad } = ctx;
    const { id } = await createDefaultPresale(ctx, { hardCap: ETH("3"), maxContribution: ETH("3") });
    await launchpad.connect(alice).contribute(id, { value: ETH("2") });
    const bobBefore = await ethers.provider.getBalance(bob.address);
    const tx = await launchpad.connect(bob).contribute(id, { value: ETH("2") });
    const receipt = await tx.wait();
    const gas = receipt!.gasUsed * receipt!.gasPrice;
    expect(bobBefore - (await ethers.provider.getBalance(bob.address))).to.equal(ETH("1") + gas);
    expect(await launchpad.contributionOf(id, bob.address)).to.equal(ETH("1"));
    expect((await launchpad.getPresale(id)).raised).to.equal(ETH("3"));
  });
});

describe("Launchpad finalize / claim", () => {
  it("successful presale: fee, liquidity, LP lock, creator remainder, exact claims", async () => {
    const ctx = await loadFixture(launchpadFixture);
    const { creator, alice, bob, carol, feeWallet, weth, token, launchpad, locker, addrs } = ctx;
    const { id, params } = await createDefaultPresale(ctx);
    await launchpad.connect(alice).contribute(id, { value: ETH("1.5") });
    await launchpad.connect(bob).contribute(id, { value: ETH("1") }); // raised 2.5 >= soft 2

    await expect(launchpad.connect(alice).claim(id)).to.be.revertedWithCustomError(launchpad, "NotFinalized");
    await expect(launchpad.connect(creator).finalize(id)).to.be.revertedWithCustomError(launchpad, "CannotFinalize");

    await time.increaseTo(params.endTime + 1);
    expect(await launchpad.presaleState(id)).to.equal(2);
    await expect(launchpad.connect(alice).finalize(id)).to.be.revertedWithCustomError(launchpad, "NotCreator");

    const feeBefore = await ethers.provider.getBalance(feeWallet.address);
    const creatorEthBefore = await ethers.provider.getBalance(creator.address);
    const creatorTokBefore = await token.balanceOf(creator.address);
    const tx = await launchpad.connect(creator).finalize(id);
    const receipt = await tx.wait();
    const gas = receipt!.gasUsed * receipt!.gasPrice;

    // fee 2% of 2.5 = 0.05; liquidityEth = 2.45*70% = 1.715; creator gets 0.735.
    expect((await ethers.provider.getBalance(feeWallet.address)) - feeBefore).to.equal(ETH("0.05"));
    expect((await ethers.provider.getBalance(creator.address)) - creatorEthBefore + gas).to.equal(ETH("0.735"));
    // Leftover tokens: 6240 deposited - 2500 claim reserve - 1372 liquidity = 2368.
    expect((await token.balanceOf(creator.address)) - creatorTokBefore).to.equal(TOK("2368"));
    expect(await launchpad.totalFeesCollected()).to.equal(ETH("0.05"));
    expect(await launchpad.presaleState(id)).to.equal(4);

    const pair = await launchpad.presalePair(id);
    expect(pair).to.not.equal(ethers.ZeroAddress);
    expect(await token.balanceOf(pair)).to.equal(TOK("1372")); // 1.715 * 800
    expect(await weth.balanceOf(pair)).to.equal(ETH("1.715"));

    const lockId = await launchpad.presaleLockId(id);
    const [lpToken, lockAmount, unlockTime, beneficiary, withdrawn] = await locker.getLock(lockId);
    expect(lpToken).to.equal(pair);
    expect(beneficiary).to.equal(creator.address);
    expect(withdrawn).to.equal(false);
    expect(lockAmount).to.be.gt(0);
    const pairContract = await ethers.getContractAt("LuminaPair", pair);
    expect(await pairContract.balanceOf(addrs.locker)).to.equal(lockAmount);
    expect(unlockTime).to.be.closeTo(BigInt((await time.latest()) + 180 * DAY), 60n);

    await expect(tx)
      .to.emit(launchpad, "PresaleFinalized")
      .withArgs(id, ETH("2.5"), ETH("0.05"), ETH("1.715"), pair, lockId);
    await expect(launchpad.connect(creator).finalize(id)).to.be.revertedWithCustomError(
      launchpad,
      "AlreadyFinalizedOrCancelled"
    );
    await expect(launchpad.connect(creator).cancelPresale(id)).to.be.revertedWithCustomError(
      launchpad,
      "AlreadyFinalizedOrCancelled"
    );

    // Claims: exact tokens, once only.
    const aliceBefore = await token.balanceOf(alice.address);
    await expect(launchpad.connect(alice).claim(id))
      .to.emit(launchpad, "Claimed")
      .withArgs(id, alice.address, TOK("1500"));
    expect((await token.balanceOf(alice.address)) - aliceBefore).to.equal(TOK("1500"));
    expect(await launchpad.hasClaimed(id, alice.address)).to.equal(true);
    await expect(launchpad.connect(alice).claim(id)).to.be.revertedWithCustomError(launchpad, "AlreadyClaimed");
    await launchpad.connect(bob).claim(id);
    expect(await token.balanceOf(bob.address)).to.equal(TOK("1000"));
    await expect(launchpad.connect(carol).claim(id)).to.be.revertedWithCustomError(launchpad, "NoContribution");
  });

  it("finalize is allowed immediately when the hard cap is reached", async () => {
    const ctx = await loadFixture(launchpadFixture);
    const { creator, alice, bob, launchpad } = ctx;
    const { id } = await createDefaultPresale(ctx);
    await launchpad.connect(alice).contribute(id, { value: ETH("2") });
    await launchpad.connect(bob).contribute(id, { value: ETH("2") });
    await launchpad.connect(creator).finalize(id); // before endTime
    expect(await launchpad.presaleState(id)).to.equal(4);
    expect(await launchpad.presalePair(id)).to.not.equal(ethers.ZeroAddress);
  });
});

describe("Launchpad failure / cancel", () => {
  it("failed presale: refunds for contributors, token reclaim for creator", async () => {
    const ctx = await loadFixture(launchpadFixture);
    const { creator, alice, bob, token, launchpad } = ctx;
    const { id, params } = await createDefaultPresale(ctx);
    await launchpad.connect(alice).contribute(id, { value: ETH("0.6") });
    await launchpad.connect(bob).contribute(id, { value: ETH("0.4") }); // 1.0 < soft 2
    await time.increaseTo(params.endTime + 1);
    expect(await launchpad.presaleState(id)).to.equal(3);
    await expect(launchpad.connect(creator).finalize(id)).to.be.revertedWithCustomError(launchpad, "CannotFinalize");

    const aliceBefore = await ethers.provider.getBalance(alice.address);
    const tx = await launchpad.connect(alice).refund(id);
    const receipt = await tx.wait();
    const gas = receipt!.gasUsed * receipt!.gasPrice;
    expect((await ethers.provider.getBalance(alice.address)) - aliceBefore + gas).to.equal(ETH("0.6"));
    expect(await launchpad.hasRefunded(id, alice.address)).to.equal(true);
    await expect(launchpad.connect(alice).refund(id)).to.be.revertedWithCustomError(launchpad, "AlreadyRefunded");

    const creatorTokBefore = await token.balanceOf(creator.address);
    await expect(launchpad.connect(creator).reclaimTokens(id))
      .to.emit(launchpad, "TokensReclaimed")
      .withArgs(id, creator.address, TOK("6240"));
    expect((await token.balanceOf(creator.address)) - creatorTokBefore).to.equal(TOK("6240"));
    await expect(launchpad.connect(creator).reclaimTokens(id)).to.be.revertedWithCustomError(
      launchpad,
      "TokensAlreadyReclaimed"
    );
    await launchpad.connect(bob).refund(id); // refunds independent of reclaim
  });

  it("owner cancel enables refunds + reclaim; strangers cannot cancel", async () => {
    const ctx = await loadFixture(launchpadFixture);
    const { owner, creator, alice, carol, token, launchpad } = ctx;
    const { id } = await createDefaultPresale(ctx);
    await launchpad.connect(alice).contribute(id, { value: ETH("1") });
    await expect(launchpad.connect(carol).cancelPresale(id)).to.be.revertedWithCustomError(
      launchpad,
      "NotCreatorOrOwner"
    );
    await expect(launchpad.connect(owner).cancelPresale(id))
      .to.emit(launchpad, "PresaleCancelled")
      .withArgs(id);
    expect(await launchpad.presaleState(id)).to.equal(5);
    await expect(launchpad.connect(alice).contribute(id, { value: ETH("0.5") })).to.be.revertedWithCustomError(
      launchpad,
      "SaleNotActive"
    );
    const aliceBefore = await ethers.provider.getBalance(alice.address);
    const tx = await launchpad.connect(alice).refund(id);
    const receipt = await tx.wait();
    expect((await ethers.provider.getBalance(alice.address)) - aliceBefore + receipt!.gasUsed * receipt!.gasPrice).to.equal(
      ETH("1")
    );
    const creatorTokBefore = await token.balanceOf(creator.address);
    await launchpad.connect(creator).reclaimTokens(id);
    expect((await token.balanceOf(creator.address)) - creatorTokBefore).to.equal(TOK("6240"));
  });
});

describe("LpLocker", () => {
  it("lock/withdraw lifecycle with beneficiary and time enforcement", async () => {
    const ctx = await loadFixture(launchpadFixture);
    const { owner, alice, bob, weth, factory, router, locker, token, tokenAddr, addrs } = ctx;
    // Create a pool so there are real LP tokens to lock.
    const soul = await ethers.deployContract("SoulToken", [owner.address]);
    const soulAddr = await soul.getAddress();
    await soul.approve(addrs.router, TOK("1000"));
    await token.connect(ctx.creator).transfer(owner.address, TOK("1000"));
    await token.approve(addrs.router, TOK("1000"));
    await router.addLiquidity(soulAddr, tokenAddr, TOK("1000"), TOK("1000"), 0, 0, owner.address, (await time.latest()) + 3600);
    const pairAddr = await factory.getPair(soulAddr, tokenAddr);
    const pair = await ethers.getContractAt("LuminaPair", pairAddr);
    const lpBalance = await pair.balanceOf(owner.address);
    expect(lpBalance).to.be.gt(TOK("100"));
    expect(weth).to.not.equal(undefined);

    const unlock = (await time.latest()) + 30 * DAY;
    await pair.approve(addrs.locker, TOK("100"));
    const lockId = await locker.lock.staticCall(pairAddr, TOK("100"), unlock, bob.address);
    await expect(locker.lock(pairAddr, TOK("100"), unlock, bob.address))
      .to.emit(locker, "Locked")
      .withArgs(lockId, pairAddr, TOK("100"), unlock, bob.address);
    expect(await locker.lockCount()).to.equal(1);
    const [lpToken, amount, unlockTime, beneficiary, withdrawn] = await locker.getLock(lockId);
    expect([lpToken, amount, unlockTime, beneficiary, withdrawn]).to.deep.equal([
      pairAddr,
      TOK("100"),
      BigInt(unlock),
      bob.address,
      false,
    ]);

    await expect(locker.connect(bob).withdraw(lockId)).to.be.revertedWithCustomError(locker, "StillLocked");
    await time.increaseTo(unlock);
    await expect(locker.connect(alice).withdraw(lockId)).to.be.revertedWithCustomError(locker, "NotBeneficiary");
    await expect(locker.connect(bob).withdraw(lockId))
      .to.emit(locker, "Withdrawn")
      .withArgs(lockId, bob.address, TOK("100"));
    expect(await pair.balanceOf(bob.address)).to.equal(TOK("100"));
    await expect(locker.connect(bob).withdraw(lockId)).to.be.revertedWithCustomError(locker, "AlreadyWithdrawn");

    await expect(locker.lock(pairAddr, 0, unlock + DAY, bob.address)).to.be.revertedWithCustomError(
      locker,
      "ZeroAmount"
    );
    await expect(locker.lock(pairAddr, TOK("1"), (await time.latest()) - 1, bob.address)).to.be.revertedWithCustomError(
      locker,
      "UnlockTimeInPast"
    );
    await expect(locker.getLock(99)).to.be.revertedWithCustomError(locker, "InvalidLock");
  });
});

describe("Launchpad admin & pause", () => {
  it("pause blocks create/contribute but not refunds; fee admin guards", async () => {
    const ctx = await loadFixture(launchpadFixture);
    const { alice, launchpad } = ctx;
    expect(await launchpad.projectFeeBps()).to.equal(200);
    await expect(launchpad.connect(alice).pause()).to.be.revertedWithCustomError(
      launchpad,
      "OwnableUnauthorizedAccount"
    );
    await expect(launchpad.connect(alice).setProjectFeeBps(300)).to.be.revertedWithCustomError(
      launchpad,
      "OwnableUnauthorizedAccount"
    );
    await expect(launchpad.connect(alice).setFeeTo(alice.address)).to.be.revertedWithCustomError(
      launchpad,
      "OwnableUnauthorizedAccount"
    );
    await expect(launchpad.setProjectFeeBps(1001)).to.be.revertedWithCustomError(launchpad, "FeeTooHigh");
    await launchpad.setProjectFeeBps(300);
    expect(await launchpad.projectFeeBps()).to.equal(300);
    await launchpad.setProjectFeeBps(200);

    const { id, params } = await createDefaultPresale(ctx);
    await launchpad.connect(alice).contribute(id, { value: ETH("0.5") });
    await time.increaseTo(params.endTime + 1); // failed presale
    await launchpad.pause();
    await expect(createDefaultPresale(ctx)).to.be.revertedWithCustomError(launchpad, "EnforcedPause");
    await launchpad.connect(alice).refund(id); // refunds still work while paused
    await launchpad.unpause();

    const { id: id2 } = await createDefaultPresale(ctx);
    await launchpad.pause();
    await expect(launchpad.connect(alice).contribute(id2, { value: ETH("0.5") })).to.be.revertedWithCustomError(
      launchpad,
      "EnforcedPause"
    );
    await launchpad.unpause();
    await launchpad.connect(alice).contribute(id2, { value: ETH("0.5") });
  });
});
