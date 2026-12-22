# Google-only sign-in, admin email, Connect Wallet, release signing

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
  `940494595333-avr6l7p8s5suv1g4sgq5eh0c0a5m4t9s.apps.googleusercontent.com`
  (package `xyz.luminasouls.dex` + release signing SHA-1 `FE:28:…`)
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

## Connect Wallet
After Google sign-in, **Connect Wallet** (Home, Wallet, Settings; web header)
lists MetaMask, OKX Wallet, Trust Wallet, Coinbase Wallet, Binance Wallet
and WalletConnect.
- Web: connects for real through the injected browser wallet
  (MetaMask/OKX/etc.); if none is installed the row opens the install page.
- Mobile: each row opens the wallet app via deep link; the address is then
  pasted to connect/link it (watch-only) to the Google account, and can be
  disconnected. Trading signs with the automatic Google wallet.
- WalletConnect needs a Project ID (`EXPO_PUBLIC_WALLETCONNECT_PROJECT_ID`);
  until configured it is labeled "coming soon" rather than faking a QR flow.

## Release signing (stable key)
A fixed release keystore lives **outside** this repo, at
`~/workspace/lsaix-dex-signing2/` on the build machine (SHA-1 `FE:28:…`,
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
