# LuminaSouls DEX — Mobile App

Real Expo React Native + TypeScript app (not a webview). Android-first, iOS-configured.
Brand: LS AI X / LuminaSouls — deep purple (`#160a2e`/`#1d0f3d`), gold (`#F5C451`) primary
buttons/accents, violet glows, crown + golden-orb icon. Arabic RTL is the default UI;
English toggle in Settings.

- App name: **LuminaSouls DEX** · slug `lsaix-dex` · scheme `luminasoulsdex`
- Android package / iOS bundle id: `xyz.luminasouls.dex`

## Safety model (hard rules)

- **Robinhood Chain Testnet only (chainId 46630)** for swaps, liquidity, faucet and sends.
- Ethereum mainnet (1) appears in the network switcher for **read-only balances only**.
  Every value-transfer path calls `assertTradingChain()` and the UI disables the buttons
  with a locked notice. Never enable mainnet value transfer in this app.
- Test wallet only. Never send real funds to an address created/imported here.
- Seeds/private keys are never logged and never leave the device.

## Demo Mode vs on-chain

Contract addresses come from `EXPO_PUBLIC_*_ADDRESS` env vars (see `.env.example`).
While factory/router are zero/unset, `isDeployed` is false and the app runs a **local
constant-product AMM simulator** (seeded SOUL/tUSDC, SOUL/WETH, tUSDC/WETH pools, demo
balances, 1h faucet, swap/add/remove/create-pool, persisted in AsyncStorage). Every
relevant screen shows «وضع تجريبي — محاكاة» / "Demo mode — simulation"; simulated
balances are never presented as real. Once addresses are configured, the same screens
use viem against Robinhood Chain Testnet (balances, reserves, `getAmountsOut`, allowance→approve,
swap/add/remove/createPair/faucet/send, receipt polling, local activity history).
Note: in Demo Mode ETH trades 1:1 against the WETH pools for quoting/settlement.

## Local wallet (no Google sign-in)

- Start screen: **create** a new wallet, **recover** with a recovery phrase
  (BIP39 checksum-validated; same phrase = same address via viem
  `mnemonicToAccount` at `m/44'/60'/0'/0/0`; wrong phrase rejected) or with a
  private key (test-only warning), or optionally restore the encrypted
  Google Drive backup. There is **no Google sign-in button** and no account.
- Create flow: phrase shown with a warning + **copy button** (clipboard
  warning, auto-clear), then backup verification — tap 3 random shuffled
  words in the correct position order; creation cannot finish otherwise.
- **Encryption at rest:** the secret is AES-256-GCM encrypted under a random
  32-byte device key; ciphertext + key live in `expo-secure-store`
  (this-device-only, unlocked device required). Opening the app opens the
  saved wallet. Lock/exit (☰ menu or Settings, with warning) keeps the
  encrypted wallet on the device; permanent delete (Settings, with warning)
  removes it — recovery then needs the phrase/private key/Drive backup.
- Admin is the **owner wallet only** (no email/Google admin path).
- Activity history is stored per wallet address; each wallet sees only its own.
- A previously Google-provisioned, Drive-synced wallet already encrypted on
  the device is migrated once into the local wallet (same address), with no
  Google authentication involved.

## Futures (local testnet section)

Bottom-bar + ☰-menu **Futures** section: 20 markets (incl. gold XAU, BTC,
ETH), test USDT margin, leverage up to 20x, stop loss / take profit,
liquidation price, PnL, open/close fees (0.05% of notional) behind a
confirmation form, and a **1000 test USDT faucet every 24h** per wallet with
countdown. Every **50,000 USDT of cumulative futures volume** (open +
close notional) grants **10 points once per threshold**, tracked per
wallet with progress shown in Futures and Rewards; positions, history,
points and faucet are isolated per wallet (switching wallets leaks
nothing). **Limit:** no futures contract is deployed on-chain, so this is
labeled local test state on the device only (`src/futures/`, per-wallet
AsyncStorage) with simulated reference prices — nothing is sent on-chain
and there are no real funds.

## Run / verify

```bash
npm install
npx tsc --noEmit          # strict typecheck
npx expo start            # Expo Go / dev client (QR)
npx expo export --platform android   # bundle smoke test
npm run assets            # regenerate icon/splash PNGs (scripts/generate-assets.js)
```

Copy `.env.example` to `.env` to set `EXPO_PUBLIC_ROBINHOOD_RPC_URL` (defaults to the
official Robinhood Chain Testnet RPC, chainId 46630) and, after deployment, the
contract addresses. Contracts are **not deployed on Robinhood Chain Testnet yet**:
all `EXPO_PUBLIC_*_ADDRESS` defaults are empty, so the app runs the labeled
simulation until the Robinhood deployment addresses are filled in. Gas ETH comes
from the official faucet: https://faucet.testnet.chain.robinhood.com

## EAS builds (APK / AAB)

No Android SDK is required locally; builds run on EAS. You need an Expo account
(owner of the project) — not created by this repo.

```bash
npm i -g eas-cli
eas login
eas init                  # creates/links project, writes real projectId into app.json
                          # (replace REPLACE_WITH_EAS_PROJECT_ID)
eas build --platform android --profile preview     # installable APK (internal)
eas build --platform android --profile production  # AAB for Play Store
eas build --platform ios --profile preview         # needs Apple Developer account
```

`eas.json` profiles: `development` (dev client APK), `preview` (APK), `production` (AAB).

## i18n / RTL note

Arabic is default. Layout uses manual direction styles (row-reverse, text alignment)
so AR⇄EN switches apply immediately without restart; `I18nManager.forceRTL` is also set
so native components align after the next app restart.

## Layout

```
App.tsx                 tabs (Trade / Pools / Stake / Launch / Futures / Rewards / Wallet / More) + wallet start gate
src/config/             chains (Robinhood Chain Testnet + mainnet-locked), tokens, contract addresses
src/abi/                factory / pair / router / erc20 / faucet (Uniswap-v2 style)
src/wallet/             crypto (PBKDF2+AES-GCM), SecureStore storage, biometric gate
src/chain/              viem client (on-chain) + demo AMM simulator
src/state/AppContext    app state, actions, activity history, prefs
src/screens/            Onboarding, Swap, Pools, Stake, Launch, Futures, Rewards, Wallet, More, About, Admin, Settings
src/i18n/               ar (default, RTL) + en dictionaries
assets/                 generated icon / splash (TESTNET) / testnet-badge.png + testnet-promo.jpg
```

## Local APK build (no EAS account)

`npx expo prebuild --platform android` has been run; the generated `android/` project
is on disk (gitignored, standard Expo practice — regenerate anywhere with that command).
To build an installable APK locally you need, on the build machine:

- **JDK 17 or 21** (Temurin/OpenJDK) with `JAVA_HOME` set — Gradle 9.4.1 / AGP require 17+.
- **Android SDK** with `ANDROID_HOME` set: platform **android-36** (compile/target SDK 36,
  min SDK 24), build-tools 36.x, platform-tools, and the NDK version pinned by
  `rootProject.ext.ndkVersion` (install via `sdkmanager` or Android Studio).
- Node 24 + `npm install` in this folder.

Then:

```bash
cd android && ./gradlew assembleRelease
# APK: android/app/build/outputs/apk/release/app-release.apk
```

`assembleRelease` uses the generated debug keystore by default in Expo prebuild
projects, which is installable for testing/sideloading; use a real upload keystore
(and `bundleRelease` for an AAB) before any Play Store submission. On a machine with
no JDK/Android SDK the build cannot run — use EAS `preview` profile instead (above).

## Testnet badge & promo image

- `assets/testnet-badge.png` (1200×630, generated by `scripts/generate-assets.js`
  with an embedded 5×7 bitmap font: crowned golden orb + "LUMINASOULS DEX /
  TESTNET / ROBINHOOD CHAIN / TEST FUNDS ONLY / NO REAL VALUE"). A standalone shareable
  copy lives at repo-root `assets/testnet-badge.png`. In-app `TestnetBadge`
  component shows the badge art + «Robinhood Chain Testnet · شبكة اختبار — أموال تجريبية
  بلا قيمة حقيقية» on onboarding, Trade, Stake, Launch, Rewards, Wallet, Pools,
  About, Admin and Settings. Splash screen also carries a TESTNET wordmark.
- Promo image: `apps/mobile/assets/testnet-promo.jpg` (1024×576) carries the
  Robinhood Chain Testnet badge art. The old pre-migration promo art was
  retired with the network move and should be regenerated before sharing.

## About / من نحن + official links

More → About shows ecosystem cards (Lumina Souls NFT — 5,555 glowing souls,
Robinhood Chain, mint soon; LS AI X chat app; this DEX with testnet badge) and
the verified official links (website, LS AI X chat, X @LuminaSoulsNFT, Discord,
GitHub) opening externally. Login is wallet-only (create / recover by seed /
import private key with warning / connect MetaMask or OKX deep links); there is
no email/password anywhere.

## Tokens, routing, fee, SOUL reference price

- Built-in test tokens: SOUL, ETH/WETH, tUSDC (6), tUSDT (6), tDAI (18),
  tWBTC (8), tLINK (18), each with icon/color; picker has search, favorites
  (persisted), balances, and custom-token import by contract address
  (symbol/decimals read via ERC20, persisted locally, removable).
- Demo pools seeded at launch reference **1 SOUL = 1 ETH = 3,000 tUSDC**
  (ETH ref 3,000), 1 SOUL = 0.015 tWBTC, 1 SOUL = 75 tLINK: SOUL/WETH,
  SOUL/tUSDC, SOUL/tUSDT, tUSDC/tUSDT, WETH/tUSDC, SOUL/tWBTC, SOUL/tLINK
  (+ tUSDC/tDAI so tDAI is routable). Price moves with trades; UI warns on
  high price impact (shallow testnet liquidity).
- Multi-hop routing: quotes evaluate direct + via-SOUL/tUSDC/WETH routes and
  pick the best output; the route is shown in the Swap UI and passed to the
  router on-chain.
- **Trading fee 2.5% (250 bps, admin-capped at 500 bps = 5%) to the project
  wallet.** Swap UI shows the current fee % (read from router `feeBps()`
  on-chain; demo 250 or admin-set) and the exact fee amount in the input
  token, labeled «رسوم 2.5% لمحفظة المشروع». Router `getAmountsOut` already
  includes the fee, so quotes match execution; the demo simulator deducts the
  same fee from input before AMM settlement and tracks a simulated
  fees-collected ledger. There is no 0.3% LP fee copy anywhere.
- Faucet UI lists claimable tokens/amounts (defaults: SOUL 2, tUSDC 1000,
  tUSDT 1000, tDAI 1000, tWBTC 0.01, tLINK 50 per claim; on-chain read via
  `getFaucetTokens()` when deployed).

## Stake / Rewards / Daily check-in

Tabs: **Trade, Pools, Stake, Launch, Rewards, Wallet, More** (About, official
links, Admin, Settings network/language/security). Layout is responsive:
content is a centered max-width column that adapts to phone and larger screens.

- **Stake**: tier cards (Flexible 5% APR ×1 pts, 30d 12% ×1.5, 60d 20% ×2,
  90d 30% ×3, 120d 45% ×4), approve→stake SOUL, positions with unlock
  countdown, pending rewards/points, claim rewards/points, unstake with an
  early-penalty modal showing the exact 10% principal penalty + forfeited
  rewards; total staked + rewards pool stats.
- **Rewards**: points balance + history (on-chain `PointsAwarded` events /
  demo log), volume progress to next 10,000 tUSDC = 100 pts, social task
  (follow @LuminaSoulsNFT, submit handle, pending/approved/rejected, 50 pts),
  promo-code redeem («عندي كود») with invalid/expired/full/already-redeemed/
  inactive states, leaderboard (on-chain event aggregation; demo entries
  labeled demo + you).
- **Daily check-in**: 30-day grid (claimed/today, milestones 7/15 = 50 pts,
  day 30 = 100, base 10), streak, «سجّل اليوم», disabled after claim with
  countdown to next UTC midnight, explicit notice that the user pays Robinhood Chain Testnet
  testnet gas and missing a day resets the streak. Demo simulates once per
  real UTC day, labeled.

## Admin (owner only)

Unlocks only when the active wallet equals the configured owner address
(`EXPO_PUBLIC_OWNER_ADDRESS`, default the project deployer wallet; public
address only). In demo mode the Admin screen is a labeled simulation so flows
can be tested without the owner key. Stats: unique users + tx count + volume
from events (pair Swap/Mint/Burn via factory `allPairs`, `TradeReported`,
`Staked`, `CheckedIn`) scanned with chunked `eth_getLogs` from
`EXPO_PUBLIC_DEPLOYMENT_BLOCK`, pools/TVL/reserves, total points issued, total
staked, codes created/redeemed, check-ins total/today, fees collected per
token (`FeeCollected` events), launchpad stats. Actions: faucet pause/unpause,
factory `setFeeTo`, router `setFeeBps` (UI validates ≤500), promo-code creation
(high-entropy `LS-XXXX-XXXX-XXXX` from `expo-crypto`, keccak256 hash on-chain,
shown once + copy/share, local AsyncStorage admin list synced with `getCode`,
deactivate), pending social claims approve/reject, manual points award,
check-in schedule + staking APR editing, launchpad pause / project fee /
creation fee / presale-cancel moderation.

Security notes (by design):

- **Plaintext promo codes are unrecoverable from chain** — only the keccak256
  hash is stored; the admin list keeps the plaintext locally on the admin
  device only. Losing it means the code can only be deactivated, not recovered.
- **A redeem transaction reveals the code publicly** in calldata; anyone
  watching can front-run remaining redemptions. Treat codes as first-come
  giveaways; mitigation is high entropy + redemption caps + short expiry.
- **User counts = unique on-chain addresses** seen in scanned events, not
  people; a proper indexer is future work. Without `EXPO_PUBLIC_DEPLOYMENT_BLOCK`
  the scan covers a bounded recent window (last 100k blocks).

## Launchpad (token factory + presales)

Launch tab: browse presales (token/logo from metadata, soft/hard-cap progress,
raised ETH, participants, countdown, status badge), presale detail (contribute
with estimated tokens, your contribution, claim/refund/finalize/cancel by
state+role, liquidity/lock/fee info), create-token wizard (name/symbol/supply/
logo URL/description, creation fee shown), create-presale wizard (my token or
pasted address, tokens-per-ETH + listing rate with implied ETH/tUSDC price,
soft/hard cap, min/max, start offset + duration, liquidity %, LP lock days,
tokens-required summary + approval step), My launches + My contributions.
After finalize the token appears in the Swap picker and Pools (demo: local
pool created at listing rate; on-chain: launched-token registry read from
`TokenCreated` events).

## Standard DEX features

SVG price chart on Swap + Pool detail (on-chain: pair `Sync` reserve
snapshots; demo: simulated history, labeled), token search + favorites,
trending pools (by TVL), recent trades feed (on-chain Swap events / demo
trades), pool APY/volume/TVL, Wallet portfolio (holdings value in tUSDC
terms, LP positions, staking + points summary), tx history with status +
Robinhood Chain explorer links, slippage + deadline settings, price-impact warning,
minimum-received display.

## Demo vs on-chain (new features) + assumptions to verify

Demo mode (any required address zero) simulates locally and labels everything:
points/volume thresholds from demo swaps (tUSDC terms), staking with the same
APR/tier math in real time (no acceleration; staking points formula
1 pt/day per 100 SOUL × multiplier), check-in streak, social claim
(auto-pending; approve/reject in demo Admin), admin-created demo codes
redeemable in Rewards, seeded sample presales in upcoming/active/success/
failed/finalized states with full create/contribute/claim/refund/finalize
flow, simulated admin stats/fees. On-chain paths use the exact agreed ABIs
(`LuminaPoints`, `LuminaStaking`, `DailyCheckIn`, `TokenFactory`, `Launchpad`)
and the mainnet lock applies to stake/rewards/check-in/redeem/launch txs too.

Assumptions coded best-effort because the parallel contract interface did not
specify them — **verify against deployed ABIs before mainnet-style reliance**:
`PointsAwarded` reason type (log aggregation tries string/bytes32/uint8/none
signatures), `TradeReported`/`Staked`/`CheckedIn`/`Contributed`/`Finalized`
event shapes, manual award function name `awardPoints(address,uint256)`,
`getPresale` tuple field order, admin setters `pause/unpause`,
`setProjectFeeBps`, `setCreationFee`, and `unstake(id, acceptEarlyPenalty)`
boolean meaning. Env vars: `EXPO_PUBLIC_POINTS_ADDRESS`,
`EXPO_PUBLIC_STAKING_ADDRESS`, `EXPO_PUBLIC_CHECKIN_ADDRESS`,
`EXPO_PUBLIC_TOKEN_FACTORY_ADDRESS`, `EXPO_PUBLIC_LAUNCHPAD_ADDRESS`,
`EXPO_PUBLIC_LOCKER_ADDRESS`, `EXPO_PUBLIC_DEPLOYMENT_BLOCK`,
`EXPO_PUBLIC_OWNER_ADDRESS`, plus per-token addresses (see `.env.example`).
WalletConnect remains a documented stub; external wallets are MetaMask/OKX
deep-link view-only until a Project ID + dev build are provided.

## Optional encrypted Google Drive backup (setup)

Google is **not** a sign-in. Drive is touched only when the user explicitly
chooses the optional encrypted backup (Settings or start-screen restore):
scope `https://www.googleapis.com/auth/drive.appdata` only, no profile,
name or email requested or stored, access token memory-only.

The wallet secret is encrypted **on-device** with a user-chosen backup
password (PBKDF2-HMAC-SHA256 210k + AES-256-GCM) and uploaded to Drive
`appDataFolder` (`lsaix-wallet-backup.json`, ciphertext + KDF params +
public meta only). Google cannot decrypt it; wrong password = no restore;
keep the written recovery phrase too. Restore: choose Drive restore →
authorize Drive → enter backup password → decrypt locally → saved as the
local wallet.

OAuth setup: web OAuth client with authorized redirect URI
`https://dex.luminasouls.xyz/oauth2redirect.html` (bridge page forwards into
the app deep link `xyz.luminasouls.dex://oauthredirect`);
`EXPO_PUBLIC_GOOGLE_CLIENT_ID` overrides the baked-in web client ID.
Consent-screen identity is company only: app name **LuminaSouls DEX**,
support email `support@luminasouls.xyz`, authorized domain
`luminasouls.xyz`. Never use a personal email in the consent screen, app
UI, or docs.
