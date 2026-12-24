# LuminaFutures v2 deploy + automatic price sync

Robinhood Chain Testnet only (chainId 46630). The v1 contract
(`0x285e0bc2f154a1b24ab347a64ff5a25888a0dd8f`) has no partial close,
no SL/TP editing, a 50x cap in practice, and oracle prices that only
move when someone taps a sync link. v2 (already in
`contracts/contracts/LuminaFutures.sol`, `VERSION() = 2`) adds
partial close (quarter/half), editable stop-loss/take-profit, 150x,
and a freshness guard: opens/settles revert with `StalePrice` when
the market price is older than `maxPriceAge` (300s), so a market
order can never fill at an old reference price. Position PnL in the
UI ticks every second off the live market feed either way.

## 1. Owner deploys (one signing page) — DONE 2026-12-24

Deployed by the owner at block 168462289:
`0xAE38c944969E9297083d1792aaA73fA4A00efD15` (VERSION 2, 150x,
20 markets, keeper oracle funded 0.03 test ETH, first live sync
pushed). The deploy page is closed to a redirect.

The signing page used for this is now closed (redirect to the
platform, like every other contract page). It did, in one button:

1. deploys `LuminaFutures(existing FuturesUSDT, owner)`;
2. grants the new contract minter on FuturesUSDT (faucet/payouts)
   and on LuminaPoints (volume points), and sets its points contract;
3. authorizes the dedicated keeper wallet
   `0x132892101Cb85B327329bA879b2E6c1A0C234Bc6` as oracle
   (`setOracle`) and funds it with 0.03 test ETH for gas;
4. pushes the first live prices for all 20 markets (seed prices are
   stale-locked by design) and verifies VERSION/MAX_LEVERAGE/
   market count/freshness;
5. shows a copyable result JSON — paste it in chat.

Every step is checked on-chain first and skipped when already done;
the deployed address is remembered in localStorage and can be pasted
into the resume field, so re-running never deploys twice.

**Balances/positions do not migrate.** The new contract starts
empty: every wallet claims the 1,000 USDT faucet again, and anything
left on v1 (balance, open positions) stays on v1 until closed/
withdrawn there. Close/withdraw on v1 before switching the UI.

## 2. Switch the platform to v2 — DONE

Update the futures address everywhere, then rebuild `web-preview`
(new cache-bust) and push:

- `apps/web/src/config/index.ts` (default futures address)
- `apps/mobile/src/config/contracts.ts` (default futures address)
- `packages/shared/robinhood-addresses.json`
- `contracts/deployments/robinhoodTestnet.json` (`LuminaFutures`,
  keep the v1 address noted as legacy)
- `contracts/scripts/futures-price-keeper.mjs` (`DEFAULT_FUTURES`)
- `docs/TRANSPARENCY.md`, `docs/deployment-robinhood.md` tables
- close `deploy-futures-v2/index.html` to a redirect to the platform
  (same pattern as the other deploy pages)

## 3. Automatic price sync (keeper)

Nobody taps a sync link anymore. `contracts/scripts/futures-price-keeper.mjs`
fetches live prices (Binance futures → Binance spot → OKX swaps →
OKX spot → Kraken) and calls `setPrices` when a market deviates
≥0.1% **or** its on-chain price is ≥150s old (heartbeat, so a quiet
market never crosses the 300s stale guard). It refuses to send
unless chainId is 46630, the signer is an oracle, and the 20 market
symbols match the constructor order.

The keeper signs with the dedicated oracle wallet above — never the
owner key. Its private key lives **outside the repo**: on the keeper
machine's environment, or as the GitHub Actions secret
`ORACLE_PRIVATE_KEY`. It holds only test ETH for gas; the owner can
revoke it any time with `setOracle(keeper, false)`. Top its gas up
from the official faucet / owner wallet when it runs low (a
`setPrices` sync costs a tiny fraction of a test ETH at current gas).

Run it one of two ways (not both with the same key — nonce clashes):

- **GitHub Actions** (`.github/workflows/futures-keeper.yml`):
  every 5 minutes it loops the keeper for ~270s at 30s cycles.
  One-time setup: add repo secret `ORACLE_PRIVATE_KEY` (keeper key)
  and repo variable `FUTURES_ADDRESS` (the v2 address). Schedule
  runs can start late under load; fills then pause on the stale
  guard instead of filling stale, and the next run resyncs.
- **Always-on machine / VM cron**: tighter and simpler to watch.

  ```bash
  cd contracts
  ORACLE_PRIVATE_KEY="$(cat ~/workspace/lsaix-dex-keeper/oracle.key)" \
  FUTURES_ADDRESS=0x…v2… \
  node scripts/futures-price-keeper.mjs            # 30s loop
  node scripts/futures-price-keeper.mjs --dry-run  # table, no key
  ```

  (`~/workspace/lsaix-dex-keeper/` is outside the repo, key file
  mode 600 — never commit it, never paste it in chat.)

If the keeper is down and trading must continue anyway, the owner
can sync once from the deploy page resume field, or disable the
guard with `setMaxPriceAge(0)` (emergency only — fills then use
whatever price is on-chain).
