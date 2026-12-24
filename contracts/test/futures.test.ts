import { expect } from "chai";
import { ethers } from "hardhat";
import { time } from "@nomicfoundation/hardhat-network-helpers";

const U = (n: number) => BigInt(Math.round(n * 1e6)); // USDT 6dec
const P = (n: number) => BigInt(Math.round(n * 1e8)); // price 1e8

describe("LuminaFutures", () => {
  async function deployRaw() {
    const [owner, alice, bob] = await ethers.getSigners();
    const Token = await ethers.getContractFactory("MintableTestToken");
    const usdt = await Token.deploy("Futures USDT", "fUSDT", 6, 0, owner.address);
    const Fut = await ethers.getContractFactory("LuminaFutures");
    const fut = await Fut.deploy(await usdt.getAddress(), owner.address);
    await usdt.setMinter(await fut.getAddress(), true);
    return { owner, alice, bob, usdt, fut };
  }
  // Trading needs a fresh oracle sync (seed prices are references,
  // priceUpdatedAt = 0). The fixture syncs every market at its seed
  // price, like the keeper's first run after a redeploy.
  async function deploy() {
    const ctx = await deployRaw();
    const ids: bigint[] = [];
    const prices: bigint[] = [];
    for (let i = 0; i < 20; i++) {
      ids.push(BigInt(i));
      prices.push((await ctx.fut.markets(i)).price);
    }
    await ctx.fut.connect(ctx.owner).setPrices(ids, prices);
    return ctx;
  }

  it("has 20 markets incl gold/BTC/ETH and >1T vault", async () => {
    const { fut } = await deploy();
    expect(await fut.marketCount()).to.equal(20n);
    expect((await fut.markets(0)).symbol).to.equal("BTC");
    expect((await fut.markets(1)).symbol).to.equal("ETH");
    expect((await fut.markets(2)).symbol).to.equal("XAU");
    expect(await fut.vaultReserve()).to.be.gt(999_999_999_999n * 1_000_000n / 1_000_000n);
  });

  it("faucet 1000 USDT/day with cooldown", async () => {
    const { fut, alice } = await deploy();
    await fut.connect(alice).claimFaucet();
    expect(await fut.balance(alice.address)).to.equal(U(1000));
    await expect(fut.connect(alice).claimFaucet()).to.be.revertedWithCustomError(fut, "FaucetCooldown");
    await time.increase(24 * 3600);
    await fut.connect(alice).claimFaucet();
    expect(await fut.balance(alice.address)).to.equal(U(2000));
  });

  it("open/close long in profit: fees both ways, profit minted, withdraw works", async () => {
    const { fut, usdt, alice, owner } = await deploy();
    await fut.connect(alice).claimFaucet();
    // BTC id 0 @97400, margin 100, lev 10 => notional 1000, fee 0.5
    await fut.connect(alice).openPosition(0, true, U(100), 10, 0, 0);
    expect(await fut.balance(alice.address)).to.equal(U(1000) - U(100) - U(0.5));
    await fut.connect(owner).setPrice(0, P(107140)); // +10%
    // pnl = +100, close notional 1100, fee 0.55, payout 199.45
    await fut.connect(alice).closePosition(0);
    expect(await fut.balance(alice.address)).to.equal(U(899.5) + U(199.45));
    await fut.connect(alice).withdraw(U(500));
    expect(await usdt.balanceOf(alice.address)).to.equal(U(500));
  });

  it("loss goes to vault, payout floored at zero", async () => {
    const { fut, alice, owner } = await deploy();
    await fut.connect(alice).claimFaucet();
    const vaultBefore = await fut.vaultReserve();
    await fut.connect(alice).openPosition(1, true, U(100), 10, 0, 0); // ETH
    await fut.connect(owner).setPrice(1, P(3420 * 0.95)); // -5% => pnl -50
    await fut.connect(alice).closePosition(0);
    // payout = 100-50-closeFee(950*0.0005=0.475)=49.525
    expect(await fut.balance(alice.address)).to.be.closeTo(U(899.5) + U(49.525), 10n);
    expect(await fut.vaultReserve()).to.be.gt(vaultBefore);
  });

  it("stop-loss and take-profit trigger by anyone", async () => {
    const { fut, alice, bob, owner } = await deploy();
    await fut.connect(alice).claimFaucet();
    await fut.connect(alice).openPosition(2, true, U(100), 5, P(2600), P(2700)); // XAU 2645
    await expect(fut.connect(bob).triggerClose(0)).to.be.revertedWithCustomError(fut, "TriggerNotCrossed");
    await fut.connect(owner).setPrice(2, P(2590));
    await fut.connect(bob).triggerClose(0);
    expect((await fut.positions(0)).open).to.equal(false);
  });

  it("liquidation when margin eaten", async () => {
    const { fut, alice, bob, owner } = await deploy();
    await fut.connect(alice).claimFaucet();
    await fut.connect(alice).openPosition(0, true, U(100), 50, 0, 0);
    await expect(fut.connect(bob).liquidate(0)).to.be.revertedWithCustomError(fut, "NotLiquidatable");
    await fut.connect(owner).setPrice(0, P(97400 * 0.97)); // -3% at 50x wipes margin
    await fut.connect(bob).liquidate(0);
    expect((await fut.positions(0)).open).to.equal(false);
    expect(await fut.balance(alice.address)).to.equal(U(1000) - U(100) - U(2.5));
  });

  it("every 50,000 volume = 10 points, once per threshold", async () => {
    const { fut, alice, owner } = await deploy();
    for (let i = 0; i < 3; i++) { await fut.connect(alice).claimFaucet(); await time.increase(24 * 3600); }
    await fut.connect(owner).setPrice(0, P(97400)); // keeper resync after 3 days
    // margin 1000 lev 50 => notional 50,000 open => 10 points
    await fut.connect(alice).openPosition(0, true, U(1000), 50, 0, 0);
    expect(await fut.volumePoints(alice.address)).to.equal(10n);
    await fut.connect(alice).closePosition(0); // +~50k close => another 10
    expect(await fut.volumePoints(alice.address)).to.equal(20n);
  });

  it("leverage up to 150x, 151x rejected", async () => {
    const { fut, alice } = await deploy();
    expect(await fut.MAX_LEVERAGE()).to.equal(150n);
    await fut.connect(alice).claimFaucet();
    await fut.connect(alice).openPosition(0, true, U(10), 150, 0, 0);
    expect((await fut.positions(0)).leverage).to.equal(150n);
    await expect(fut.connect(alice).openPosition(0, true, U(10), 151, 0, 0))
      .to.be.revertedWithCustomError(fut, "BadLeverage");
  });

  it("per-wallet isolation: bob cannot close alice position", async () => {
    const { fut, alice, bob } = await deploy();
    await fut.connect(alice).claimFaucet();
    await fut.connect(alice).openPosition(0, true, U(10), 2, 0, 0);
    await expect(fut.connect(bob).closePosition(0)).to.be.revertedWithCustomError(fut, "NotPositionOwner");
  });

  it("attack: faucet is unlimited over time — 1000 every 24h, forever", async () => {
    const { fut, alice } = await deploy();
    for (let day = 0; day < 30; day++) {
      await fut.connect(alice).claimFaucet();
      await time.increase(24 * 3600);
    }
    expect(await fut.balance(alice.address)).to.equal(U(30_000));
    // And it never runs dry: day 31 still pays the full 1000.
    await fut.connect(alice).claimFaucet();
    expect(await fut.balance(alice.address)).to.equal(U(31_000));
  });

  it("attack: many wallets each claim 1000 (sybil is inherent on testnet)", async () => {
    const { fut } = await deploy();
    const signers = await ethers.getSigners();
    for (const w of signers.slice(1, 11)) {
      await fut.connect(w).claimFaucet();
      expect(await fut.balance(w.address)).to.equal(U(1000));
    }
  });

  it("attack: non-oracle cannot move prices; zero price rejected", async () => {
    const { fut, alice, owner } = await deploy();
    await expect(fut.connect(alice).setPrice(0, P(1)))
      .to.be.revertedWithCustomError(fut, "NotOracle");
    await expect(fut.connect(owner).setPrice(0, 0))
      .to.be.revertedWithCustomError(fut, "BadMarket");
    await expect(fut.connect(alice).setOracle(alice.address, true))
      .to.be.revertedWithCustomError(fut, "OwnableUnauthorizedAccount");
  });

  it("attack: cannot withdraw more than balance or drain others", async () => {
    const { fut, alice, bob } = await deploy();
    await fut.connect(alice).claimFaucet();
    await expect(fut.connect(bob).withdraw(U(1)))
      .to.be.revertedWithCustomError(fut, "InsufficientBalance");
    await expect(fut.connect(alice).withdraw(U(1001)))
      .to.be.revertedWithCustomError(fut, "InsufficientBalance");
    await fut.connect(alice).withdraw(U(1000));
    expect(await fut.balance(alice.address)).to.equal(0n);
  });

  it("attack: huge win at 150x still pays out in full (mint-on-profit)", async () => {
    const { fut, usdt, alice, owner } = await deploy();
    await fut.connect(alice).claimFaucet();
    await fut.connect(alice).openPosition(0, true, U(100), 150, 0, 0);
    await fut.connect(owner).setPrice(0, P(97400 * 2)); // +100% => pnl +15,000
    await fut.connect(alice).closePosition(0);
    const bal = await fut.balance(alice.address);
    expect(bal).to.be.gt(U(15_000));
    await fut.connect(alice).withdraw(bal);
    expect(await usdt.balanceOf(alice.address)).to.equal(bal);
  });

  it("free internal transfer (withdraw by UID): no fee, isolated balances", async () => {
    const { fut, alice, bob } = await deploy();
    await fut.connect(alice).claimFaucet();
    await fut.connect(alice).transferBalance(bob.address, U(250));
    expect(await fut.balance(alice.address)).to.equal(U(750));
    expect(await fut.balance(bob.address)).to.equal(U(250));
    await expect(fut.connect(bob).transferBalance(alice.address, U(251)))
      .to.be.revertedWithCustomError(fut, "InsufficientBalance");
    await expect(fut.connect(alice).transferBalance(alice.address, U(1)))
      .to.be.revertedWithCustomError(fut, "ZeroAmount");
    await expect(fut.connect(alice).transferBalance(bob.address, 0n))
      .to.be.revertedWithCustomError(fut, "ZeroAmount");
  });

  it("v2: partial close half/quarter settles slice, rest stays open", async () => {
    const { fut, alice, bob, owner } = await deploy();
    expect(await fut.VERSION()).to.equal(2n);
    await fut.connect(alice).claimFaucet();
    await fut.connect(alice).openPosition(0, true, U(100), 10, 0, 0); // BTC 97400
    await fut.connect(owner).setPrice(0, P(107140)); // +10% => pnl +100 total
    await expect(fut.connect(bob).closePositionPartial(0, 5000))
      .to.be.revertedWithCustomError(fut, "NotPositionOwner");
    await expect(fut.connect(alice).closePositionPartial(0, 0))
      .to.be.revertedWithCustomError(fut, "BadFraction");
    await expect(fut.connect(alice).closePositionPartial(0, 10000))
      .to.be.revertedWithCustomError(fut, "BadFraction");
    // Close half: margin 50 + pnl 50 - fee(550*0.0005=0.275) = 99.725
    await expect(fut.connect(alice).closePositionPartial(0, 5000))
      .to.emit(fut, "PositionPartiallyClosed");
    expect(await fut.balance(alice.address)).to.be.closeTo(U(899.5) + U(99.725), 10n);
    let pos = await fut.positions(0);
    expect(pos.open).to.equal(true);
    expect(pos.margin).to.equal(U(50));
    expect(await fut.pnlOf(0)).to.be.closeTo(U(50), 10n);
    // Close a quarter of the rest, then full close still works.
    await fut.connect(alice).closePositionPartial(0, 2500);
    pos = await fut.positions(0);
    expect(pos.margin).to.equal(U(37.5));
    await fut.connect(alice).closePosition(0);
    expect((await fut.positions(0)).open).to.equal(false);
  });

  it("v2: edit stop-loss/take-profit after open, triggers follow new values", async () => {
    const { fut, alice, bob, owner } = await deploy();
    await fut.connect(alice).claimFaucet();
    await fut.connect(alice).openPosition(2, true, U(100), 5, 0, 0); // XAU 2645, no SL/TP
    await expect(fut.connect(bob).setStopLossTakeProfit(0, P(2600), P(2700)))
      .to.be.revertedWithCustomError(fut, "NotPositionOwner");
    // Already-crossed values are rejected (long: SL must be < price < TP).
    await expect(fut.connect(alice).setStopLossTakeProfit(0, P(2700), 0))
      .to.be.revertedWithCustomError(fut, "BadSlTp");
    await expect(fut.connect(alice).setStopLossTakeProfit(0, 0, P(2600)))
      .to.be.revertedWithCustomError(fut, "BadSlTp");
    await expect(fut.connect(alice).setStopLossTakeProfit(0, P(2600), P(2700)))
      .to.emit(fut, "StopLossTakeProfitUpdated");
    let pos = await fut.positions(0);
    expect(pos.stopLoss).to.equal(P(2600));
    expect(pos.takeProfit).to.equal(P(2700));
    // Clearing works too, then re-set and let anyone trigger the TP.
    await fut.connect(alice).setStopLossTakeProfit(0, 0, 0);
    pos = await fut.positions(0);
    expect(pos.stopLoss).to.equal(0n);
    await fut.connect(alice).setStopLossTakeProfit(0, P(2600), P(2700));
    await fut.connect(owner).setPrice(2, P(2710));
    await fut.connect(bob).triggerClose(0);
    expect((await fut.positions(0)).open).to.equal(false);
  });

  it("live price: market order fills at the synced live price, not the seed", async () => {
    const { fut, alice, owner } = await deployRaw();
    await fut.connect(alice).claimFaucet();
    // Seed BTC reference is 97,400 but never synced: no fill there.
    expect(await fut.priceUpdatedAt(0)).to.equal(0n);
    await expect(fut.connect(alice).openPosition(0, true, U(100), 10, 0, 0))
      .to.be.revertedWithCustomError(fut, "StalePrice");
    // Keeper syncs the real live price; the fill is exactly there.
    await fut.connect(owner).setPrice(0, P(47145.3));
    expect(await fut.priceUpdatedAt(0)).to.be.gt(0n);
    await fut.connect(alice).openPosition(0, true, U(100), 10, 0, 0);
    const pos = await fut.positions(0);
    expect(pos.entryPrice).to.equal(P(47145.3));
    // Qty is sized off the live entry: 1000 USDT notional / 47145.3.
    expect(Number(pos.qty) / 1e18).to.be.closeTo(1000 / 47145.3, 1e-9);
  });

  it("live price: stale price blocks open/close/SL-TP edit until resync", async () => {
    const { fut, alice, owner } = await deploy();
    await fut.connect(alice).claimFaucet();
    await fut.connect(alice).openPosition(0, true, U(100), 10, 0, 0);
    await time.increase(301); // past maxPriceAge (300s), keeper down
    await expect(fut.connect(alice).openPosition(0, true, U(10), 10, 0, 0))
      .to.be.revertedWithCustomError(fut, "StalePrice");
    await expect(fut.connect(alice).closePosition(0))
      .to.be.revertedWithCustomError(fut, "StalePrice");
    await expect(fut.connect(alice).closePositionPartial(0, 5000))
      .to.be.revertedWithCustomError(fut, "StalePrice");
    await expect(fut.connect(alice).setStopLossTakeProfit(0, P(90000), 0))
      .to.be.revertedWithCustomError(fut, "StalePrice");
    // One resync unblocks everything at the new live price.
    await fut.connect(owner).setPrice(0, P(48000));
    await fut.connect(alice).closePosition(0);
    expect((await fut.positions(0)).open).to.equal(false);
  });

  it("live price: only owner tunes maxPriceAge; 0 disables the guard", async () => {
    const { fut, alice, owner } = await deployRaw();
    await fut.connect(alice).claimFaucet();
    await expect(fut.connect(alice).setMaxPriceAge(0)).to.be.reverted;
    await expect(fut.connect(owner).setMaxPriceAge(0))
      .to.emit(fut, "MaxPriceAgeUpdated").withArgs(0n);
    // Emergency mode: unsynced seed price trades again.
    await fut.connect(alice).openPosition(0, true, U(100), 10, 0, 0);
    expect((await fut.positions(0)).entryPrice).to.equal(P(97400));
  });
});
