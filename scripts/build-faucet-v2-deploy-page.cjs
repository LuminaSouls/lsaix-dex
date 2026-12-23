#!/usr/bin/env node
/**
 * Builds deploy/faucet-v2.html — self-contained FaucetV2 deployment page
 * (Ethereum Sepolia testnet only, raw EIP-1193, no CDN, no private keys).
 *
 * Usage (from repo root, after `cd contracts && npx hardhat compile`):
 *   node scripts/build-faucet-v2-deploy-page.cjs
 */
const fs = require("fs");
const path = require("path");

const repo = path.join(__dirname, "..");
const artifactsDir = path.join(repo, "contracts", "artifacts", "contracts");
const CONTRACTS = {
  FaucetV2: "FaucetV2.sol/FaucetV2.json",
};
const SIGNATURES = [
  "setToken(address,uint256,bool)",
  "transfer(address,uint256)",
  "setModeration(address)",
];

function main() {
  let ethers;
  try {
    ethers = require(path.join(repo, "contracts", "node_modules", "ethers"));
  } catch (e) {
    console.error("ethers not found in contracts/node_modules — run `cd contracts && npm install` first.");
    process.exit(1);
  }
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

  const template = fs.readFileSync(path.join(__dirname, "faucet-v2-deploy-template.html"), "utf8");
  const html = template
    .replace("/*__BYTECODE__*/{}", JSON.stringify(bytecode))
    .replace("/*__SELECTORS__*/{}", JSON.stringify(selectors));
  if (html.includes("__BYTECODE__") || html.includes("__SELECTORS__")) {
    console.error("Template placeholders were not replaced.");
    process.exit(1);
  }
  const outDir = path.join(repo, "deploy");
  fs.mkdirSync(outDir, { recursive: true });
  const out = path.join(outDir, "faucet-v2.html");
  fs.writeFileSync(out, html);
  console.log(`Wrote ${out} (${(html.length / 1024).toFixed(0)} KB)`);
}

main();
