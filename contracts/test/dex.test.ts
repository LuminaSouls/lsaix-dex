import { expect } from "chai";
import { ethers } from "hardhat";
import { loadFixture, time } from "@nomicfoundation/hardhat-toolbox/network-helpers";

const SOUL = (n: string) => ethers.parseEther(n);
const USDC = (n: string) => ethers.parseUnits(n, 6);
const ETH = (n: string) => ethers.parseEther(n);
const DEADLINE = () => Math.floor(Date.now() / 1000) + 10 * 365 * 86400; // far future: other suites time-travel

async function deployFixture() {
  const [owner, alice, bob] = await ethers.getSigners();
  const weth = await ethers.deployContract("WETH");
  const soul = await ethers.deployContract("SoulToken", [owner.address]);
  const usdc = await ethers.deployContract("TestUSDC", [owner.address]);
  const factory = await ethers.deployContract("LuminaFactory", [owner.address]);
  const router = await ethers.deployContract("LuminaRouter", [
    await factory.getAddress(),
    await weth.getAddress(),
  ]);
  const faucet = await ethers.deployContract("Faucet", [
    owner.address,
    await soul.getAddress(),
    await usdc.getAddress(),
    SOUL("1000"),
    USDC("500"),
    86400,
  ]);
  // Trading fee (2.5% of swap input) goes to the owner/project wallet.
  await factory.setFeeTo(owner.address);
  await router.setSoulToken(await soul.getAddress());
  const addrs = {
    weth: await weth.getAddress(),
    soul: await soul.getAddress(),
    usdc: await usdc.getAddress(),
    factory: await factory.getAddress(),
    router: await router.getAddress(),
    faucet: await faucet.getAddress(),
  };
  // Give alice/bob trading balances.
  for (const user of [alice, bob]) {
    await soul.transfer(user.address, SOUL("100000"));
    await usdc.transfer(user.address, USDC("100000"));
  }
  return { owner, alice, bob, weth, soul, usdc, factory, router, faucet, addrs };
}

/** Fixture with SOUL/tUSDC seeded 10,000 SOUL / 5,000 tUSDC and SOUL/WETH 10,000 SOUL / 10 ETH. */
async function seededFixture() {
  const ctx = await deployFixture();
  const { owner, soul, usdc, router, factory, addrs } = ctx;
  await soul.approve(addrs.router, ethers.MaxUint256);
  await usdc.approve(addrs.router, ethers.MaxUint256);
  await router.addLiquidity(addrs.soul, addrs.usdc, SOUL("10000"), USDC("5000"), 0, 0, owner.address, DEADLINE());
  await router.addLiquidityETH(addrs.soul, SOUL("10000"), 0, 0, owner.address, DEADLINE(), { value: ETH("10") });
  const pairSoulUsdc = await ethers.getContractAt("LuminaPair", await factory.getPair(addrs.soul, addrs.usdc));
  const pairSoulWeth = await ethers.getContractAt("LuminaPair", await factory.getPair(addrs.soul, addrs.weth));
  return { ...ctx, pairSoulUsdc, pairSoulWeth };
}

describe("Tokens", () => {
  it("SOUL has fixed 1M supply minted to deployer, 18 decimals", async () => {
    const { owner, soul } = await loadFixture(deployFixture);
    expect(await soul.name()).to.equal("Lumina Soul");
    expect(await soul.symbol()).to.equal("SOUL");
    expect(await soul.decimals()).to.equal(18);
    expect(await soul.totalSupply()).to.equal(SOUL("1000000"));
    // deployer minus the 200k handed to alice/bob in the fixture
    expect(await soul.balanceOf(owner.address)).to.equal(SOUL("1000000") - SOUL("200000"));
  });

  it("tUSDC has 6 decimals and fixed supply to deployer", async () => {
    const { usdc } = await loadFixture(deployFixture);
    expect(await usdc.symbol()).to.equal("tUSDC");
    expect(await usdc.decimals()).to.equal(6);
    expect(await usdc.totalSupply()).to.equal(USDC("100000000"));
  });

  it("WETH deposit/withdraw wraps and unwraps 1:1", async () => {
    const { alice, weth } = await loadFixture(deployFixture);
    await weth.connect(alice).deposit({ value: ETH("3") });
    expect(await weth.balanceOf(alice.address)).to.equal(ETH("3"));
    const before = await ethers.provider.getBalance(alice.address);
    const tx = await weth.connect(alice).withdraw(ETH("1.5"));
    const receipt = await tx.wait();
    const gas = receipt!.gasUsed * receipt!.gasPrice;
    expect(await weth.balanceOf(alice.address)).to.equal(ETH("1.5"));
    expect(await ethers.provider.getBalance(alice.address)).to.equal(before + ETH("1.5") - gas);
    await expect(weth.connect(alice).withdraw(ETH("100"))).to.be.revertedWithCustomError(
      weth,
      "InsufficientBalance"
    );
  });

  it("sending ETH directly to WETH wraps it", async () => {
    const { alice, weth, addrs } = await loadFixture(deployFixture);
    await alice.sendTransaction({ to: addrs.weth, value: ETH("1") });
    expect(await weth.balanceOf(alice.address)).to.equal(ETH("1"));
  });
});

describe("LuminaFactory", () => {
  it("creates a pair, registers both directions, emits PairCreated", async () => {
    const { factory, addrs } = await loadFixture(deployFixture);
    const tx = factory.createPair(addrs.soul, addrs.usdc);
    await expect(tx).to.emit(factory, "PairCreated");
    const pair = await factory.getPair(addrs.soul, addrs.usdc);
    expect(pair).to.not.equal(ethers.ZeroAddress);
    expect(await factory.getPair(addrs.usdc, addrs.soul)).to.equal(pair);
    expect(await factory.allPairsLength()).to.equal(1);
    expect(await factory.allPairs(0)).to.equal(pair);
    const pairContract = await ethers.getContractAt("LuminaPair", pair);
    expect(await pairContract.name()).to.equal("Lumina LP");
    expect(await pairContract.symbol()).to.equal("L-LP");
    const [t0, t1] = [await pairContract.token0(), await pairContract.token1()];
    expect([t0, t1]).to.have.members([addrs.soul, addrs.usdc]);
    expect(t0 < t1).to.equal(true);
  });

  it("rejects duplicate, identical and zero-address pairs", async () => {
    const { factory, addrs } = await loadFixture(deployFixture);
    await factory.createPair(addrs.soul, addrs.usdc);
    await expect(factory.createPair(addrs.soul, addrs.usdc)).to.be.revertedWithCustomError(factory, "PairExists");
    await expect(factory.createPair(addrs.usdc, addrs.soul)).to.be.revertedWithCustomError(factory, "PairExists");
    await expect(factory.createPair(addrs.soul, addrs.soul)).to.be.revertedWithCustomError(
      factory,
      "IdenticalAddresses"
    );
    await expect(factory.createPair(ethers.ZeroAddress, addrs.soul)).to.be.revertedWithCustomError(
      factory,
      "ZeroAddress"
    );
  });

  it("only feeToSetter can set feeTo / feeToSetter", async () => {
    const { owner, alice, factory } = await loadFixture(deployFixture);
    await expect(factory.connect(alice).setFeeTo(alice.address)).to.be.revertedWithCustomError(factory, "Forbidden");
    await expect(factory.connect(alice).setFeeToSetter(alice.address)).to.be.revertedWithCustomError(
      factory,
      "Forbidden"
    );
    await factory.setFeeTo(owner.address);
    expect(await factory.feeTo()).to.equal(owner.address);
    await factory.setFeeToSetter(alice.address);
    expect(await factory.feeToSetter()).to.equal(alice.address);
  });
});

describe("Liquidity", () => {
  it("first addLiquidity mints sqrt(x*y) - MINIMUM_LIQUIDITY and locks the minimum", async () => {
    const { owner, soul, usdc, router, factory, addrs } = await loadFixture(deployFixture);
    await soul.approve(addrs.router, ethers.MaxUint256);
    await usdc.approve(addrs.router, ethers.MaxUint256);
    await router.addLiquidity(addrs.soul, addrs.usdc, SOUL("10000"), USDC("5000"), 0, 0, owner.address, DEADLINE());
    const pair = await ethers.getContractAt("LuminaPair", await factory.getPair(addrs.soul, addrs.usdc));
    // exact integer sqrt(10000e18 * 5000e6) via BigInt Newton iteration
    const product = SOUL("10000") * USDC("5000");
    let expectedTotal = product;
    let x = product / 2n + 1n;
    while (x < expectedTotal) {
      expectedTotal = x;
      x = (product / x + x) / 2n;
    }
    const total = await pair.totalSupply();
    expect(total).to.equal(expectedTotal);
    expect(await pair.balanceOf(owner.address)).to.equal(total - 1000n);
    expect(await pair.balanceOf("0x000000000000000000000000000000000000dEaD")).to.equal(1000n);
    const [r0, r1] = await pair.getReserves();
    expect([r0, r1]).to.have.deep.members([SOUL("10000"), USDC("5000")]);
  });

  it("subsequent addLiquidity respects the pool ratio (optimal amounts)", async () => {
    const { alice, soul, usdc, router, factory, addrs } = await loadFixture(seededFixture);
    await soul.connect(alice).approve(addrs.router, ethers.MaxUint256);
    await usdc.connect(alice).approve(addrs.router, ethers.MaxUint256);
    const soulBefore = await soul.balanceOf(alice.address);
    const usdcBefore = await usdc.balanceOf(alice.address);
    // Pool ratio is 2 SOUL : 1 tUSDC. Offering 1000 SOUL + 1000 tUSDC should
    // only take 1000 SOUL + 500 tUSDC.
    await router
      .connect(alice)
      .addLiquidity(addrs.soul, addrs.usdc, SOUL("1000"), USDC("1000"), 0, 0, alice.address, DEADLINE());
    expect(soulBefore - (await soul.balanceOf(alice.address))).to.equal(SOUL("1000"));
    expect(usdcBefore - (await usdc.balanceOf(alice.address))).to.equal(USDC("500"));
    const pair = await ethers.getContractAt("LuminaPair", await factory.getPair(addrs.soul, addrs.usdc));
    expect(await pair.balanceOf(alice.address)).to.be.gt(0);
  });

  it("addLiquidity reverts when optimal amount is below the minimum (slippage)", async () => {
    const { alice, soul, usdc, router, addrs } = await loadFixture(seededFixture);
    await soul.connect(alice).approve(addrs.router, ethers.MaxUint256);
    await usdc.connect(alice).approve(addrs.router, ethers.MaxUint256);
    // Optimal tUSDC for 1000 SOUL is 500; demanding >= 600 must revert.
    await expect(
      router
        .connect(alice)
        .addLiquidity(addrs.soul, addrs.usdc, SOUL("1000"), USDC("1000"), 0, USDC("600"), alice.address, DEADLINE())
    ).to.be.revertedWithCustomError(router, "InsufficientBAmount");
  });

  it("addLiquidityETH seeds a pair and refunds excess ETH", async () => {
    const { alice, soul, router, factory, addrs } = await loadFixture(seededFixture);
    await soul.connect(alice).approve(addrs.router, ethers.MaxUint256);
    // Pool: 10000 SOUL / 10 ETH. 1000 SOUL needs exactly 1 ETH; send 2, expect ~1 back.
    const ethBefore = await ethers.provider.getBalance(alice.address);
    const tx = await router
      .connect(alice)
      .addLiquidityETH(addrs.soul, SOUL("1000"), 0, 0, alice.address, DEADLINE(), { value: ETH("2") });
    const receipt = await tx.wait();
    const gas = receipt!.gasUsed * receipt!.gasPrice;
    expect(ethBefore - (await ethers.provider.getBalance(alice.address))).to.equal(ETH("1") + gas);
    const pair = await ethers.getContractAt("LuminaPair", await factory.getPair(addrs.soul, addrs.weth));
    expect(await pair.balanceOf(alice.address)).to.be.gt(0);
  });

  it("removeLiquidity returns pro-rata underlying", async () => {
    const { owner, soul, usdc, router, pairSoulUsdc, addrs } = await loadFixture(seededFixture);
    const lp = await pairSoulUsdc.balanceOf(owner.address);
    const soulBefore = await soul.balanceOf(owner.address);
    const usdcBefore = await usdc.balanceOf(owner.address);
    await pairSoulUsdc.approve(addrs.router, lp);
    await router.removeLiquidity(addrs.soul, addrs.usdc, lp / 2n, 0, 0, owner.address, DEADLINE());
    const soulGot = (await soul.balanceOf(owner.address)) - soulBefore;
    const usdcGot = (await usdc.balanceOf(owner.address)) - usdcBefore;
    expect(soulGot).to.be.closeTo(SOUL("5000"), SOUL("0.01"));
    expect(usdcGot).to.be.closeTo(USDC("2500"), USDC("0.01"));
    expect(await pairSoulUsdc.balanceOf(owner.address)).to.equal(lp - lp / 2n);
  });

  it("removeLiquidityETH unwraps to native ETH", async () => {
    const { owner, soul, router, pairSoulWeth, addrs } = await loadFixture(seededFixture);
    const lp = await pairSoulWeth.balanceOf(owner.address);
    await pairSoulWeth.approve(addrs.router, lp);
    const ethBefore = await ethers.provider.getBalance(owner.address);
    const soulBefore = await soul.balanceOf(owner.address);
    const tx = await router.removeLiquidityETH(addrs.soul, lp / 2n, 0, 0, owner.address, DEADLINE());
    const receipt = await tx.wait();
    const gas = receipt!.gasUsed * receipt!.gasPrice;
    const ethGot = (await ethers.provider.getBalance(owner.address)) - ethBefore + gas;
    expect(ethGot).to.be.closeTo(ETH("5"), ETH("0.01"));
    expect((await soul.balanceOf(owner.address)) - soulBefore).to.be.closeTo(SOUL("5000"), SOUL("0.01"));
  });

  it("removeLiquidity reverts below amount mins", async () => {
    const { owner, router, pairSoulUsdc, addrs } = await loadFixture(seededFixture);
    const lp = await pairSoulUsdc.balanceOf(owner.address);
    await pairSoulUsdc.approve(addrs.router, lp);
    await expect(
      router.removeLiquidity(addrs.soul, addrs.usdc, lp / 2n, SOUL("6000"), 0, owner.address, DEADLINE())
    ).to.be.revertedWithCustomError(router, "InsufficientAAmount");
  });
});

describe("Swaps", () => {
  it("swapExactTokensForTokens SOUL -> tUSDC matches getAmountsOut and grows k", async () => {
    const { alice, soul, usdc, router, pairSoulUsdc, addrs } = await loadFixture(seededFixture);
    await soul.connect(alice).approve(addrs.router, ethers.MaxUint256);
    const [r0Before, r1Before] = await pairSoulUsdc.getReserves();
    const kBefore = r0Before * r1Before;
    const quoted = await router.getAmountsOut(SOUL("100"), [addrs.soul, addrs.usdc]);
    const usdcBefore = await usdc.balanceOf(alice.address);
    await router
      .connect(alice)
      .swapExactTokensForTokens(SOUL("100"), quoted[1], [addrs.soul, addrs.usdc], alice.address, DEADLINE());
    expect((await usdc.balanceOf(alice.address)) - usdcBefore).to.equal(quoted[1]);
    // 2.5% router fee on input (net 97.5 SOUL) + price impact vs spot 50.
    expect(quoted[1]).to.be.lt(USDC("49"));
    expect(quoted[1]).to.be.gt(USDC("48"));
    const [r0After, r1After] = await pairSoulUsdc.getReserves();
    expect(r0After * r1After).to.be.gte(kBefore); // no pair fee: k preserved (rounding only)
  });

  it("swapExactTokensForTokens tUSDC -> SOUL (reverse direction)", async () => {
    const { alice, soul, usdc, router, addrs } = await loadFixture(seededFixture);
    await usdc.connect(alice).approve(addrs.router, ethers.MaxUint256);
    const quoted = await router.getAmountsOut(USDC("100"), [addrs.usdc, addrs.soul]);
    const soulBefore = await soul.balanceOf(alice.address);
    await router
      .connect(alice)
      .swapExactTokensForTokens(USDC("100"), 0, [addrs.usdc, addrs.soul], alice.address, DEADLINE());
    expect((await soul.balanceOf(alice.address)) - soulBefore).to.equal(quoted[1]);
    expect(quoted[1]).to.be.lt(SOUL("200"));
    expect(quoted[1]).to.be.gt(SOUL("190"));
  });

  it("multi-hop swap tUSDC -> SOUL -> WETH via getAmountsOut path", async () => {
    const { alice, usdc, weth, soul, router, addrs } = await loadFixture(seededFixture);
    await usdc.connect(alice).approve(addrs.router, ethers.MaxUint256);
    await soul.connect(alice).approve(addrs.router, ethers.MaxUint256); // SOUL platform fee
    const path = [addrs.usdc, addrs.soul, addrs.weth];
    const quoted = await router.getAmountsOut(USDC("500"), path);
    await router.connect(alice).swapExactTokensForTokens(USDC("500"), 0, path, alice.address, DEADLINE());
    expect(await weth.balanceOf(alice.address)).to.equal(quoted[2]);
    expect(quoted[2]).to.be.gt(0);
  });

  it("swapExactETHForTokens buys SOUL with ETH", async () => {
    const { alice, soul, router, addrs } = await loadFixture(seededFixture);
    const quoted = await router.getAmountsOut(ETH("1"), [addrs.weth, addrs.soul]);
    const soulBefore = await soul.balanceOf(alice.address);
    await router
      .connect(alice)
      .swapExactETHForTokens(quoted[1], [addrs.weth, addrs.soul], alice.address, DEADLINE(), { value: ETH("1") });
    expect((await soul.balanceOf(alice.address)) - soulBefore).to.equal(quoted[1]);
    expect(quoted[1]).to.be.lt(SOUL("1000"));
    expect(quoted[1]).to.be.gt(SOUL("850")); // net of the 2.5% ETH input fee
  });

  it("swapExactTokensForETH sells SOUL for native ETH", async () => {
    const { alice, soul, router, addrs } = await loadFixture(seededFixture);
    await soul.connect(alice).approve(addrs.router, ethers.MaxUint256);
    const quoted = await router.getAmountsOut(SOUL("1000"), [addrs.soul, addrs.weth]);
    const ethBefore = await ethers.provider.getBalance(alice.address);
    const tx = await router
      .connect(alice)
      .swapExactTokensForETH(SOUL("1000"), quoted[1], [addrs.soul, addrs.weth], alice.address, DEADLINE());
    const receipt = await tx.wait();
    const gas = receipt!.gasUsed * receipt!.gasPrice;
    expect((await ethers.provider.getBalance(alice.address)) - ethBefore + gas).to.equal(quoted[1]);
  });

  it("getAmountsIn / swapTokensForExactTokens round-trips", async () => {
    const { alice, soul, usdc, router, addrs } = await loadFixture(seededFixture);
    await soul.connect(alice).approve(addrs.router, ethers.MaxUint256);
    const amountsIn = await router.getAmountsIn(USDC("100"), [addrs.soul, addrs.usdc]);
    const soulBefore = await soul.balanceOf(alice.address);
    const usdcBefore = await usdc.balanceOf(alice.address);
    await router
      .connect(alice)
      .swapTokensForExactTokens(USDC("100"), amountsIn[0], [addrs.soul, addrs.usdc], alice.address, DEADLINE());
    expect(soulBefore - (await soul.balanceOf(alice.address))).to.equal(amountsIn[0]);
    expect((await usdc.balanceOf(alice.address)) - usdcBefore).to.equal(USDC("100"));
  });

  it("quote / getAmountOut / getAmountIn views are consistent", async () => {
    const { router } = await loadFixture(deployFixture);
    expect(await router.quote(SOUL("100"), SOUL("10000"), USDC("5000"))).to.equal(USDC("50"));
    const out = await router.getAmountOut(SOUL("100"), SOUL("10000"), USDC("5000"));
    const backIn = await router.getAmountIn(out, SOUL("10000"), USDC("5000"));
    // getAmountOut/getAmountIn include the 2.5% fee, so they round-trip
    // to ~100 SOUL gross (tUSDC's 6 decimals truncate slightly).
    expect(backIn).to.be.closeTo(SOUL("100"), SOUL("0.01"));
  });

  it("slippage: swap reverts when amountOutMin exceeds quote", async () => {
    const { alice, soul, router, addrs } = await loadFixture(seededFixture);
    await soul.connect(alice).approve(addrs.router, ethers.MaxUint256);
    const quoted = await router.getAmountsOut(SOUL("100"), [addrs.soul, addrs.usdc]);
    await expect(
      router
        .connect(alice)
        .swapExactTokensForTokens(SOUL("100"), quoted[1] + 1n, [addrs.soul, addrs.usdc], alice.address, DEADLINE())
    ).to.be.revertedWithCustomError(router, "InsufficientOutputAmount");
  });

  it("deadline: expired swaps and liquidity ops revert", async () => {
    const { alice, soul, router, addrs } = await loadFixture(seededFixture);
    await soul.connect(alice).approve(addrs.router, ethers.MaxUint256);
    const past = (await time.latest()) - 10;
    await expect(
      router.connect(alice).swapExactTokensForTokens(SOUL("1"), 0, [addrs.soul, addrs.usdc], alice.address, past)
    ).to.be.revertedWithCustomError(router, "Expired");
    await expect(
      router.connect(alice).addLiquidity(addrs.soul, addrs.usdc, SOUL("1"), USDC("1"), 0, 0, alice.address, past)
    ).to.be.revertedWithCustomError(router, "Expired");
  });

  it("pair.swap enforces the k invariant on underpayment", async () => {
    const { alice, pairSoulUsdc, soul, addrs } = await loadFixture(seededFixture);
    // Try to take tUSDC out without paying anything in.
    const token0 = await pairSoulUsdc.token0();
    const [amt0Out, amt1Out] = token0 === addrs.usdc ? [USDC("100"), 0n] : [0n, USDC("100")];
    await expect(pairSoulUsdc.connect(alice).swap(amt0Out, amt1Out, alice.address, "0x")).to.be.revertedWithCustomError(
      pairSoulUsdc,
      "InsufficientInputAmount"
    );
    // Pay far too little SOUL for 100 tUSDC out: k check must revert.
    await soul.connect(alice).transfer(await pairSoulUsdc.getAddress(), SOUL("1"));
    await expect(pairSoulUsdc.connect(alice).swap(amt0Out, amt1Out, alice.address, "0x")).to.be.revertedWithCustomError(
      pairSoulUsdc,
      "KInvariant"
    );
  });

  it("skim/sync keep reserves aligned with balances", async () => {
    const { alice, soul, pairSoulUsdc, addrs } = await loadFixture(seededFixture);
    await soul.connect(alice).transfer(await pairSoulUsdc.getAddress(), SOUL("10")); // donation
    const before = await soul.balanceOf(alice.address);
    await pairSoulUsdc.skim(alice.address);
    expect((await soul.balanceOf(alice.address)) - before).to.equal(SOUL("10"));
    await soul.connect(alice).transfer(await pairSoulUsdc.getAddress(), SOUL("10"));
    await pairSoulUsdc.sync();
    const [r0, r1] = await pairSoulUsdc.getReserves();
    const soulReserve = (await pairSoulUsdc.token0()) === addrs.soul ? r0 : r1;
    expect(soulReserve).to.equal(SOUL("10010"));
  });
});

describe("Trading fee (router, 2.5% in SOUL to feeTo)", () => {
  it("selling SOUL: feeTo receives 2.5% in SOUL from the input; no LP is minted as protocol fee", async () => {
    const { alice, bob, soul, router, factory, pairSoulUsdc, addrs } = await loadFixture(seededFixture);
    await factory.setFeeTo(bob.address);
    await soul.connect(alice).approve(addrs.router, ethers.MaxUint256);
    const bobSoulBefore = await soul.balanceOf(bob.address);
    await expect(
      router.connect(alice).swapExactTokensForTokens(SOUL("1000"), 0, [addrs.soul, addrs.usdc], alice.address, DEADLINE())
    )
      .to.emit(router, "FeeCollected")
      .withArgs(addrs.soul, SOUL("25"), alice.address);
    expect((await soul.balanceOf(bob.address)) - bobSoulBefore).to.equal(SOUL("25")); // exactly 2.5%
    expect(await pairSoulUsdc.balanceOf(bob.address)).to.equal(0); // no protocol LP minting
    expect(await router.feeBps()).to.equal(250);
    expect(await router.MAX_FEE_BPS()).to.equal(500);
  });

  it("with feeTo unset, no fee is charged and quotes are pure pool math", async () => {
    const { alice, soul, usdc, router, factory, addrs } = await loadFixture(seededFixture);
    await factory.setFeeTo(ethers.ZeroAddress);
    await soul.connect(alice).approve(addrs.router, ethers.MaxUint256);
    const quoted = await router.getAmountsOut(SOUL("100"), [addrs.soul, addrs.usdc]);
    // Pool 10,000 SOUL / 5,000 tUSDC, no fee: 100*5000/10100 = 49.5049...
    expect(quoted[1]).to.be.gt(USDC("49.5"));
    expect(quoted[1]).to.be.lt(USDC("49.51"));
    const usdcBefore = await usdc.balanceOf(alice.address);
    await router.connect(alice).swapExactTokensForTokens(SOUL("100"), 0, [addrs.soul, addrs.usdc], alice.address, DEADLINE());
    expect((await usdc.balanceOf(alice.address)) - usdcBefore).to.equal(quoted[1]);
  });

  it("swaps do not grow LP supply or k beyond rounding (no LP fee accrual)", async () => {
    const { alice, bob, soul, usdc, router, pairSoulUsdc, addrs } = await loadFixture(seededFixture);
    const [r0a, r1a] = await pairSoulUsdc.getReserves();
    const supplyBefore = await pairSoulUsdc.totalSupply();
    await soul.connect(alice).approve(addrs.router, ethers.MaxUint256);
    await usdc.connect(bob).approve(addrs.router, ethers.MaxUint256);
    await router.connect(alice).swapExactTokensForTokens(SOUL("1000"), 0, [addrs.soul, addrs.usdc], alice.address, DEADLINE());
    await router.connect(bob).swapExactTokensForTokens(USDC("400"), 0, [addrs.usdc, addrs.soul], bob.address, DEADLINE());
    const [r0b, r1b] = await pairSoulUsdc.getReserves();
    expect(await pairSoulUsdc.totalSupply()).to.equal(supplyBefore);
    // k is preserved up to integer-division rounding (< 0.01% drift).
    const kA = r0a * r1a;
    const kB = r0b * r1b;
    expect(kB).to.be.gte(kA);
    expect(kB - kA).to.be.lt(kA / 10000n);
  });
});

  it("buying SOUL: fee is taken from the SOUL output, no prior SOUL needed", async () => {
    const { alice, bob, soul, usdc, router, factory, addrs } = await loadFixture(seededFixture);
    await factory.setFeeTo(bob.address);
    await usdc.connect(alice).approve(addrs.router, ethers.MaxUint256);
    const quoted = await router.getAmountsOut(USDC("100"), [addrs.usdc, addrs.soul]);
    const feeSoul = await router.getSoulFeeExactIn(USDC("100"), [addrs.usdc, addrs.soul]);
    const bobBefore = await soul.balanceOf(bob.address);
    const aliceBefore = await soul.balanceOf(alice.address);
    await expect(
      router.connect(alice).swapExactTokensForTokens(USDC("100"), 0, [addrs.usdc, addrs.soul], alice.address, DEADLINE())
    ).to.emit(router, "FeeCollected").withArgs(addrs.soul, feeSoul, alice.address);
    expect((await soul.balanceOf(alice.address)) - aliceBefore).to.equal(quoted[1]); // net
    expect((await soul.balanceOf(bob.address)) - bobBefore).to.equal(feeSoul);
    expect(feeSoul).to.be.gt(0);
  });

  it("non-SOUL pair: fee charged on top in SOUL at spot; full input settles", async () => {
    const { alice, bob, soul, usdc, weth, router, factory, addrs } = await loadFixture(seededFixture);
    await factory.setFeeTo(bob.address);
    await usdc.connect(alice).approve(addrs.router, ethers.MaxUint256);
    await soul.connect(alice).approve(addrs.router, ethers.MaxUint256);
    const path = [addrs.usdc, addrs.soul, addrs.weth];
    const feeSoul = await router.getSoulFeeExactIn(USDC("500"), path);
    const bobSoulBefore = await soul.balanceOf(bob.address);
    const aliceSoulBefore = await soul.balanceOf(alice.address);
    await router.connect(alice).swapExactTokensForTokens(USDC("500"), 0, path, alice.address, DEADLINE());
    expect((await soul.balanceOf(bob.address)) - bobSoulBefore).to.equal(feeSoul);
    expect(aliceSoulBefore - (await soul.balanceOf(alice.address))).to.equal(feeSoul);
    expect(await weth.balanceOf(alice.address)).to.be.gt(0);
  });

  it("non-SOUL pair with too little SOUL reverts InsufficientSoulForFee", async () => {
    const { alice, bob, soul, usdc, router, addrs } = await loadFixture(seededFixture);
    // Drain alice's SOUL to bob so she cannot pay the SOUL fee.
    await soul.connect(alice).transfer(bob.address, await soul.balanceOf(alice.address));
    await usdc.connect(alice).approve(addrs.router, ethers.MaxUint256);
    await soul.connect(alice).approve(addrs.router, ethers.MaxUint256);
    await expect(
      router.connect(alice).swapExactTokensForTokens(USDC("500"), 0, [addrs.usdc, addrs.soul, addrs.weth], alice.address, DEADLINE())
    ).to.be.revertedWithCustomError(router, "InsufficientSoulForFee");
  });

  it("ETH -> SOUL: fee from output; SOUL -> ETH: fee from input", async () => {
    const { alice, bob, soul, router, factory, addrs } = await loadFixture(seededFixture);
    await factory.setFeeTo(bob.address);
    const bobBefore = await soul.balanceOf(bob.address);
    await router.connect(alice).swapExactETHForTokens(0, [addrs.weth, addrs.soul], alice.address, DEADLINE(), { value: ETH("1") });
    expect((await soul.balanceOf(bob.address)) - bobBefore).to.be.gt(0);
    await soul.connect(alice).approve(addrs.router, ethers.MaxUint256);
    const bobBefore2 = await soul.balanceOf(bob.address);
    await router.connect(alice).swapExactTokensForETH(SOUL("100"), 0, [addrs.soul, addrs.weth], alice.address, DEADLINE());
    expect((await soul.balanceOf(bob.address)) - bobBefore2).to.equal(SOUL("2.5"));
  });

describe("Faucet", () => {
  async function fundedFaucet() {
    const ctx = await deployFixture();
    await ctx.soul.transfer(ctx.addrs.faucet, SOUL("100000"));
    await ctx.usdc.transfer(ctx.addrs.faucet, USDC("50000"));
    return ctx;
  }

  it("claim sends configured SOUL + tUSDC and emits Claimed", async () => {
    const { alice, soul, usdc, faucet } = await loadFixture(fundedFaucet);
    const sBefore = await soul.balanceOf(alice.address);
    const uBefore = await usdc.balanceOf(alice.address);
    await expect(faucet.connect(alice).claim())
      .to.emit(faucet, "Claimed")
      .withArgs(alice.address, SOUL("1000"), USDC("500"));
    expect((await soul.balanceOf(alice.address)) - sBefore).to.equal(SOUL("1000"));
    expect((await usdc.balanceOf(alice.address)) - uBefore).to.equal(USDC("500"));
  });

  it("second claim inside cooldown reverts; succeeds after cooldown", async () => {
    const { alice, faucet } = await loadFixture(fundedFaucet);
    await faucet.connect(alice).claim();
    await expect(faucet.connect(alice).claim()).to.be.revertedWithCustomError(faucet, "CooldownActive");
    expect(await faucet.nextClaimAt(alice.address)).to.be.gt(0);
    await time.increase(86400);
    expect(await faucet.nextClaimAt(alice.address)).to.equal(0);
    await faucet.connect(alice).claim(); // should succeed now
  });

  it("cooldown is per-address", async () => {
    const { alice, bob, faucet } = await loadFixture(fundedFaucet);
    await faucet.connect(alice).claim();
    await faucet.connect(bob).claim(); // unaffected by alice's claim
  });

  it("pause blocks claims; unpause restores them", async () => {
    const { alice, faucet } = await loadFixture(fundedFaucet);
    await faucet.pause();
    await expect(faucet.connect(alice).claim()).to.be.revertedWithCustomError(faucet, "EnforcedPause");
    await faucet.unpause();
    await faucet.connect(alice).claim();
  });

  it("claim reverts when faucet is underfunded; owner refill by transfer fixes it", async () => {
    const { alice, soul, usdc, faucet, addrs } = await loadFixture(deployFixture);
    await expect(faucet.connect(alice).claim()).to.be.revertedWithCustomError(faucet, "InsufficientFaucetBalance");
    await soul.transfer(addrs.faucet, SOUL("5000")); // refill = plain transfer in
    await usdc.transfer(addrs.faucet, USDC("5000"));
    await faucet.connect(alice).claim();
  });

  it("owner can set amounts/cooldown and rescue tokens", async () => {
    const { owner, alice, soul, faucet, addrs } = await loadFixture(fundedFaucet);
    await faucet.setAmounts(SOUL("10"), USDC("5"));
    await faucet.setCooldown(60);
    expect(await faucet.soulAmount()).to.equal(SOUL("10"));
    expect(await faucet.cooldown()).to.equal(60);
    const before = await soul.balanceOf(alice.address);
    await faucet.connect(alice).claim();
    expect((await soul.balanceOf(alice.address)) - before).to.equal(SOUL("10"));
    const ownerBefore = await soul.balanceOf(owner.address);
    await faucet.rescueTokens(addrs.soul, owner.address, SOUL("100"));
    expect((await soul.balanceOf(owner.address)) - ownerBefore).to.equal(SOUL("100"));
  });

  it("unauthorized owner calls revert", async () => {
    const { alice, faucet, addrs } = await loadFixture(fundedFaucet);
    await expect(faucet.connect(alice).pause()).to.be.revertedWithCustomError(faucet, "OwnableUnauthorizedAccount");
    await expect(faucet.connect(alice).unpause()).to.be.revertedWithCustomError(faucet, "OwnableUnauthorizedAccount");
    await expect(faucet.connect(alice).setAmounts(1, 1)).to.be.revertedWithCustomError(
      faucet,
      "OwnableUnauthorizedAccount"
    );
    await expect(faucet.connect(alice).setCooldown(1)).to.be.revertedWithCustomError(
      faucet,
      "OwnableUnauthorizedAccount"
    );
    await expect(faucet.connect(alice).rescueTokens(addrs.soul, alice.address, 1)).to.be.revertedWithCustomError(
      faucet,
      "OwnableUnauthorizedAccount"
    );
  });
});
