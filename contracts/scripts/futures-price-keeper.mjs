// futures-price-keeper.mjs — keeps LuminaFutures oracle prices synced
// with the live market on Robinhood Chain Testnet (chainId 46630).
//
// Why: the deployed LuminaFutures was seeded with reference prices
// (BTC 97,400) that drift from the real market. setPrice/setPrices are
// oracle-only, so SOMETHING must keep pushing live prices or every
// fill/liquidation happens at a stale price. This keeper is that
// something for continuous operation; the owner's one-click page
// (sync-futures-liquidity/) only syncs once per tap.
//
// Price sources, in order, filling only still-missing markets:
//   1. Binance USD-M futures  (fapi.binance.com)
//   2. Binance spot           (api.binance.com)
//   3. OKX perpetual swaps    (www.okx.com, e.g. BTC-USDT-SWAP,
//      XAU-USDT-SWAP for gold, POL-USDT-SWAP — all 20 verified live)
//   4. OKX spot               (XAUT-USDT / PAXG-USDT for gold)
//   5. Kraken spot            (api.kraken.com, PAXGUSD for gold)
// Binance is geo-blocked (HTTP 451) from some networks; OKX/Kraken
// cover those. A market with no live price from ANY source is skipped
// with a loud warning — never guessed.
//
// Usage (from contracts/, ethers resolves from contracts/node_modules):
//   node scripts/futures-price-keeper.mjs --dry-run   # table only,
//                                                     # no key, no send
//   node scripts/futures-price-keeper.mjs --once      # one sync
//   node scripts/futures-price-keeper.mjs             # loop (30s)
//   node scripts/futures-price-keeper.mjs --force     # send all 20
//                                                     # regardless of
//                                                     # deviation
//   node scripts/futures-price-keeper.mjs --duration 270
//                                                     # loop ~270s then
//                                                     # exit (GitHub
//                                                     # Actions cron)
//   node scripts/futures-price-keeper.mjs --threshold 0.25
//
// Environment:
//   ORACLE_PRIVATE_KEY   REQUIRED to send (never needed for --dry-run).
//                        Read from the environment ONLY — never write it
//                        into a file in this repo, never paste it in
//                        chat. Prefer a DEDICATED oracle wallet holding
//                        only a little test ETH for gas: the owner
//                        authorizes it once via setOracle(addr, true)
//                        and can revoke it the same way, so the owner
//                        key itself never has to sit on a server.
//   FUTURES_ADDRESS      default: the deployed LuminaFutures below.
//   ROBINHOOD_RPC_URL    default: https://rpc.testnet.chain.robinhood.com
//   KEEPER_INTERVAL_SEC  loop interval, default 30.
//   PRICE_DEVIATION_PCT  send threshold in percent, default 0.1.
//   KEEPER_CYCLE_TIMEOUT_SEC  hard cap per cycle, default 120. RPC
//                        reads / tx.wait have no built-in timeout; a
//                        hung cycle would stall the loop silently,
//                        prices would go stale (>300s) and every
//                        open/close would revert StalePrice — the
//                        exact outage of 2026-12-24. A timed-out
//                        cycle is logged and the loop continues.
//   KEEPER_HEARTBEAT_FILE  optional path touched after every cycle
//                        (watchdog / monitoring can check its age).
//   KEEPER_MAX_AGE_SEC   heartbeat: resync a market whose on-chain
//                        price is older than this even inside the
//                        deviation threshold, default 150. The v2
//                        contract rejects fills at prices older
//                        than maxPriceAge (300s), so without the
//                        heartbeat a quiet market would go stale
//                        and trading would lock between moves.
//
// Safety checks before any send: chainId must be 46630, the signer
// must be isOracle on the contract, and the contract's market symbols
// must match the expected 20-market order (guards against pointing
// FUTURES_ADDRESS at the wrong deployment). Prices are 8 decimals.
//
// WARNING: the first sync after a long stale period moves prices a
// lot at once and can liquidate positions opened at the old seed
// price (e.g. a BTC long entered at 97,400). That is the correct live
// price doing its job, but do the first sync deliberately.
import { ethers } from "ethers";
import { writeFileSync } from "node:fs";

const DEFAULT_FUTURES = "0xAE38c944969E9297083d1792aaA73fA4A00efD15";
const DEFAULT_RPC = "https://rpc.testnet.chain.robinhood.com";
const CHAIN_ID = 46630n;

// Market order MUST match the LuminaFutures constructor.
const MARKETS = [
  // symbol, binance candidates, okx swap, okx spot candidates,
  // kraken pair param, kraken result key
  ["BTC", ["BTCUSDT"], "BTC-USDT-SWAP", ["BTC-USDT"], "XBTUSD", "XXBTZUSD"],
  ["ETH", ["ETHUSDT"], "ETH-USDT-SWAP", ["ETH-USDT"], "ETHUSD", "XETHZUSD"],
  ["XAU", ["XAUUSDT", "PAXGUSDT"], "XAU-USDT-SWAP", ["XAUT-USDT", "PAXG-USDT"], "PAXGUSD", "PAXGUSD"],
  ["SOL", ["SOLUSDT"], "SOL-USDT-SWAP", ["SOL-USDT"], "SOLUSD", "SOLUSD"],
  ["XRP", ["XRPUSDT"], "XRP-USDT-SWAP", ["XRP-USDT"], "XRPUSD", "XXRPZUSD"],
  ["DOGE", ["DOGEUSDT"], "DOGE-USDT-SWAP", ["DOGE-USDT"], "DOGEUSD", "XDGUSD"],
  ["ADA", ["ADAUSDT"], "ADA-USDT-SWAP", ["ADA-USDT"], "ADAUSD", "ADAUSD"],
  ["LINK", ["LINKUSDT"], "LINK-USDT-SWAP", ["LINK-USDT"], "LINKUSD", "LINKUSD"],
  ["AVAX", ["AVAXUSDT"], "AVAX-USDT-SWAP", ["AVAX-USDT"], "AVAXUSD", "AVAXUSD"],
  ["DOT", ["DOTUSDT"], "DOT-USDT-SWAP", ["DOT-USDT"], "DOTUSD", "DOTUSD"],
  ["POL", ["POLUSDT", "MATICUSDT"], "POL-USDT-SWAP", ["POL-USDT"], "POLUSD", "POLUSD"],
  ["LTC", ["LTCUSDT"], "LTC-USDT-SWAP", ["LTC-USDT"], "LTCUSD", "XLTCZUSD"],
  ["BCH", ["BCHUSDT"], "BCH-USDT-SWAP", ["BCH-USDT"], "BCHUSD", "BCHUSD"],
  ["NEAR", ["NEARUSDT"], "NEAR-USDT-SWAP", ["NEAR-USDT"], "NEARUSD", "NEARUSD"],
  ["UNI", ["UNIUSDT"], "UNI-USDT-SWAP", ["UNI-USDT"], "UNIUSD", "UNIUSD"],
  ["ATOM", ["ATOMUSDT"], "ATOM-USDT-SWAP", ["ATOM-USDT"], "ATOMUSD", "ATOMUSD"],
  ["XLM", ["XLMUSDT"], "XLM-USDT-SWAP", ["XLM-USDT"], "XLMUSD", "XXLMZUSD"],
  ["FIL", ["FILUSDT"], "FIL-USDT-SWAP", ["FIL-USDT"], "FILUSD", "FILUSD"],
  ["ARB", ["ARBUSDT"], "ARB-USDT-SWAP", ["ARB-USDT"], "ARBUSD", "ARBUSD"],
  ["OP", ["OPUSDT"], "OP-USDT-SWAP", ["OP-USDT"], "OPUSD", "OPUSD"],
].map(([symbol, binance, okxSwap, okxSpot, krakenPair, krakenKey], id) => ({
  id, symbol, binance, okxSwap, okxSpot, krakenPair, krakenKey,
}));

const FUTURES_ABI = [
  "function markets(uint256) view returns (string symbol, uint256 price, bool active)",
  "function marketCount() view returns (uint256)",
  "function isOracle(address) view returns (bool)",
  "function priceUpdatedAt(uint256) view returns (uint256)",
  "function setPrices(uint256[] ids, uint256[] prices)",
];

// ---------------------------------------------------------------- args
const args = process.argv.slice(2);
const opts = {
  dryRun: args.includes("--dry-run"),
  once: args.includes("--once"),
  force: args.includes("--force"),
  thresholdPct: Number(process.env.PRICE_DEVIATION_PCT || 0.1),
  intervalSec: Number(process.env.KEEPER_INTERVAL_SEC || 30),
  maxAgeSec: Number(process.env.KEEPER_MAX_AGE_SEC || 150),
  cycleTimeoutSec: Number(process.env.KEEPER_CYCLE_TIMEOUT_SEC || 120),
  heartbeatFile: process.env.KEEPER_HEARTBEAT_FILE || "", 
  durationSec: 0,
};
const tIdx = args.indexOf("--threshold");
if (tIdx >= 0) opts.thresholdPct = Number(args[tIdx + 1]);
const dIdx = args.indexOf("--duration");
if (dIdx >= 0) opts.durationSec = Number(args[dIdx + 1]);
if (args.includes("--help") || args.includes("-h")) {
  console.log(
    "Usage: node scripts/futures-price-keeper.mjs [--dry-run] [--once] " +
    "[--force] [--threshold <pct>] [--duration <sec>]\n" +
    "Env: ORACLE_PRIVATE_KEY (send only), FUTURES_ADDRESS, " +
    "ROBINHOOD_RPC_URL, KEEPER_INTERVAL_SEC=30, PRICE_DEVIATION_PCT=0.1, " +
    "KEEPER_MAX_AGE_SEC=150"
  );
  process.exit(0);
}
if (!(opts.thresholdPct >= 0)) throw new Error("bad --threshold / PRICE_DEVIATION_PCT");
if (!(opts.intervalSec >= 5)) throw new Error("KEEPER_INTERVAL_SEC must be >= 5");
if (!(opts.maxAgeSec >= 30)) throw new Error("KEEPER_MAX_AGE_SEC must be >= 30");
if (!(opts.cycleTimeoutSec >= 30)) throw new Error("KEEPER_CYCLE_TIMEOUT_SEC must be >= 30");
if (!(opts.durationSec >= 0)) throw new Error("bad --duration");

// ------------------------------------------------------------ fetching
async function fetchJson(url) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 10_000);
  try {
    const res = await fetch(url, {
      signal: ctl.signal,
      headers: { "user-agent": "lumina-futures-keeper/1.0" },
    });
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      const msg = body && body.msg ? body.msg : `HTTP ${res.status}`;
      throw new Error(`${new URL(url).host}: ${msg}`);
    }
    return body;
  } finally {
    clearTimeout(timer);
  }
}

function isUsablePrice(v) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0;
}

// Each source fills `found` (symbol -> {price: string, source}) for
// markets not already found, and throws only when the source itself
// is unreachable/blocked (caller logs and moves to the next source).
async function fromBinance(found, base, label) {
  const missing = MARKETS.filter((m) => !found.has(m.symbol));
  if (!missing.length) return;
  // Primary candidates in one batch; a bad symbol makes Binance reject
  // the whole batch, so on failure retry per-symbol, then fallbacks.
  const tryBatch = async (symbols) => {
    const q = encodeURIComponent(JSON.stringify(symbols));
    const rows = await fetchJson(`${base}/ticker/price?symbols=${q}`);
    if (!Array.isArray(rows)) throw new Error(`${label}: unexpected response`);
    return new Map(rows.map((r) => [r.symbol, r.price]));
  };
  let prices;
  try {
    prices = await tryBatch(missing.map((m) => m.binance[0]));
  } catch (e) {
    if (/restricted location|HTTP 451/i.test(e.message)) throw e; // geo-block: no point retrying
    prices = new Map();
    for (const m of missing) {
      for (const cand of m.binance) {
        try {
          const one = await tryBatch([cand]);
          if (one.has(cand)) { prices.set(cand, one.get(cand)); break; }
        } catch { /* try next candidate */ }
      }
    }
    if (!prices.size) throw e;
  }
  for (const m of missing) {
    for (const cand of m.binance) {
      const p = prices.get(cand);
      if (isUsablePrice(p)) { found.set(m.symbol, { price: String(p), source: label }); break; }
    }
  }
  // Fallback candidates (XAU->PAXG, POL->MATIC) for still-missing.
  const still = MARKETS.filter((m) => !found.has(m.symbol) && m.binance.length > 1);
  for (const m of still) {
    try {
      const one = await tryBatch(m.binance.slice(1));
      for (const cand of m.binance.slice(1)) {
        const p = one.get(cand);
        if (isUsablePrice(p)) { found.set(m.symbol, { price: String(p), source: label }); break; }
      }
    } catch { /* next source will cover it */ }
  }
}

async function fromOkx(found, instType, label) {
  const missing = MARKETS.filter((m) => !found.has(m.symbol));
  if (!missing.length) return;
  const body = await fetchJson(
    `https://www.okx.com/api/v5/market/tickers?instType=${instType}`
  );
  if (!body || body.code !== "0" || !Array.isArray(body.data)) {
    throw new Error(`${label}: code ${body && body.code}`);
  }
  const byInst = new Map(body.data.map((d) => [d.instId, d.last]));
  for (const m of missing) {
    const candidates = instType === "SWAP" ? [m.okxSwap] : m.okxSpot;
    for (const inst of candidates) {
      const p = byInst.get(inst);
      if (isUsablePrice(p)) { found.set(m.symbol, { price: String(p), source: label }); break; }
    }
  }
}

async function fromKraken(found) {
  const missing = MARKETS.filter((m) => !found.has(m.symbol));
  if (!missing.length) return;
  const pairs = missing.map((m) => m.krakenPair).join(",");
  const body = await fetchJson(`https://api.kraken.com/0/public/Ticker?pair=${pairs}`);
  if (!body || (body.error && body.error.length)) {
    throw new Error(`kraken: ${body && body.error && body.error.join("; ")}`);
  }
  for (const m of missing) {
    const row = body.result && body.result[m.krakenKey];
    const p = row && row.c && row.c[0]; // last trade price
    if (isUsablePrice(p)) found.set(m.symbol, { price: String(p), source: "kraken" });
  }
}

async function fetchLivePrices() {
  const found = new Map();
  const sources = [
    ["binance-futures", () => fromBinance(found, "https://fapi.binance.com/fapi/v1", "binance-futures")],
    ["binance-spot", () => fromBinance(found, "https://api.binance.com/api/v3", "binance-spot")],
    ["okx-swap", () => fromOkx(found, "SWAP", "okx-swap")],
    ["okx-spot", () => fromOkx(found, "SPOT", "okx-spot")],
    ["kraken", () => fromKraken(found)],
  ];
  for (const [label, run] of sources) {
    if (found.size === MARKETS.length) break;
    try {
      await run();
    } catch (e) {
      console.warn(`[keeper] source ${label} unavailable: ${e.message}`);
    }
  }
  return found;
}

// Decimal string -> 8-decimal BigInt, exact (round half up past 8dp).
function toPrice8(priceStr) {
  const s = String(priceStr).trim();
  if (!/^\d+(\.\d+)?$/.test(s)) throw new Error(`bad price "${s}"`);
  const [whole, frac = ""] = s.split(".");
  let scaled = BigInt(whole) * 100_000_000n + BigInt((frac + "00000000").slice(0, 8));
  if (frac.length > 8 && frac[8] >= "5") scaled += 1n;
  if (scaled <= 0n) throw new Error(`bad price "${s}"`);
  return scaled;
}

// --------------------------------------------------------------- cycle
async function cycle(contract, signer) {
  const [live, onChain, updatedAt] = await Promise.all([
    fetchLivePrices(),
    Promise.all(MARKETS.map((m) => contract.markets(m.id))),
    Promise.all(MARKETS.map((m) =>
      contract.priceUpdatedAt(m.id).catch(() => null))),
  ]);
  const nowSec = Math.floor(Date.now() / 1000);

  const rows = [];
  const sendIds = [];
  const sendPrices = [];
  for (const m of MARKETS) {
    const [symbol, contractPrice] = onChain[m.id];
    if (symbol !== m.symbol) {
      throw new Error(
        `market ${m.id} on-chain is "${symbol}", expected "${m.symbol}" — ` +
        `wrong FUTURES_ADDRESS? Aborting, nothing sent.`
      );
    }
    const hit = live.get(m.symbol);
    if (!hit) {
      rows.push([m.symbol, fmt(contractPrice), "—", "—", "MISSING", "skip"]);
      continue;
    }
    const live8 = toPrice8(hit.price);
    const devPct = contractPrice === 0n
      ? Infinity
      : (Math.abs(Number(live8 - contractPrice)) / Number(contractPrice)) * 100;
    const upd = updatedAt[m.id];
    const ageSec = upd === null ? null : nowSec - Number(upd);
    const stale = ageSec !== null && (upd === 0n || ageSec >= opts.maxAgeSec);
    const send = opts.force || devPct >= opts.thresholdPct || stale;
    if (send) { sendIds.push(m.id); sendPrices.push(live8); }
    rows.push([
      m.symbol, fmt(contractPrice), fmt(live8),
      `${devPct.toFixed(3)}%`, hit.source,
      send ? (stale && devPct < opts.thresholdPct ? "SEND(age)" : "SEND") : "ok",
    ]);
  }

  const stamp = new Date().toISOString();
  console.log(`\n[keeper] ${stamp} threshold=${opts.thresholdPct}%${opts.force ? " FORCE" : ""}${opts.dryRun ? " DRY-RUN" : ""}`);
  console.log("SYMBOL  CONTRACT        LIVE            DEV       SOURCE          ACTION");
  for (const r of rows) {
    console.log(
      r[0].padEnd(7), r[1].padStart(14), r[2].padStart(14),
      r[3].padStart(9), r[4].padEnd(15), r[5]
    );
  }
  const missing = rows.filter((r) => r[4] === "MISSING").map((r) => r[0]);
  if (missing.length) {
    console.warn(`[keeper] WARNING: no live price for ${missing.join(", ")} — left untouched.`);
  }
  if (!sendIds.length) {
    console.log("[keeper] all markets within threshold and fresh — nothing to send.");
    return;
  }
  if (opts.dryRun) {
    console.log(`[keeper] DRY-RUN: would setPrices(${sendIds.length} markets: ${sendIds.map((i) => MARKETS[i].symbol).join(" ")}) — not sent.`);
    return;
  }
  const tx = await contract.connect(signer).setPrices(sendIds, sendPrices);
  console.log(`[keeper] setPrices(${sendIds.length}) sent: ${tx.hash}`);
  const receipt = await tx.wait();
  console.log(`[keeper] confirmed in block ${receipt.blockNumber} (gas ${receipt.gasUsed}).`);
}

function fmt(price8) {
  const n = Number(price8) / 1e8;
  return n >= 100 ? n.toFixed(2) : n >= 1 ? n.toFixed(4) : n.toFixed(6);
}

function withTimeout(promise, sec, label) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`${label} timed out after ${sec}s — continuing loop`)),
      sec * 1000,
    );
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
function heartbeat() {
  if (!opts.heartbeatFile) return;
  try { writeFileSync(opts.heartbeatFile, new Date().toISOString() + "\n"); }
  catch (e) { console.warn(`[keeper] heartbeat write failed: ${e.message}`); }
}

// ---------------------------------------------------------------- main
async function main() {
  const rpcUrl = process.env.ROBINHOOD_RPC_URL || DEFAULT_RPC;
  const futuresAddress = process.env.FUTURES_ADDRESS || DEFAULT_FUTURES;
  if (!ethers.isAddress(futuresAddress)) throw new Error(`bad FUTURES_ADDRESS: ${futuresAddress}`);

  const provider = new ethers.JsonRpcProvider(rpcUrl);
  const network = await provider.getNetwork();
  if (network.chainId !== CHAIN_ID) {
    throw new Error(`RPC chainId is ${network.chainId}, expected 46630 (Robinhood Chain Testnet). Aborting.`);
  }
  const contract = new ethers.Contract(futuresAddress, FUTURES_ABI, provider);
  const count = await contract.marketCount();
  if (count !== BigInt(MARKETS.length)) {
    throw new Error(`contract has ${count} markets, expected 20. Aborting.`);
  }
  console.log(`[keeper] LuminaFutures ${futuresAddress} on chain 46630 via ${rpcUrl}`);

  let signer = null;
  if (!opts.dryRun) {
    const key = process.env.ORACLE_PRIVATE_KEY;
    if (!key) {
      throw new Error(
        "ORACLE_PRIVATE_KEY is not set. Set it in the environment of the " +
        "machine running the keeper (never in a repo file, never in chat), " +
        "or run with --dry-run. Prefer a dedicated oracle wallet authorized " +
        "via setOracle()."
      );
    }
    signer = new ethers.Wallet(key.startsWith("0x") ? key : `0x${key}`, provider);
    const allowed = await contract.isOracle(signer.address);
    if (!allowed) {
      throw new Error(
        `signer ${signer.address} is not an oracle on this contract ` +
        `(isOracle=false). The owner must call setOracle(${signer.address}, true) first.`
      );
    }
    const bal = await provider.getBalance(signer.address);
    console.log(`[keeper] oracle signer ${signer.address}, balance ${ethers.formatEther(bal)} ETH`);
    if (bal === 0n) console.warn("[keeper] WARNING: oracle wallet has 0 ETH — sends will fail until funded with test ETH.");
  }

  if (opts.dryRun || opts.once) {
    await withTimeout(cycle(contract, signer), opts.cycleTimeoutSec, "cycle");
    heartbeat();
    return;
  }
  const deadline = opts.durationSec > 0 ? Date.now() + opts.durationSec * 1000 : Infinity;
  console.log(
    `[keeper] looping every ${opts.intervalSec}s` +
    (opts.durationSec > 0 ? ` for ~${opts.durationSec}s (bounded run).` : " (Ctrl-C to stop).")
  );
  let stopping = false;
  process.on("SIGINT", () => { stopping = true; console.log("\n[keeper] stopping after current cycle…"); });
  process.on("SIGTERM", () => { stopping = true; console.log("\n[keeper] SIGTERM — stopping after current cycle…"); });
  // A stray rejected promise must never kill price sync silently.
  process.on("unhandledRejection", (e) =>
    console.error(`[keeper] unhandledRejection (continuing): ${e && e.message ? e.message : e}`));
  while (!stopping && Date.now() < deadline) {
    try {
      await withTimeout(cycle(contract, signer), opts.cycleTimeoutSec, "cycle");
    } catch (e) {
      console.error(`[keeper] cycle failed: ${e.message}`);
    }
    heartbeat();
    // Interruptible wait: SIGTERM/SIGINT must stop promptly so the
    // watchdog wrapper can restart immediately, not after up to
    // intervalSec of stale-price time.
    let waitMs = Math.min(opts.intervalSec * 1000, deadline - Date.now());
    while (!stopping && waitMs > 0) {
      const step = Math.min(500, waitMs);
      await new Promise((r) => setTimeout(r, step));
      waitMs -= step;
    }
  }
  if (opts.durationSec > 0) console.log("[keeper] bounded run finished.");
}

main().catch((e) => {
  console.error(`[keeper] FATAL: ${e.message}`);
  process.exit(1);
});
