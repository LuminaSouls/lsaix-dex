import { expect } from "chai";
import { ethers } from "hardhat";
import { loadFixture } from "@nomicfoundation/hardhat-toolbox/network-helpers";

const SOUL = (n: string) => ethers.parseEther(n);
const U6 = (n: string) => ethers.parseUnits(n, 6);
const DEADLINE = () => Math.floor(Date.now() / 1000) + 10 * 365 * 86400;

/** Mirrors the Robinhood Chain testnet SOUL/tUSDT pool: 10 SOUL / 30,000 tUSDT. */
async function livePoolFixture() {
  const [owner, alice] = await ethers.getSigners();
  const weth = await ethers.deployContract("WETH");
  const soul = await ethers.deployContract("SoulToken", [owner.address]);
  const tusdt = await ethers.deployContract("TestToken", [
    "Test Tether USD", "tUSDT", 6, U6("100000000"), owner.address,
  ]);
  const factory = await ethers.deployContract("LuminaFactory", [owner.address]);
  const router = await ethers.deployContract("LuminaRouter", [
    await factory.getAddress(), await weth.getAddress(),
  ]);
  await factory.setFeeTo(owner.address);
  await router.setSoulToken(await soul.getAddress());
  const routerAddr = await router.getAddress();
  await soul.approve(routerAddr, ethers.MaxUint256);
  await tusdt.approve(routerAddr, ethers.MaxUint256);
  await router.addLiquidity(
    await soul.getAddress(), await tusdt.getAddress(),
    SOUL("10"), U6("30000"), 0, 0, owner.address, DEADLINE(),
  );
  // Alice claimed 1,000 tUSDT from the faucet.
  await tusdt.transfer(alice.address, U6("1000"));
  return { owner, alice, soul, tusdt, router, routerAddr };
}

describe("Live-pool swap diagnosis (SOUL/tUSDT 10 / 30,000)", () => {
  it("1,000 tUSDT -> SOUL succeeds with balance + approval (impact ~3.2%)", async () => {
    const { alice, soul, tusdt, router, routerAddr } = await loadFixture(livePoolFixture);
    const path = [await tusdt.getAddress(), await soul.getAddress()];
    const quoted = await router.getAmountsOut(U6("1000"), path);
    expect(quoted[1]).to.be.greaterThan(SOUL("0.3"));
    expect(quoted[1]).to.be.lessThan(SOUL("0.34"));
    await tusdt.connect(alice).approve(routerAddr, U6("1000"));
    await router.connect(alice).swapExactTokensForTokens(
      U6("1000"), quoted[1], path, alice.address, DEADLINE());
    expect(await soul.balanceOf(alice.address)).to.equal(quoted[1]);
    expect(await tusdt.balanceOf(alice.address)).to.equal(0n);
  });

  it("small swap (10 tUSDT -> SOUL) succeeds", async () => {
    const { alice, soul, tusdt, router, routerAddr } = await loadFixture(livePoolFixture);
    const path = [await tusdt.getAddress(), await soul.getAddress()];
    await tusdt.connect(alice).approve(routerAddr, U6("10"));
    await router.connect(alice).swapExactTokensForTokens(
      U6("10"), 0, path, alice.address, DEADLINE());
    expect(await soul.balanceOf(alice.address)).to.be.greaterThan(0n);
  });

  it("without approval it reverts TransferFromFailed (0x7939f424) — the reported error", async () => {
    const { alice, soul, tusdt, router } = await loadFixture(livePoolFixture);
    const path = [await tusdt.getAddress(), await soul.getAddress()];
    // Selector of TransferFromFailed() — exactly what the user saw. It is a
    // balance/allowance failure, not a liquidity failure: the pool quote
    // above shows 1,000 tUSDT is only ~3.2% price impact on 30,000 reserve.
    expect(ethers.id("TransferFromFailed()").slice(0, 10)).to.equal("0x7939f424");
    await expect(router.connect(alice).swapExactTokensForTokens(
      U6("1000"), 0, path, alice.address, DEADLINE(),
    )).to.be.revertedWithCustomError(router, "TransferFromFailed");
  });

  it("with approval but insufficient balance it also reverts TransferFromFailed", async () => {
    const { alice, soul, tusdt, router, routerAddr } = await loadFixture(livePoolFixture);
    const path = [await tusdt.getAddress(), await soul.getAddress()];
    await tusdt.connect(alice).approve(routerAddr, U6("2000"));
    await expect(router.connect(alice).swapExactTokensForTokens(
      U6("2000"), 0, path, alice.address, DEADLINE(),
    )).to.be.revertedWithCustomError(router, "TransferFromFailed");
  });
});
