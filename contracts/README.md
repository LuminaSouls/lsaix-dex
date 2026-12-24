# LuminaSouls DEX — Smart Contracts

Uniswap-v2-style constant-product AMM (own implementation) plus points,
staking, daily check-in and a token launchpad, for the LuminaSouls DEX MVP.
Target network: **Robinhood Chain testnet testnet (chainId 46630)**.
Solidity 0.8.24, Hardhat + TypeScript, OpenZeppelin Contracts v5.

> Testnet only. SOUL and the t-prefixed tokens are valueless test tokens.
> The deployer EOA (project wallet
> `0x42633262a611ca54ef0c1b984fe822cb9a3af38c`) starts as owner / `feeTo` /
> `feeToSetter`; transfer all of these to a multisig before any mainnet use.

## Contracts

| Contract | Purpose |
| --- | --- |
| `contracts/LuminaFactory.sol` | Creates/registers pairs (CREATE2), `feeTo` (project wallet) + `feeToSetter` |
| `contracts/LuminaPair.sol` | Pool + LP ERC20 ("Lumina LP" / `L-LP`); mint/burn/swap (k-invariant, **no pair-level fee**), skim/sync, TWAP accumulators, flash-swap callback |
| `contracts/LuminaRouter.sol` | Add/remove liquidity, exact-in/exact-out swaps (ETH paths, multi-hop), **2.5% trading fee in SOUL to `feeTo`**, points volume reporting, fee-aware quotes |
| `contracts/LuminaPoints.sol` | Non-transferable points: trading volume, social-follow claims, promo codes, minter awards |
| `contracts/LuminaStaking.sol` | Stake SOUL in 5 tiers for SOUL APR rewards + staking points |
| `contracts/DailyCheckIn.sol` | Daily check-in streaks awarding points on a 30-day cycle |
| `contracts/TokenFactory.sol` | Permissionless ERC20 creation for 0.001 ETH |
| `contracts/Launchpad.sol` | Token presales with soft/hard caps, automatic listing + LP lock |
| `contracts/LpLocker.sol` | Time-locks LP tokens for a beneficiary |
| `contracts/tokens/SoulToken.sol` | `SOUL`, 18 dec, fixed supply **1,000,000** minted to deployer |
| `contracts/tokens/TestUSDC.sol` | `tUSDC`, 6 dec, fixed supply 100,000,000 |
| `contracts/tokens/TestToken.sol` | Generic test token: `tUSDT` (6 dec), `tDAI` (18), `tWBTC` (8), `tLINK` (18) |
| `contracts/tokens/LaunchedToken.sol` | Standard fixed-supply ERC20 created via TokenFactory |
| `contracts/tokens/WETH.sol` | Wrapped Ether, 1:1 deposit/withdraw |
| `contracts/Faucet.sol` | Multi-token faucet: claim all configured tokens per cooldown |
| `contracts/Moderation.sol` | Warn/ban/unban registry + abuse flags + optional auto-ban |
| `contracts/LuminaBadges.sol` | Soulbound ERC1155 achievement badges: admin-created, condition-gated paid/free claims |
| `contracts/ConfiscationEscrow.sol` | Holds confiscated custodied assets during the appeal window; return on approved appeal, release to project only after expiry/rejection+grace |
| `contracts/libraries/`, `contracts/interfaces/` | Pricing/routing math, safe transfers, interfaces |

## Trading fee

**2.5% platform fee, always collected in SOUL** (`feeBps = 250`, hard cap
`MAX_FEE_BPS = 500`), deducted **once** by the router — including multi-hop
paths — and sent in SOUL to the factory's `feeTo` project wallet, so traders
must hold SOUL: selling SOUL takes the fee from the input, buying SOUL takes
it from the output (first-time buyers are not locked out), and any other
pair charges feeBps% of the input value (converted to SOUL at pool spot,
direct pair then via WETH/tUSDC) on top from the payer's SOUL balance,
reverting `InsufficientSoulForFee` if they hold too little. `setSoulToken`
(feeToSetter) wires the SOUL token at deployment; while unset no fee is
charged. `getSoulFeeExactIn` quotes the fee for the confirmation UI. There is **no pair-level LP fee**: LPs earn
nothing from swaps, and the old protocol-LP-fee minting was removed
(`kLast` is informational only). `getAmountsOut`/`getAmountsIn` include the
fee, so quotes match execution exactly (exact-out inputs are grossed up).
If `feeTo` is the zero address (or SOUL unset), no fee is charged. The factory's
`feeToSetter` can change `feeBps` (max 5%) via `router.setFeeBps`.
Direct pair swaps bypass the fee; the router is the intended entry point.
`MINIMUM_LIQUIDITY` (1000 wei of LP) is permanently locked on first mint.
Fee-on-transfer tokens are **not** supported.

## Initial prices & liquidity (deploy defaults)

SOUL launches at **1 SOUL = 1 Robinhood Chain testnet ETH**. Reference: 1 ETH = 3,000 tUSDC, so
1 SOUL = 3,000 tUSDC/tUSDT/tDAI = 0.03 tWBTC (tWBTC ref 100,000) =
150 tLINK (tLINK ref 20). Seven pools are seeded:

| Pool | Seed |
| --- | --- |
| SOUL/WETH | 0.08 SOUL + 0.08 ETH |
| WETH/tUSDC | 0.02 ETH + 60 tUSDC |
| SOUL/tUSDC | 10 SOUL + 30,000 tUSDC |
| SOUL/tUSDT | 10 SOUL + 30,000 tUSDT |
| tUSDC/tUSDT | 10,000 + 10,000 |
| SOUL/tWBTC | 10 SOUL + 0.3 tWBTC |
| SOUL/tLINK | 10 SOUL + 1,500 tLINK |

Total ETH seeded is 0.1 ETH, fitting a 0.2 Robinhood Chain testnet ETH deployer budget
(the rest covers deployment gas). **Honest warning:** WETH pool depth is
tiny (0.08 / 0.02 ETH), so ETH trades will suffer very large price impact
until more liquidity is added. All seeds are env-configurable.

### SOUL allocation (1,000,000 total)

| Allocation | SOUL |
| --- | --- |
| Staking rewards pool | 100,000 |
| Faucet | 50,000 |
| Initial liquidity (5 SOUL pools) | 40.16 |
| Owner reserve (future liquidity/incentives) | 849,959.84 |

## Points, staking, check-in

- **Trading points:** the router reports volume to `LuminaPoints` only
  when **tUSDC is the swap input** (`path[0] == tUSDC`), as the gross tUSDC
  paid in (reporting is try/catch and can never revert a swap). Spot-price
  conversion / tUSDC-output-leg reporting was removed in the security
  audit: a sole-LP attacker could donate+`sync` a shallow pair (or seed a
  skewed worthless-token pool) to fake arbitrarily large volume at
  near-zero cost, then recover the donation by burning LP. With tUSDC-in
  only, farming 100 points (10,000 tUSDC volume) costs ≥250 tUSDC in
  router fees (500 round-trip). Every 10,000 tUSDC of lifetime volume
  earns 100 points; partial progress carries over. Swaps not starting with
  tUSDC earn no volume points.
- **Leaderboard snapshot:** every points change emits an event —
  `PointsAwarded(user, amount, reason)` for all earning paths,
  `PointsConfiscated(user, amount, reason, actor)` and
  `PointsRestored(user, amount)` — so off-chain ranking from events is
  exact: `balance = Σawarded − Σconfiscated + Σrestored`. For an on-chain
  snapshot, enumerate `pointsHolders()` / `pointsHolderCount()` /
  `pointsHolderAt(i)` (every address that ever earned; never removed) and
  read `points(holder)` at a fixed block.
- **Social:** submit an X handle once (unique case-insensitively), owner
  verifies the follow and approves for 50 points. Rejecting frees the
  handle and allows resubmission. `pendingSocialClaims()` lists the queue.
- **Promo codes:** owner creates codes by `keccak256(bytes(code))` hash with
  points, max redemptions and optional expiry; users redeem the plaintext.
  Codes are bearer instruments (plaintext is visible in calldata): use
  ≥128-bit entropy and tight `maxRedemptions`. Apps should call the
  non-reverting `tryRedeemCode(code) -> bool`, which records invalid
  attempts (`invalidCodeAttempts`) and auto-flags brute force at ≥10
  attempts; the legacy reverting `redeemCode` cannot record attempts
  (a revert rolls back the counter). Similarly `Faucet.tryClaim() -> bool`
  records cooldown-spam attempts (`abuseAttempts`, flag at ≥10).
- Points are **non-transferable** (no transfer functions). Pausing points
  blocks promo redemption and social submission/approval only — never
  swaps, staking or check-ins.
- **Staking tiers** (duration / APR / points multiplier): flexible 5% 1x,
  30d 12% 1.5x, 60d 20% 2x, 90d 30% 3x, 120d 45% 4x. APR is snapshotted per
  position. Rewards are simple interest from the funded pool and keep
  accruing after unlock until unstake. Early unstake forfeits rewards and
  pays a 10% principal penalty into the pool. Staking points accrue at
  1 point/day per 100 SOUL × tier multiplier, fractionally. Pause blocks
  new stakes only.
- **Daily check-in:** one per UTC day; streaks reset after a missed day.
  30-day cycle: day 7 and 15 pay 50, day 30 pays 100, other days 10.

## Launchpad

- **TokenFactory:** anyone creates a fixed-supply 18-dec ERC20 (full supply
  to creator, no mint) for `creationFee` (default 0.001 ETH to `feeTo`,
  excess refunded), with a metadata URI.
- **Launchpad presales:** creator deposits the full token requirement up
  front (`hardCap × tokensPerEth + liquidity share × listingTokensPerEth`,
  rates in token-wei per ETH). Contributions are window/min/max/hard-cap
  checked, partially filled at the caps with excess refunded. On success
  the creator finalizes: 2% project fee (`projectFeeBps`, cap 10%) to
  `feeTo`, `liquidityBps` (10–100%) of the remainder listed via the router
  at the listing rate, LP locked in `LpLocker` for `lockDuration`
  (beneficiary = creator), remainders back to the creator, contributors
  claim tokens. On failure/cancel, contributors refund ETH and the creator
  reclaims the tokens. `getPresale(id)` returns a `PresaleView` tuple;
  `presaleState(id)`: 0 upcoming, 1 active, 2 awaiting finalize, 3 failed,
  4 finalized, 5 cancelled. Pause blocks create/contribute, not
  refund/claim/finalize. Hardening: fee-on-transfer tokens are rejected at
  creation (balance-delta deposit check; rebasing tokens unsupported);
  the creator cannot cancel once the soft cap is reached (owner still
  can); finalize requires ≥85% of both intended liquidity sides to enter
  the pool, so a pre-seeded skewed pair cannot extract the liquidity ETH;
  if the creator does not finalize within 7 days after `endTime`
  (`FINALIZE_WINDOW`, see `finalizeExpired(id)`), finalize is blocked and
  contributors refund / creator reclaims as for a failed sale.

## Faucet

Claims of **all configured tokens** per address per cooldown (default 24h):
2 SOUL, 1,000 tUSDC, 1,000 tUSDT, 1,000 tDAI, 0.01 tWBTC, 50 tLINK.
Owner configures via `setTokenAmount(token, amount)` (0 removes);
`getFaucetTokens()` returns the list. Funded at deploy with 50,000 SOUL,
1,000,000 each tUSDC/tUSDT/tDAI, 10 tWBTC, 50,000 tLINK. Refill = transfer
tokens in.

## Achievement badges (LuminaBadges)

Soulbound **ERC1155** badges, one per wallet per badge, minted only via
`claim(badgeId)` (payable). Badge ids are **1-based**; enumerate
`1..badgeCount()`, read `getBadge(id)` — tuple `(name, description,
imageURI, metadataHash, conditionType, threshold, claimPriceWei, maxSupply,
minted, claimStart, claimEnd, active)` — and `uri(id)` (= `imageURI`,
admin-editable; `metadataHash` is an optional integrity hash of off-chain
metadata). The owner creates/edits badges (`createBadge` / `updateBadge` /
`setBadgeActive`); editing a condition/price/image never revokes
already-minted badges. `maxSupply` 0 = unlimited, claim window 0/0 = open
(end inclusive). `isEligible(user, id)` checks the condition only;
`canClaim(user, id)` is the full gate except payment (active, window, not
banned, not claimed, supply, eligible).

Condition types (`conditionType` → threshold meaning):

| # | Type | Eligibility |
| --- | --- | --- |
| 0 | `PointsReached` | `LuminaPoints.points(user) >= threshold` |
| 1 | `StreakDays` | `DailyCheckIn.currentStreak(user) >= threshold` (**live** streak — claim before it decays) |
| 2 | `TradeVolume` | `LuminaPoints.cumulativeVolume(user) >= threshold` (tUSDC 6-dec) |
| 3 | `StakeAmount` | `LuminaStaking.totalStakedOf(user) >= threshold` (SOUL wei, **current** active principal) |
| 4 | `PresaleParticipation` | contributed to ≥ `threshold` distinct Launchpad presales (0 counts as 1), checked on-chain by scanning `contributionOf` (claim gas grows with presale count; whitelisted wallets short-circuit), or owner-whitelisted |
| 5 | `LeaderboardRank` | owner whitelist only (rank snapshot off-chain; threshold = intended top-N, informational) |
| 6 | `ManualWhitelist` | owner whitelist only (`setWhitelist(id, users[], allowed)`, batch) |
| 7 | `FirstCheckIn` | `DailyCheckIn.totalCheckIns(user) >= 1` |

The per-badge whitelist counts only for types 4/5/6 — it cannot bypass an
on-chain condition. Unwired source contracts (address 0 in `setConfig`)
make their conditions never met. Banned users cannot claim.

**Claim price:** `claim` requires *exactly* `claimPriceWei` (0 = free;
under/over-payment reverts `IncorrectPayment`). The ETH is forwarded to
`feeTo` (the project wallet) in the same transaction; if `feeTo` rejects
ETH it is parked in `pendingFees` and anyone can push it out later with
`withdrawFees()` — a claim never traps funds. **Soulbound:**
`safeTransferFrom` / `safeBatchTransferFrom` / `setApprovalForAll` always
revert (`Soulbound`), `isApprovedForAll` is always false. The owner can
`revokeBadge(user, id)` (burn; frees a supply slot, but the wallet's
claimed flag stays set so it cannot re-claim). Note: the ERC1155 surface
is implemented in-file rather than inherited from OpenZeppelin — the
installed OZ 5.6 ERC1155 uses the Cancun `mcopy` opcode, which this
project's pre-Cancun (paris) compiler settings reject; interface ids
ERC165/ERC1155/ERC1155MetadataURI and the mint receiver-hook check are
implemented exactly.

**Seeded at deploy:** badge #1 **"First Day / اليوم الأول"**
(`FirstCheckIn`, claim price **0.001 ETH** to the project wallet,
unlimited, active, image
`https://luminasouls.xyz/badges/first-day.webp` — admin-editable via
`updateBadge` once the asset is published).

## Moderation, confiscation & appeals

`Moderation` (owner = project deployer) tracks `None/Warned/Banned` per
user: `warn` (does not block), `ban`, `unban` (falls back to Warned if
warnings remain), `clearWarnings`, plus abuse `flag`s from authorized
flaggers (Points promo brute force, Faucet claim spam; flag at ≥10 failed
attempts) with `flaggedList()` review queue and optional auto-ban
(`setAutoBan`, **off by default**). Every platform contract has
`setModeration` (router: feeToSetter) and blocks banned users from: swaps,
add-liquidity, stake, staking reward/points claims, presale
create/contribute/claim, token creation, faucet claim, check-in, promo
redeem, social submission, and trade-volume points. **Exit paths stay
open** so a ban never traps principal: `removeLiquidity`, presale ETH
refund, and matured/flexible unstake returning principal only (rewards
and staking points forfeited; early unstake while banned reverts, giving
the owner a confiscation window for locked positions — a banned
flexible/matured user can still withdraw principal before confiscation).

Confiscation (owner-only, with reason + event) seizes only
**platform-custodied** assets into `ConfiscationEscrow` — never straight
to the project wallet, and never anything in a user's external wallet:
`LuminaPoints.confiscatePoints` (balance snapshot, zeroed),
`LuminaStaking.confiscate` (all position principals + accrued rewards
capped by pool + whole unclaimed staking points), and
`Launchpad.confiscatePresale` (unclaimed token allocation, or refundable
ETH). One active escrow case per user; further seizures append. The user
appeals with `submitAppeal(caseId, evidenceURI, evidenceHash, contact)`
(always allowed, even while banned). Owner `approveAppeal(caseId, unban)`
returns **all** assets exactly (points restored via
`Points.restorePoints`, escrow-only) and optionally unbans (escrow is an
authorized unbanner). Owner `rejectAppeal` starts a 7-day grace period.
`releaseToProject` sends assets to `feeTo` **only** after the 30-day
appeal window expires with no appeal, or after rejection + grace
(`setAppealWindow`/`setGracePeriod`). Double return/release is
impossible. Confiscation reverts if no escrow is configured.

## Security audit (summary)

Exploit-style regression tests live in `test/security.test.ts` and
`test/moderation.test.ts` (attacker helpers in
`contracts/test-helpers/Attackers.sol`, test-only — do not deploy).
Fixed: points volume manipulation (above); presale fee-on-transfer
deposit shortfall; creator cancel after soft cap; skewed pre-seeded pair
liquidity extraction (85% minimum-use); creator-never-finalizes lockup
(7-day finalize window + refund); LpLocker fee-on-transfer
under-collateralization (balance-delta); pair mint panic on tiny first
deposit. Verified: reentrancy guards/CEI across pair flash swaps, hook
tokens, ETH refund receivers, faucet/staking/launchpad/token-factory;
access control on every admin/reporter/minter/flagger/seizor function;
double-claim/refund/redeem/check-in prevention.

Accepted risks (testnet scope): direct pair swaps bypass the router fee;
donations to a pair can be skimmed by anyone (Uniswap-v2 semantics);
faucet/check-in/promo/social are per-address (Sybil via fresh wallets is
possible; social approval and promo-code entropy are the gates, handles
must be normalized off-chain — `@name`/whitespace variants are distinct
on-chain); check-in uses UTC day boundaries (two check-ins seconds apart
across midnight earn two streak days); fee-on-transfer/rebasing tokens
are unsupported in pools (pair K-check uses balances, but router quotes
assume full delivery); refunds to ETH-rejecting contracts revert
(self-DoS only — exact payments work; no pull pattern); `feeTo`/owner
wallets must accept ETH or ETH-in swaps/finalize revert until fixed;
force-sent ETH (selfdestruct) is stranded and never counted; approval
race on ERC20 allowances is standard (use exact approvals); the owner /
feeToSetter key can ban, confiscate custodied assets (into escrow),
change fees within caps, and pause — move to a multisig before mainnet.

## Commands

```bash
npm install
npx hardhat compile
npx hardhat test            # 155 tests
npm run deploy:local        # smoke deploy on in-process Hardhat network
```

## Deploy to Robinhood Chain testnet

1. Use the dedicated **testnet-only** deployer wallet
   (`0x42633262a611ca54ef0c1b984fe822cb9a3af38c`), funded with Robinhood Chain testnet ETH
   (0.2 ETH covers the 0.1 ETH seed + gas at default settings).
2. Copy `.env.example` to `.env` and set `ROBINHOOD_RPC_URL` and
   `DEPLOYER_PRIVATE_KEY`. Never commit `.env`.
3. Optionally override seed/faucet/staking amounts via env (see
   `.env.example`).
4. Run:

   ```bash
   npm run deploy:robinhood
   ```

   The script refuses any chainId other than 46630 (Robinhood Chain testnet) — local
   Hardhat/localhost (31337) is the only other allowed target — deploys all
   tokens, factory, router, points, staking, check-in, faucet, token
   factory, LP locker, launchpad, moderation, confiscation escrow and
   badges (wired to points/check-in/staking/launchpad/moderation with
   `feeTo` = deployer, seeded with badge #1 "First Day / اليوم الأول");
   wires `feeTo`, points reporter/minters, router points config, moderation
   enforcement on every platform contract, escrow seizors
   (points/staking/launchpad), abuse flaggers (points/faucet) and the
   escrow unbanner role; creates and seeds the seven pools; configures
   and funds the faucet; funds the staking rewards pool (default 100,000
   SOUL); and writes all addresses plus `deploymentBlock` to
   `deployments/robinhoodTestnet.json` (`deployments/local.json` for local runs).
