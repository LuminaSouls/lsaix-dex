import { expect } from "chai";
import { ethers } from "hardhat";
import { loadFixture, time } from "@nomicfoundation/hardhat-toolbox/network-helpers";

const DAY = 86400;
const U6 = (n: string) => ethers.parseUnits(n, 6);
const E18 = (n: string) => ethers.parseEther(n);

async function fixture() {
  const [owner, alice, bob] = await ethers.getSigners();
  const soul = await ethers.deployContract("SoulToken", [owner.address]);
  const tusdt = await ethers.deployContract("MintableTestToken", [
    "Test Tether USD", "tUSDT", 6, 0, owner.address,
  ]);
  const twbtc = await ethers.deployContract("MintableTestToken", [
    "Test Wrapped Bitcoin", "tWBTC", 8, 0, owner.address,
  ]);
  const faucet = await ethers.deployContract("FaucetV2", [owner.address, DAY]);
  const faucetAddr = await faucet.getAddress();

  await tusdt.setMinter(faucetAddr, true);
  await twbtc.setMinter(faucetAddr, true);
  await faucet.setToken(await tusdt.getAddress(), U6("1000"), true); // mint-on-claim
  await faucet.setToken(await twbtc.getAddress(), ethers.parseUnits("0.01", 8), true);
  await faucet.setToken(await soul.getAddress(), E18("0.01"), false); // SOUL: funded only
  await soul.transfer(faucetAddr, E18("100")); // 10,000 SOUL claims

  return { owner, alice, bob, soul, tusdt, twbtc, faucet, faucetAddr };
}

describe("FaucetV2 (mint on claim)", () => {
  it("mints test tokens at claim time and pays SOUL from the funded balance", async () => {
    const { alice, soul, tusdt, twbtc, faucet } = await loadFixture(fixture);
    expect(await tusdt.totalSupply()).to.equal(0n);
    await expect(faucet.connect(alice).claim())
      .to.emit(faucet, "TokenClaimed")
      .withArgs(alice.address, await tusdt.getAddress(), U6("1000"), true);
    expect(await tusdt.balanceOf(alice.address)).to.equal(U6("1000"));
    expect(await twbtc.balanceOf(alice.address)).to.equal(ethers.parseUnits("0.01", 8));
    expect(await soul.balanceOf(alice.address)).to.equal(E18("0.01"));
    // Minted supply was created by the claim; faucet holds none of it.
    expect(await tusdt.totalSupply()).to.equal(U6("1000"));
    expect(await tusdt.balanceOf(await faucet.getAddress())).to.equal(0n);
  });

  it("never runs dry for mint-on-claim tokens, however many users claim", async () => {
    const { owner, soul, tusdt, faucet } = await loadFixture(fixture);
    const signers = await ethers.getSigners();
    for (const s of signers.slice(1, 11)) {
      await faucet.connect(s).claim();
      expect(await tusdt.balanceOf(s.address)).to.equal(U6("1000"));
    }
    expect(await tusdt.totalSupply()).to.equal(U6("10000"));
    // Only the funded SOUL balance decreases.
    expect(await soul.balanceOf(await faucet.getAddress())).to.equal(E18("100") - E18("0.1"));
    expect(owner.address).to.not.equal("");
  });

  it("enforces the 24h cooldown per address and reports nextClaimAt", async () => {
    const { alice, faucet } = await loadFixture(fixture);
    await faucet.connect(alice).claim();
    const next = await faucet.nextClaimAt(alice.address);
    expect(next).to.be.greaterThan(0n);
    await expect(faucet.connect(alice).claim())
      .to.be.revertedWithCustomError(faucet, "CooldownActive")
      .withArgs(next);
    await time.increase(DAY);
    expect(await faucet.nextClaimAt(alice.address)).to.equal(0n);
    await faucet.connect(alice).claim(); // works again next day
  });

  it("owner can change amounts, cooldown and pause; non-owner cannot", async () => {
    const { alice, tusdt, faucet } = await loadFixture(fixture);
    await expect(faucet.connect(alice).setToken(await tusdt.getAddress(), U6("5"), true))
      .to.be.revertedWithCustomError(faucet, "OwnableUnauthorizedAccount");
    await faucet.setToken(await tusdt.getAddress(), U6("250"), true);
    await faucet.setCooldown(3600);
    expect(await faucet.cooldown()).to.equal(3600n);
    await faucet.connect(alice).claim();
    expect(await tusdt.balanceOf(alice.address)).to.equal(U6("250"));
    await time.increase(3600);
    await faucet.pause();
    await expect(faucet.connect(alice).claim())
      .to.be.revertedWithCustomError(faucet, "EnforcedPause");
    expect(await faucet.connect(alice).tryClaim.staticCall()).to.equal(false);
    await faucet.unpause();
    await faucet.connect(alice).claim();
    expect(await tusdt.balanceOf(alice.address)).to.equal(U6("500"));
  });

  it("deactivating a token with amount 0 stops paying it", async () => {
    const { alice, tusdt, soul, faucet } = await loadFixture(fixture);
    await faucet.setToken(await tusdt.getAddress(), 0, true);
    const [tokens, amounts, mintFlags] = await faucet.getFaucetTokens();
    expect(tokens.length).to.equal(3);
    expect(amounts[0]).to.equal(0n);
    expect(mintFlags[0]).to.equal(true);
    await faucet.connect(alice).claim();
    expect(await tusdt.balanceOf(alice.address)).to.equal(0n);
    expect(await soul.balanceOf(alice.address)).to.equal(E18("0.01"));
  });

  it("funded SOUL running out blocks the claim until the owner refills", async () => {
    const { owner, alice, bob, soul, faucet, faucetAddr } = await loadFixture(fixture);
    // Drain the funded SOUL balance back to the owner.
    await faucet.rescueTokens(await soul.getAddress(), owner.address, E18("100"));
    expect(await faucet.isFunded()).to.equal(false);
    await expect(faucet.connect(alice).claim())
      .to.be.revertedWithCustomError(faucet, "InsufficientFaucetBalance")
      .withArgs(await soul.getAddress());
    expect(await faucet.connect(bob).tryClaim.staticCall()).to.equal(false);
    // Periodic refill from the project wallet restores claiming.
    await soul.transfer(faucetAddr, E18("1"));
    expect(await faucet.isFunded()).to.equal(true);
    await faucet.connect(alice).claim();
    expect(await soul.balanceOf(alice.address)).to.equal(E18("0.01"));
  });

  it("mint-on-claim fails if the minter role is revoked, works when re-granted", async () => {
    const { alice, tusdt, faucet, faucetAddr } = await loadFixture(fixture);
    await tusdt.setMinter(faucetAddr, false);
    await expect(faucet.connect(alice).claim())
      .to.be.revertedWithCustomError(tusdt, "NotMinter");
    await tusdt.setMinter(faucetAddr, true);
    await faucet.connect(alice).claim();
    expect(await tusdt.balanceOf(alice.address)).to.equal(U6("1000"));
  });

  it("only minters can mint the test token; owner is a minter by default", async () => {
    const { owner, alice, tusdt } = await loadFixture(fixture);
    await expect(tusdt.connect(alice).mint(alice.address, U6("1")))
      .to.be.revertedWithCustomError(tusdt, "NotMinter");
    await tusdt.mint(owner.address, U6("30000")); // e.g. pool seeding
    expect(await tusdt.balanceOf(owner.address)).to.equal(U6("30000"));
    await expect(tusdt.connect(alice).setMinter(alice.address, true))
      .to.be.revertedWithCustomError(tusdt, "OwnableUnauthorizedAccount");
  });

  it("deployed configuration pays 0.01 SOUL only, no other tokens", async () => {
    const [owner, alice] = await ethers.getSigners();
    const soul = await ethers.deployContract("SoulToken", [owner.address]);
    const faucet = await ethers.deployContract("FaucetV2", [owner.address, DAY]);
    await faucet.setToken(await soul.getAddress(), E18("0.01"), false);
    await soul.transfer(await faucet.getAddress(), E18("50000"));
    const [tokens, amounts, mintFlags] = await faucet.getFaucetTokens();
    expect(tokens).to.deep.equal([await soul.getAddress()]);
    expect(amounts).to.deep.equal([E18("0.01")]);
    expect(mintFlags).to.deep.equal([false]);
    await faucet.connect(alice).claim();
    expect(await soul.balanceOf(alice.address)).to.equal(E18("0.01"));
  });

  it("tryClaim records cooldown-spam attempts without reverting", async () => {
    const { alice, faucet } = await loadFixture(fixture);
    await faucet.connect(alice).claim();
    expect(await faucet.connect(alice).tryClaim.staticCall()).to.equal(false);
    await faucet.connect(alice).tryClaim();
    expect(await faucet.abuseAttempts(alice.address)).to.equal(1n);
  });
});
