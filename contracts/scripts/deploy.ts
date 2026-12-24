import { ethers, network } from "hardhat";
import * as fs from "fs";
import * as path from "path";

/**
 * Deploy the LuminaSouls DEX (Robinhood Chain testnet): AMM + points/staking/
 * check-in rewards + launchpad (token factory, presales, LP locker) +
 * moderation (warn/ban/flag), confiscation escrow (appeal flow) and
 * soulbound achievement badges (seeded with the "First Day" badge).
 *
 * Networks:
 *  - robinhoodTestnet (chainId 46630): the only live network allowed. RPC
 *    URL and deployer key come from ROBINHOOD_RPC_URL / DEPLOYER_PRIVATE_KEY
 *    env vars. Official RPC https://rpc.testnet.chain.robinhood.com,
 *    explorer https://explorer.testnet.chain.robinhood.com, gas faucet
 *    https://faucet.testnet.chain.robinhood.com.
 *  - hardhat / localhost (chainId 31337): local smoke test only.
 * Any other chainId is refused.
 *
 * Initial SOUL price: 1 testnet ETH (1:1). Reference prices: 1 ETH = 3,000
 * tUSDC, so 1 SOUL = 3,000 tUSDC/tUSDT/tDAI = 0.03 tWBTC (tWBTC ref
 * 100,000) = 150 tLINK (tLINK ref 20). Default seeds fit a 0.2 testnet ETH
 * deployer: only 0.1 ETH goes into pools (SOUL/WETH 0.08 SOUL + 0.08 ETH,
 * WETH/tUSDC 0.02 ETH + 60 tUSDC), the rest covers deployment gas. WETH
 * pool depth is therefore tiny and ETH trades will have very large price
 * impact until more liquidity is added — see contracts README.
 *
 * SOUL supply is 1,000,000: 100,000 staking rewards, 50,000 faucet,
 * ~40.16 initial liquidity, remainder owner reserve.
 *
 * Project deployer/owner/feeTo (public address):
 * 0x42633262a611ca54ef0c1b984fe822cb9a3af38c
 *
 * All seed/faucet amounts are env-configurable (human units); see
 * .env.example.
 */

const ROBINHOOD_CHAIN_ID = 46630n;
const EXPECTED_DEPLOYER = "0x42633262a611ca54ef0c1b984fe822cb9a3af38c";
const LOCAL_CHAIN_ID = 31337n;

function envAmount(name: string, fallback: string): string {
  const v = process.env[name];
  return v && v.trim() !== "" ? v.trim() : fallback;
}

async function main() {
  const [deployer] = await ethers.getSigners();
  if (!deployer) {
    throw new Error(
      "No deployer account. For Robinhood Chain testnet set ROBINHOOD_RPC_URL and DEPLOYER_PRIVATE_KEY in .env (see .env.example), or use the browser deploy page deploy-robinhood/."
    );
  }
  const { chainId } = await ethers.provider.getNetwork();
  const isRobinhood = chainId === ROBINHOOD_CHAIN_ID;
  const isLocal = chainId === LOCAL_CHAIN_ID && (network.name === "hardhat" || network.name === "localhost");
  if (!isRobinhood && !isLocal) {
    throw new Error(
      `Refusing to deploy: chainId ${chainId} on network "${network.name}". ` +
        `Only Robinhood Chain testnet (${ROBINHOOD_CHAIN_ID}) or a local Hardhat network (${LOCAL_CHAIN_ID}) are allowed.`
    );
  }
  if (network.name === "robinhoodTestnet" && !isRobinhood) {
    throw new Error(`Refusing to deploy: --network robinhoodTestnet but RPC reports chainId ${chainId}, expected ${ROBINHOOD_CHAIN_ID}.`);
  }
  if (isRobinhood && deployer.address.toLowerCase() !== EXPECTED_DEPLOYER.toLowerCase()) {
    throw new Error(`Refusing to deploy: deployer ${deployer.address} is not the project owner wallet ${EXPECTED_DEPLOYER}.`);
  }
  const deploymentBlock = await ethers.provider.getBlockNumber();

  // --- Seed liquidity defaults (human units, env-configurable) ---------------
  const seed = {
    soulWethSoul: ethers.parseEther(envAmount("SEED_SOUL_WETH_SOUL", "0.08")),
    soulWethEth: ethers.parseEther(envAmount("SEED_SOUL_WETH_ETH", "0.08")),
    wethUsdcEth: ethers.parseEther(envAmount("SEED_WETH_USDC_ETH", "0.02")),
    wethUsdcUsdc: ethers.parseUnits(envAmount("SEED_WETH_USDC_USDC", "60"), 6),
    soulUsdcSoul: ethers.parseEther(envAmount("SEED_SOUL_USDC_SOUL", "10")),
    soulUsdcUsdc: ethers.parseUnits(envAmount("SEED_SOUL_USDC_USDC", "30000"), 6),
    soulUsdtSoul: ethers.parseEther(envAmount("SEED_SOUL_USDT_SOUL", "10")),
    soulUsdtUsdt: ethers.parseUnits(envAmount("SEED_SOUL_USDT_USDT", "30000"), 6),
    usdcUsdtUsdc: ethers.parseUnits(envAmount("SEED_USDC_USDT_USDC", "10000"), 6),
    usdcUsdtUsdt: ethers.parseUnits(envAmount("SEED_USDC_USDT_USDT", "10000"), 6),
    soulWbtcSoul: ethers.parseEther(envAmount("SEED_SOUL_WBTC_SOUL", "10")),
    soulWbtcWbtc: ethers.parseUnits(envAmount("SEED_SOUL_WBTC_WBTC", "0.3"), 8),
    soulLinkSoul: ethers.parseEther(envAmount("SEED_SOUL_LINK_SOUL", "10")),
    soulLinkLink: ethers.parseEther(envAmount("SEED_SOUL_LINK_LINK", "1500")),
  };

  // --- Faucet defaults ---------------------------------------------------------
  const faucetClaim = {
    soul: ethers.parseEther(envAmount("FAUCET_SOUL_AMOUNT", "0.01")),
    usdc: ethers.parseUnits(envAmount("FAUCET_USDC_AMOUNT", "0"), 6),
    usdt: ethers.parseUnits(envAmount("FAUCET_USDT_AMOUNT", "1000"), 6),
    dai: ethers.parseEther(envAmount("FAUCET_DAI_AMOUNT", "1000")),
    wbtc: ethers.parseUnits(envAmount("FAUCET_WBTC_AMOUNT", "0.01"), 8),
    link: ethers.parseEther(envAmount("FAUCET_LINK_AMOUNT", "50")),
  };
  const faucetFund = {
    soul: ethers.parseEther(envAmount("FAUCET_FUND_SOUL", "50000")),
    usdc: ethers.parseUnits(envAmount("FAUCET_FUND_USDC", "1000000"), 6),
    usdt: ethers.parseUnits(envAmount("FAUCET_FUND_USDT", "1000000"), 6),
    dai: ethers.parseEther(envAmount("FAUCET_FUND_DAI", "1000000")),
    wbtc: ethers.parseUnits(envAmount("FAUCET_FUND_WBTC", "10"), 8),
    link: ethers.parseEther(envAmount("FAUCET_FUND_LINK", "50000")),
  };
  const faucetCooldown = BigInt(envAmount("FAUCET_COOLDOWN_SECONDS", "86400"));
  const stakingRewardsFund = ethers.parseEther(envAmount("STAKING_REWARDS_FUND_SOUL", "100000"));

  const balance = await ethers.provider.getBalance(deployer.address);
  console.log(`Network:   ${network.name} (chainId ${chainId}), deploymentBlock ${deploymentBlock}`);
  console.log(`Deployer:  ${deployer.address}`);
  console.log(`Balance:   ${ethers.formatEther(balance)} ETH`);
  const ethNeeded = seed.soulWethEth + seed.wethUsdcEth;
  if (balance < ethNeeded) {
    throw new Error(
      `Deployer balance ${ethers.formatEther(balance)} ETH is below the ${ethers.formatEther(ethNeeded)} ETH ` +
        `needed just for seed liquidity (plus gas). Fund the deployer from https://faucet.testnet.chain.robinhood.com or lower the ETH seeds.`
    );
  }

  // --- Deploy tokens -----------------------------------------------------------
  const weth = await ethers.deployContract("WETH");
  await weth.waitForDeployment();
  const soul = await ethers.deployContract("SoulToken", [deployer.address]);
  await soul.waitForDeployment();
  const usdc = await ethers.deployContract("TestUSDC", [deployer.address]);
  await usdc.waitForDeployment();
  const usdt = await ethers.deployContract("TestToken", [
    "Test Tether USD",
    "tUSDT",
    6,
    ethers.parseUnits("100000000", 6),
    deployer.address,
  ]);
  await usdt.waitForDeployment();
  const dai = await ethers.deployContract("TestToken", [
    "Test Dai",
    "tDAI",
    18,
    ethers.parseEther("100000000"),
    deployer.address,
  ]);
  await dai.waitForDeployment();
  const wbtc = await ethers.deployContract("TestToken", [
    "Test Wrapped Bitcoin",
    "tWBTC",
    8,
    ethers.parseUnits("21000000", 8),
    deployer.address,
  ]);
  await wbtc.waitForDeployment();
  const link = await ethers.deployContract("TestToken", [
    "Test Chainlink",
    "tLINK",
    18,
    ethers.parseEther("100000000"),
    deployer.address,
  ]);
  await link.waitForDeployment();

  // --- Deploy core + rewards + launchpad ---------------------------------------
  // feeToSetter = deployer for the MVP; move to a multisig before mainnet.
  const factory = await ethers.deployContract("LuminaFactory", [deployer.address]);
  await factory.waitForDeployment();
  const router = await ethers.deployContract("LuminaRouter", [await factory.getAddress(), await weth.getAddress()]);
  await router.waitForDeployment();
  const points = await ethers.deployContract("LuminaPoints", [deployer.address]);
  await points.waitForDeployment();
  const staking = await ethers.deployContract("LuminaStaking", [
    await soul.getAddress(),
    await points.getAddress(),
    deployer.address,
  ]);
  await staking.waitForDeployment();
  const checkIn = await ethers.deployContract("DailyCheckIn", [await points.getAddress(), deployer.address]);
  await checkIn.waitForDeployment();
  const faucet = await ethers.deployContract("Faucet", [
    deployer.address,
    await soul.getAddress(),
    await usdc.getAddress(),
    faucetClaim.soul,
    faucetClaim.usdc,
    faucetCooldown,
  ]);
  await faucet.waitForDeployment();
  const tokenFactory = await ethers.deployContract("TokenFactory", [deployer.address, deployer.address]);
  await tokenFactory.waitForDeployment();
  const lpLocker = await ethers.deployContract("LpLocker");
  await lpLocker.waitForDeployment();
  const launchpad = await ethers.deployContract("Launchpad", [
    await factory.getAddress(),
    await router.getAddress(),
    await weth.getAddress(),
    await lpLocker.getAddress(),
    deployer.address,
    deployer.address,
  ]);
  await launchpad.waitForDeployment();
  const moderation = await ethers.deployContract("Moderation", [deployer.address]);
  await moderation.waitForDeployment();
  const escrow = await ethers.deployContract("ConfiscationEscrow", [
    deployer.address, // owner
    deployer.address, // feeTo (project wallet, receives released assets)
    await points.getAddress(),
    await moderation.getAddress(),
    await soul.getAddress(),
  ]);
  await escrow.waitForDeployment();
  const badges = await ethers.deployContract("LuminaBadges", [deployer.address, deployer.address]);
  await badges.waitForDeployment();
  // FaucetV2: 0.01 SOUL only, every 24h (funded below with 100,000 SOUL).
  const faucetV2 = await ethers.deployContract("FaucetV2", [deployer.address, faucetCooldown]);
  await faucetV2.waitForDeployment();
  // Futures: fUSDT (mint-on-profit) + LuminaFutures (20 markets, 150x,
  // 1000 USDT/day faucet, volume points every 50,000 = 10 points).
  const fusdt = await ethers.deployContract("MintableTestToken", [
    "Futures USDT",
    "fUSDT",
    6,
    0,
    deployer.address,
  ]);
  await fusdt.waitForDeployment();
  const futures = await ethers.deployContract("LuminaFutures", [
    await fusdt.getAddress(),
    deployer.address,
  ]);
  await futures.waitForDeployment();

  const addr = {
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
    tokenFactory: await tokenFactory.getAddress(),
    lpLocker: await lpLocker.getAddress(),
    launchpad: await launchpad.getAddress(),
    moderation: await moderation.getAddress(),
    escrow: await escrow.getAddress(),
    badges: await badges.getAddress(),
    faucetV2: await faucetV2.getAddress(),
    fusdt: await fusdt.getAddress(),
    futures: await futures.getAddress(),
  };
  for (const [name, address] of Object.entries(addr)) {
    console.log(`${name.padEnd(12)} ${address}`);
  }

  // --- Wiring ------------------------------------------------------------------
  // Trading fee (router default 2.5%) is collected in SOUL to the
  // deployer/project wallet; traders must hold SOUL to trade.
  await (await factory.setFeeTo(deployer.address)).wait();
  await (await router.setSoulToken(addr.soul)).wait();
  // Points: router reports trade volume; staking + check-in mint points.
  await (await points.setReporter(addr.router, true)).wait();
  await (await points.setMinter(addr.staking, true)).wait();
  await (await points.setMinter(addr.checkIn, true)).wait();
  await (await router.setPointsConfig(addr.points, addr.usdc)).wait();
  console.log("Wired: feeTo=deployer, router=points reporter, staking+checkIn=points minters");

  // Moderation enforcement everywhere + confiscation escrow.
  // Banned users cannot swap/add liquidity/stake/claim/contribute/claim
  // presale/create tokens/claim faucet/check in/redeem codes; exit paths
  // (removeLiquidity, matured unstake principal, presale refund, appeal)
  // stay open. Points+Faucet auto-flag abuse; escrow may unban on an
  // approved appeal; points/staking/launchpad are authorized seizors.
  for (const c of [router, points, staking, checkIn, faucet, tokenFactory, launchpad]) {
    await (await c.setModeration(addr.moderation)).wait();
  }
  for (const c of [points, staking, launchpad]) {
    await (await c.setEscrow(addr.escrow)).wait();
    await (await escrow.setSeizor(await c.getAddress(), true)).wait();
  }
  await (await moderation.setFlagger(addr.points, true)).wait();
  await (await moderation.setFlagger(addr.faucet, true)).wait();
  await (await moderation.setUnbanner(addr.escrow, true)).wait();
  console.log("Wired: moderation on router/points/staking/checkIn/faucet/tokenFactory/launchpad,");
  console.log("       escrow seizors=points/staking/launchpad, flaggers=points/faucet, unbanner=escrow");

  // Badges: wire eligibility sources + moderation + claim-price recipient
  // (feeTo = deployer/project wallet), then seed badge #1 "First Day".
  // ConditionType 7 = FirstCheckIn; claim price 0.001 ETH to feeTo;
  // unlimited supply, open window, active. Image URI is admin-editable
  // via updateBadge once the asset is published.
  await (
    await badges.setConfig(addr.points, addr.checkIn, addr.staking, addr.launchpad, addr.moderation, deployer.address)
  ).wait();
  await (
    await badges.createBadge(
      "First Day / اليوم الأول",
      "Checked in for the first time on LuminaSouls DEX. / أول تسجيل دخول يومي في منصة LuminaSouls.",
      "https://luminasouls.xyz/badges/first-day.webp",
      ethers.ZeroHash,
      7, // ConditionType.FirstCheckIn
      1,
      ethers.parseEther("0.001"),
      0, // unlimited supply
      0, // claim window open from now
      0, // no claim end
      true
    )
  ).wait();
  const firstDayBadgeId = Number(await badges.badgeCount());
  console.log(`Wired: badges config (points/checkIn/staking/launchpad/moderation, feeTo=deployer),`);
  console.log(`       seeded badge #${firstDayBadgeId} "First Day / اليوم الأول" (FirstCheckIn, 0.001 ETH claim)`);

  // Faucet multi-token configuration.
  await (await faucet.setTokenAmount(addr.usdt, faucetClaim.usdt)).wait();
  await (await faucet.setTokenAmount(addr.dai, faucetClaim.dai)).wait();
  await (await faucet.setTokenAmount(addr.wbtc, faucetClaim.wbtc)).wait();
  await (await faucet.setTokenAmount(addr.link, faucetClaim.link)).wait();
  // FaucetV2 gives 0.01 SOUL only; futures mints fUSDT profits/faucet and
  // forwards volume points to the points contract as an approved minter.
  await (await faucetV2.setToken(addr.soul, ethers.parseEther("0.01"), false)).wait();
  await (await fusdt.setMinter(addr.futures, true)).wait();
  await (await futures.setPointsContract(addr.points)).wait();
  await (await points.setMinter(addr.futures, true)).wait();
  console.log("Wired: faucetV2=0.01 SOUL/24h, futures=fUSDT minter + points minter");

  // --- Create pairs --------------------------------------------------------------
  const pairDefs: Array<[string, string, string]> = [
    ["SOUL/WETH", addr.soul, addr.weth],
    ["SOUL/tUSDC", addr.soul, addr.usdc],
    ["SOUL/tUSDT", addr.soul, addr.usdt],
    ["tUSDC/tUSDT", addr.usdc, addr.usdt],
    ["WETH/tUSDC", addr.weth, addr.usdc],
    ["SOUL/tWBTC", addr.soul, addr.wbtc],
    ["SOUL/tLINK", addr.soul, addr.link],
  ];
  const pairs: Record<string, string> = {};
  for (const [label, a, b] of pairDefs) {
    await (await factory.createPair(a, b)).wait();
    pairs[label] = await factory.getPair(a, b);
    console.log(`Pair ${label}: ${pairs[label]}`);
  }

  // --- Seed liquidity via the router ---------------------------------------------
  const deadline = Math.floor(Date.now() / 1000) + 3600;
  const soulSeedTotal =
    seed.soulWethSoul + seed.soulUsdcSoul + seed.soulUsdtSoul + seed.soulWbtcSoul + seed.soulLinkSoul;
  await (await soul.approve(addr.router, soulSeedTotal)).wait();
  await (await usdc.approve(addr.router, seed.wethUsdcUsdc + seed.soulUsdcUsdc + seed.usdcUsdtUsdc)).wait();
  await (await usdt.approve(addr.router, seed.soulUsdtUsdt + seed.usdcUsdtUsdt)).wait();
  await (await wbtc.approve(addr.router, seed.soulWbtcWbtc)).wait();
  await (await link.approve(addr.router, seed.soulLinkLink)).wait();

  await (
    await router.addLiquidityETH(addr.soul, seed.soulWethSoul, 0, 0, deployer.address, deadline, {
      value: seed.soulWethEth,
    })
  ).wait();
  console.log(
    `Seeded SOUL/WETH with ${ethers.formatEther(seed.soulWethSoul)} SOUL + ${ethers.formatEther(seed.soulWethEth)} ETH`
  );
  await (
    await router.addLiquidityETH(addr.usdc, seed.wethUsdcUsdc, 0, 0, deployer.address, deadline, {
      value: seed.wethUsdcEth,
    })
  ).wait();
  console.log(
    `Seeded WETH/tUSDC with ${ethers.formatEther(seed.wethUsdcEth)} ETH + ${ethers.formatUnits(seed.wethUsdcUsdc, 6)} tUSDC`
  );
  await (
    await router.addLiquidity(addr.soul, addr.usdc, seed.soulUsdcSoul, seed.soulUsdcUsdc, 0, 0, deployer.address, deadline)
  ).wait();
  console.log(
    `Seeded SOUL/tUSDC with ${ethers.formatEther(seed.soulUsdcSoul)} SOUL + ${ethers.formatUnits(seed.soulUsdcUsdc, 6)} tUSDC`
  );
  await (
    await router.addLiquidity(addr.soul, addr.usdt, seed.soulUsdtSoul, seed.soulUsdtUsdt, 0, 0, deployer.address, deadline)
  ).wait();
  console.log(
    `Seeded SOUL/tUSDT with ${ethers.formatEther(seed.soulUsdtSoul)} SOUL + ${ethers.formatUnits(seed.soulUsdtUsdt, 6)} tUSDT`
  );
  await (
    await router.addLiquidity(addr.usdc, addr.usdt, seed.usdcUsdtUsdc, seed.usdcUsdtUsdt, 0, 0, deployer.address, deadline)
  ).wait();
  console.log(
    `Seeded tUSDC/tUSDT with ${ethers.formatUnits(seed.usdcUsdtUsdc, 6)} tUSDC + ${ethers.formatUnits(seed.usdcUsdtUsdt, 6)} tUSDT`
  );
  await (
    await router.addLiquidity(addr.soul, addr.wbtc, seed.soulWbtcSoul, seed.soulWbtcWbtc, 0, 0, deployer.address, deadline)
  ).wait();
  console.log(
    `Seeded SOUL/tWBTC with ${ethers.formatEther(seed.soulWbtcSoul)} SOUL + ${ethers.formatUnits(seed.soulWbtcWbtc, 8)} tWBTC`
  );
  await (
    await router.addLiquidity(addr.soul, addr.link, seed.soulLinkSoul, seed.soulLinkLink, 0, 0, deployer.address, deadline)
  ).wait();
  console.log(
    `Seeded SOUL/tLINK with ${ethers.formatEther(seed.soulLinkSoul)} SOUL + ${ethers.formatEther(seed.soulLinkLink)} tLINK`
  );

  // --- Fund faucet + staking rewards ---------------------------------------------
  await (await soul.transfer(addr.faucet, faucetFund.soul)).wait();
  await (await usdc.transfer(addr.faucet, faucetFund.usdc)).wait();
  await (await usdt.transfer(addr.faucet, faucetFund.usdt)).wait();
  await (await dai.transfer(addr.faucet, faucetFund.dai)).wait();
  await (await wbtc.transfer(addr.faucet, faucetFund.wbtc)).wait();
  await (await link.transfer(addr.faucet, faucetFund.link)).wait();
  console.log(
    `Funded faucet: ${ethers.formatEther(faucetFund.soul)} SOUL, ${ethers.formatUnits(faucetFund.usdc, 6)} tUSDC, ` +
      `${ethers.formatUnits(faucetFund.usdt, 6)} tUSDT, ${ethers.formatEther(faucetFund.dai)} tDAI, ` +
      `${ethers.formatUnits(faucetFund.wbtc, 8)} tWBTC, ${ethers.formatEther(faucetFund.link)} tLINK`
  );

  await (await soul.transfer(addr.faucetV2, ethers.parseEther(envAmount("FAUCET_V2_FUND_SOUL", "100000")))).wait();
  console.log("Funded faucetV2 with 100,000 SOUL (0.01 SOUL per claim, 24h cooldown)");

  await (await soul.approve(addr.staking, stakingRewardsFund)).wait();
  await (await staking.fundRewards(stakingRewardsFund)).wait();
  console.log(`Funded staking rewards pool with ${ethers.formatEther(stakingRewardsFund)} SOUL`);

  // --- Record deployment -----------------------------------------------------------
  const deployment = {
    network: network.name,
    chainId: Number(chainId),
    deployer: deployer.address,
    deploymentBlock,
    timestamp: new Date().toISOString(),
    contracts: {
      WETH: addr.weth,
      SoulToken: addr.soul,
      TestUSDC: addr.usdc,
      TestUSDT: addr.usdt,
      TestDAI: addr.dai,
      TestWBTC: addr.wbtc,
      TestLINK: addr.link,
      LuminaFactory: addr.factory,
      LuminaRouter: addr.router,
      Faucet: addr.faucet,
      LuminaPoints: addr.points,
      LuminaStaking: addr.staking,
      DailyCheckIn: addr.checkIn,
      TokenFactory: addr.tokenFactory,
      LpLocker: addr.lpLocker,
      Launchpad: addr.launchpad,
      Moderation: addr.moderation,
      ConfiscationEscrow: addr.escrow,
      LuminaBadges: addr.badges,
      FaucetV2: addr.faucetV2,
      FuturesUSDT: addr.fusdt,
      LuminaFutures: addr.futures,
    },
    pairs,
    feeTo: deployer.address,
    feeBps: Number(await router.feeBps()),
    seed: {
      "SOUL/WETH": `${ethers.formatEther(seed.soulWethSoul)} SOUL + ${ethers.formatEther(seed.soulWethEth)} ETH`,
      "WETH/tUSDC": `${ethers.formatEther(seed.wethUsdcEth)} ETH + ${ethers.formatUnits(seed.wethUsdcUsdc, 6)} tUSDC`,
      "SOUL/tUSDC": `${ethers.formatEther(seed.soulUsdcSoul)} SOUL + ${ethers.formatUnits(seed.soulUsdcUsdc, 6)} tUSDC`,
      "SOUL/tUSDT": `${ethers.formatEther(seed.soulUsdtSoul)} SOUL + ${ethers.formatUnits(seed.soulUsdtUsdt, 6)} tUSDT`,
      "tUSDC/tUSDT": `${ethers.formatUnits(seed.usdcUsdtUsdc, 6)} tUSDC + ${ethers.formatUnits(seed.usdcUsdtUsdt, 6)} tUSDT`,
      "SOUL/tWBTC": `${ethers.formatEther(seed.soulWbtcSoul)} SOUL + ${ethers.formatUnits(seed.soulWbtcWbtc, 8)} tWBTC`,
      "SOUL/tLINK": `${ethers.formatEther(seed.soulLinkSoul)} SOUL + ${ethers.formatEther(seed.soulLinkLink)} tLINK`,
    },
    faucet: {
      claim: {
        SOUL: ethers.formatEther(faucetClaim.soul),
        tUSDC: ethers.formatUnits(faucetClaim.usdc, 6),
        tUSDT: ethers.formatUnits(faucetClaim.usdt, 6),
        tDAI: ethers.formatEther(faucetClaim.dai),
        tWBTC: ethers.formatUnits(faucetClaim.wbtc, 8),
        tLINK: ethers.formatEther(faucetClaim.link),
      },
      cooldownSeconds: Number(faucetCooldown),
      funded: {
        SOUL: ethers.formatEther(faucetFund.soul),
        tUSDC: ethers.formatUnits(faucetFund.usdc, 6),
        tUSDT: ethers.formatUnits(faucetFund.usdt, 6),
        tDAI: ethers.formatEther(faucetFund.dai),
        tWBTC: ethers.formatUnits(faucetFund.wbtc, 8),
        tLINK: ethers.formatEther(faucetFund.link),
      },
    },
    staking: {
      rewardsFundedSoul: ethers.formatEther(stakingRewardsFund),
    },
    launchpad: {
      tokenCreationFeeEth: ethers.formatEther(await tokenFactory.creationFee()),
      presaleProjectFeeBps: Number(await launchpad.projectFeeBps()),
    },
    badges: {
      firstDayBadgeId,
      firstDayClaimPriceEth: "0.001",
      firstDayImageURI: "https://luminasouls.xyz/badges/first-day.webp",
    },
    moderation: {
      autoBanEnabled: await moderation.autoBanEnabled(),
      escrowAppealWindowSeconds: Number(await escrow.appealWindow()),
      escrowGracePeriodSeconds: Number(await escrow.gracePeriod()),
    },
  };
  const outDir = path.join(__dirname, "..", "deployments");
  fs.mkdirSync(outDir, { recursive: true });
  const outFile = path.join(outDir, isRobinhood ? "robinhoodTestnet.json" : "local.json");
  fs.writeFileSync(outFile, JSON.stringify(deployment, null, 2) + "\n");
  console.log(`\nDeployment written to ${outFile}`);
  console.log(JSON.stringify(deployment, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
