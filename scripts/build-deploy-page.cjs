#!/usr/bin/env node
/**
 * Builds deploy/index.html — a single self-contained contract-deployment page
 * for the LuminaSouls DEX (Ethereum Sepolia testnet only).
 *
 * The page embeds the compiled bytecode of every contract plus precomputed
 * function selectors, and talks to the wallet through raw EIP-1193
 * (window.ethereum) JSON-RPC with hand-rolled ABI encoding. No CDN, no
 * external libraries, no private keys / seed phrases ever.
 *
 * Usage (from repo root, after `cd contracts && npx hardhat compile`):
 *   node scripts/build-deploy-page.cjs
 * Writes deploy/index.html and ~/workspace/lsaix-dex-release/deploy.html
 * (the second only if that folder exists).
 */
const fs = require("fs");
const path = require("path");

const repo = path.join(__dirname, "..");
const artifactsDir = path.join(repo, "contracts", "artifacts", "contracts");

// Contract name -> artifact path (relative to artifacts/contracts)
const CONTRACTS = {
  WETH: "tokens/WETH.sol/WETH.json",
  SoulToken: "tokens/SoulToken.sol/SoulToken.json",
  TestUSDC: "tokens/TestUSDC.sol/TestUSDC.json",
  TestToken: "tokens/TestToken.sol/TestToken.json",
  LuminaFactory: "LuminaFactory.sol/LuminaFactory.json",
  LuminaRouter: "LuminaRouter.sol/LuminaRouter.json",
  LuminaPoints: "LuminaPoints.sol/LuminaPoints.json",
  LuminaStaking: "LuminaStaking.sol/LuminaStaking.json",
  DailyCheckIn: "DailyCheckIn.sol/DailyCheckIn.json",
  Faucet: "Faucet.sol/Faucet.json",
  TokenFactory: "TokenFactory.sol/TokenFactory.json",
  LpLocker: "LpLocker.sol/LpLocker.json",
  Launchpad: "Launchpad.sol/Launchpad.json",
  Moderation: "Moderation.sol/Moderation.json",
  ConfiscationEscrow: "ConfiscationEscrow.sol/ConfiscationEscrow.json",
  LuminaBadges: "LuminaBadges.sol/LuminaBadges.json",
};

// Function signatures used by the page; selectors are computed here so the
// page itself needs no keccak implementation.
const SIGNATURES = [
  "setFeeTo(address)",
  "setSoulToken(address)",
  "setReporter(address,bool)",
  "setMinter(address,bool)",
  "setPointsConfig(address,address)",
  "setModeration(address)",
  "setEscrow(address)",
  "setSeizor(address,bool)",
  "setFlagger(address,bool)",
  "setUnbanner(address,bool)",
  "setConfig(address,address,address,address,address,address)",
  "createBadge(string,string,string,bytes32,uint8,uint256,uint256,uint256,uint256,uint256,bool)",
  "setTokenAmount(address,uint256)",
  "createPair(address,address)",
  "getPair(address,address)",
  "approve(address,uint256)",
  "transfer(address,uint256)",
  "addLiquidity(address,address,uint256,uint256,uint256,uint256,address,uint256)",
  "addLiquidityETH(address,uint256,uint256,uint256,address,uint256)",
  "fundRewards(uint256)",
  "feeBps()",
  "badgeCount()",
  "creationFee()",
  "projectFeeBps()",
  "autoBanEnabled()",
  "appealWindow()",
  "gracePeriod()",
];

function loadEthers() {
  try {
    return require(path.join(repo, "contracts", "node_modules", "ethers"));
  } catch (e) {
    console.error("ethers not found in contracts/node_modules — run `cd contracts && npm install` first.");
    process.exit(1);
  }
}

function main() {
  const ethers = loadEthers();
  const bytecode = {};
  for (const [name, rel] of Object.entries(CONTRACTS)) {
    const p = path.join(artifactsDir, rel);
    if (!fs.existsSync(p)) {
      console.error(`Missing artifact ${p} — run \`cd contracts && npx hardhat compile\` first.`);
      process.exit(1);
    }
    const art = JSON.parse(fs.readFileSync(p, "utf8"));
    if (!art.bytecode || art.bytecode.length < 10) {
      console.error(`Artifact ${name} has no bytecode.`);
      process.exit(1);
    }
    bytecode[name] = art.bytecode;
  }
  const selectors = {};
  for (const sig of SIGNATURES) selectors[sig] = ethers.id(sig).slice(0, 10);

  const template = fs.readFileSync(path.join(__dirname, "deploy-page-template.html"), "utf8");
  const html = template
    .replace("/*__BYTECODE__*/{}", JSON.stringify(bytecode))
    .replace("/*__SELECTORS__*/{}", JSON.stringify(selectors));
  if (html.includes("__BYTECODE__") || html.includes("__SELECTORS__")) {
    console.error("Template placeholders were not replaced.");
    process.exit(1);
  }

  const outDir = path.join(repo, "deploy");
  fs.mkdirSync(outDir, { recursive: true });
  const out = path.join(outDir, "index.html");
  fs.writeFileSync(out, html);
  console.log(`Wrote ${out} (${(html.length / 1024).toFixed(0)} KB)`);

  const releaseDir = path.join(process.env.HOME, "workspace", "lsaix-dex-release");
  if (fs.existsSync(releaseDir)) {
    const copy = path.join(releaseDir, "deploy.html");
    fs.writeFileSync(copy, html);
    console.log(`Wrote ${copy}`);
  }
}

main();
