# Google-only sign-in, admin email, automatic wallet, release signing

## Sign-in (mobile)
- The only sign-in is **Continue with Google** (`expo-auth-session/providers/google`,
  ID-token flow). There is no PIN gate, manual wallet creation, seed import,
  or guest mode in the UI anymore — that flow could get stuck.
- After Google succeeds, a wallet is **created automatically** the first time
  for that Google account and stored encrypted in SecureStore, keyed by a
  hash of the Google `sub` id (`provisionGoogleWallet` in
  `apps/mobile/src/wallet/storage.ts`). Signing in again with the same
  account reopens the same wallet; a different account gets its own.
  Sign-out clears the session and returns to the Google screen.
- The seed phrase is viewable/copyable in Settings (biometric-gated) as an
  optional backup — it is not a login gate.
- Default language is **English**; 12 languages are available (Arabic RTL
  plus Español, Français, Deutsch, Português, Русский, Türkçe, 中文,
  日本語, 한국어, हिन्दी) on the login screen, in the ☰ drawer, or in
  Settings, and the choice persists.

## Google OAuth client IDs — configured ✅
Google Cloud project: **`luminasouls-dex`**. OAuth consent screen is
**In production** (published; any Google user can sign in, basic
openid/email/profile scopes only).
`apps/mobile/app.json` → `expo.extra` is filled with the public client IDs
(safe to publish; they are identifiers, not secrets):
- `googleAndroidClientId` — Android OAuth client
  `940494595333-f8nk6k9l8e5a6d2c9a9v7bg2h2j4eq7q.apps.googleusercontent.com`
  (package `xyz.luminasouls.dex` + EC release signing SHA-1 `81:5B:…`)
- `googleWebClientId` — Web OAuth client (also the web app default)
- `googleIosClientId` — not created yet (iOS later; Android is unaffected)

`apps/mobile/src/auth/google.ts` reads these IDs, so
`googleConfigured()` is true on Android and the "setup needed" message no
longer appears. App scheme: `xyz.luminasouls.dex`.

## Admin by email
The project owner's Google email unlocks the Admin UI in addition to the
owner wallet. The email is **never stored in plaintext** in this public
repo — only its SHA-256 hash (trimmed, lower-cased) in
`apps/mobile/src/config/admin.ts` (mobile) and the web app context.
On-chain admin writes still require the owner wallet signature; the
contracts enforce `onlyOwner` regardless of the UI check.

## Wallet (Google only — no Connect Wallet)
There is **no Connect Wallet** anywhere (mobile or web). Signing in with
Google provisions the automatic in-app wallet; its address and balances
are what the header, ☰ drawer and Wallet screen show, and every
transaction is confirmed in the in-app wallet-style confirmation sheet
(platform fee in SOUL and Robinhood Chain testnet ETH network fee on separate lines)
before it is sent on-chain.

## Release signing (stable key)
A fixed release keystore lives **outside** this repo, at
`~/workspace/lsaix-dex-signing3/` on the build machine (EC key, SHA-1 `81:5B:…`,
matching the Android OAuth client above). CI uses it when these
GitHub Actions secrets exist, and falls back to debug signing otherwise:
- `ANDROID_KEYSTORE_BASE64`
- `ANDROID_KEYSTORE_PASSWORD`
- `ANDROID_KEY_ALIAS`
- `ANDROID_KEY_PASSWORD`

Never commit the keystore or its passwords.

## Verification
- `cd apps/mobile && npm run check:all` — 21 logic checks (trading, staking,
  points/codes, check-in, launchpad, badges, moderation/escrow, leaderboard
  draw, admin-email hash, wallet provisioning primitives).
- `node apps/mobile/scripts/e2e-local.mjs` against `npx hardhat node` —
  real viem transactions: deploy, seed pool, swap buy/sell, stake,
  claimRewards, claimStakingPoints, unstake, all receipts successful.
- Version stays **1.0.0**.
