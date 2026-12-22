#!/usr/bin/env node
/**
 * Local test for deploy/index.html: extracts the page script, runs its full
 * Deploy All flow against a local Hardhat node through a fake EIP-1193
 * provider (window.ethereum simulation) that signs with Hardhat's well-known
 * test account #0. Never touches Sepolia.
 *
 * Usage: node scripts/test-deploy-page.cjs   (starts/stops its own hardhat node)
 */
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");

const repo = path.join(__dirname, "..");
const ethers = require(path.join(repo, "contracts", "node_modules", "ethers"));
const RPC = "http://127.0.0.1:8545";
// Hardhat default test account #0 (public, local-only).
const TEST_KEY = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";

function assert(cond, msg) { if (!cond) throw new Error("ASSERT: " + msg); }

async function waitNode() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] }) });
      const j = await r.json();
      if (j.result) return;
    } catch (e) { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error("hardhat node did not start");
}

async function main() {
  // Extract page script and evaluate it (DOM guards keep UI code inert).
  const html = fs.readFileSync(path.join(repo, "deploy", "index.html"), "utf8");
  const m = html.match(/<script id="app">([\s\S]*?)<\/script>/);
  assert(m, "script block found");
  const mod = { exports: {} };
  const fn = new Function("module", "window", "document", m[1]);
  fn(mod, undefined, undefined);
  const L = mod.exports;
  assert(L && L.runAll && L.buildSteps, "LuminaDeploy exported");

  // Encoding cross-check vs ethers for representative calls.
  const iface = new ethers.Interface([
    "function createBadge(string,string,string,bytes32,uint8,uint256,uint256,uint256,uint256,uint256,bool)",
    "function addLiquidity(address,address,uint256,uint256,uint256,uint256,address,uint256)",
    "function setConfig(address,address,address,address,address,address)",
  ]);
  const badgeArgs = ["First Day / اليوم الأول", "desc", "https://luminasouls.xyz/badges/first-day.webp",
    ethers.ZeroHash, 7, 1, ethers.parseEther("0.001"), 0, 0, 0, true];
  const mine = L.callData(
    "createBadge(string,string,string,bytes32,uint8,uint256,uint256,uint256,uint256,uint256,bool)",
    ["string","string","string","bytes32","uint8","uint256","uint256","uint256","uint256","uint256","bool"],
    badgeArgs.map((v) => (typeof v === "bigint" ? v.toString() : v)));
  assert(mine.toLowerCase() === iface.encodeFunctionData("createBadge", badgeArgs).toLowerCase(),
    "createBadge encoding matches ethers");
  console.log("encoding cross-check OK; steps:", L.buildSteps("0x" + "11".repeat(20)).length);

  const node = spawn("npx", ["hardhat", "node", "--port", "8545"],
    { cwd: path.join(repo, "contracts"), stdio: "ignore" });
  try {
    await waitNode();
    const provider = new ethers.JsonRpcProvider(RPC);
    const wallet = new ethers.NonceManager(new ethers.Wallet(TEST_KEY, provider));
    const me = await wallet.getAddress();

    // Fake window.ethereum: signs eth_sendTransaction with the test wallet,
    // forwards reads to the local node.
    const fake = {
      request: async ({ method, params }) => {
        if (method === "eth_sendTransaction") {
          const tx = params[0];
          const sent = await wallet.sendTransaction({
            to: tx.to || undefined, data: tx.data, value: BigInt(tx.value || "0x0"),
          });
          return sent.hash;
        }
        if (method === "eth_getTransactionReceipt") {
          const rc = await provider.getTransactionReceipt(params[0]);
          if (!rc) return null;
          return { status: rc.status === 1 ? "0x1" : "0x0", contractAddress: rc.contractAddress,
                   transactionHash: rc.hash, blockNumber: "0x" + rc.blockNumber.toString(16) };
        }
        if (method === "eth_blockNumber") return "0x" + (await provider.getBlockNumber()).toString(16);
        if (method === "eth_call") return provider.call({ to: params[0].to, data: params[0].data });
        if (method === "eth_chainId") return "0x7a69";
        throw new Error("unexpected method " + method);
      },
    };

    let done = 0;
    const state = { addr: {}, pairs: {}, done: {} };
    const deployment = await L.runAll(fake, me, {
      state, chainId: 31337,
      onStep: (s, st) => { if (st === "done") done++; },
    });
    console.log("steps done:", done);
    assert(done === L.buildSteps(me).length, "all steps completed");
    assert(Object.keys(deployment.contracts).length === 19, "19 contracts");
    assert(Object.keys(deployment.pairs).length === 7, "7 pairs");
    for (const [k, v] of Object.entries(deployment.contracts))
      assert(/^0x[0-9a-fA-F]{40}$/.test(v), k + " address valid");
    assert(deployment.feeBps === 250, "feeBps 250, got " + deployment.feeBps);
    assert(deployment.badges.firstDayBadgeId === 1, "first day badge id 1");

    // On-chain sanity: SOUL/WETH reserves 0.08/0.08 (1:1), faucet funded,
    // staking rewards funded, router soul token wired.
    const pair = new ethers.Contract(deployment.pairs["SOUL/WETH"],
      ["function getReserves() view returns (uint112,uint112,uint32)",
       "function token0() view returns (address)"], provider);
    const [r0, r1] = await pair.getReserves();
    assert(r0 === ethers.parseEther("0.08") && r1 === ethers.parseEther("0.08"),
      `SOUL/WETH reserves 0.08/0.08, got ${r0}/${r1}`);
    const soul = new ethers.Contract(deployment.contracts.SoulToken,
      ["function balanceOf(address) view returns (uint256)"], provider);
    assert(await soul.balanceOf(deployment.contracts.Faucet) === ethers.parseEther("50000"),
      "faucet funded 50,000 SOUL");
    const router = new ethers.Contract(deployment.contracts.LuminaRouter,
      ["function soul() view returns (address)", "function feeBps() view returns (uint256)"], provider);
    assert((await router.soul()).toLowerCase() === deployment.contracts.SoulToken.toLowerCase(),
      "router soulToken wired");
    console.log(JSON.stringify(deployment, null, 2));
    console.log("DEPLOY PAGE LOCAL TEST PASSED");
  } finally {
    node.kill("SIGTERM");
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
