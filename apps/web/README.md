# LuminaSouls DEX — Web App

Responsive web app for the LuminaSouls DEX. **Robinhood Chain Testnet only**
(chainId `46630`, RPC `https://rpc.testnet.chain.robinhood.com`, explorer
`https://explorer.testnet.chain.robinhood.com`, gas faucet
`https://faucet.testnet.chain.robinhood.com`, gas currency ETH);
trading/value transfer on any other network is hard-locked
(`assertTradingChain` guards every write path). Contracts are deployed
on Robinhood Chain Testnet (deployment block 168414804); their public
addresses are the baked-in defaults in `src/config/index.ts` and may be
overridden via `VITE_*` env vars on a future redeployment.
Arabic RTL by default with an English toggle. Purple/gold cosmic brand,
matching the mobile app's design tokens.

No seed phrases or private keys are ever handled on web — the built-in wallet
lives in the mobile app; web connects an external browser wallet
(MetaMask / OKX via EIP-1193) or runs in demo mode with no wallet at all.
WalletConnect is intentionally not bundled (needs a project id + heavy deps);
injected wallets cover desktop and in-wallet mobile browsers.

## Run

```bash
cd apps/web
npm install
npm run dev        # Vite dev server
npm run build      # tsc --noEmit && vite build  -> dist/
npm run preview    # preview the production build
```

## Demo mode vs on-chain

Only if contract addresses are explicitly overridden to zero does the app run a **local
AMM simulator** persisted in `localStorage`, clearly labeled
«وضع تجريبي — محاكاة» everywhere relevant:

- Tokens SOUL / ETH / WETH / tUSDC / tUSDT / tDAI / tWBTC / tLINK (+ demo
  launch tokens), pools seeded at **1 SOUL = 1 ETH = 3,000 tUSDC**
  (ETH ref 3,000), 2.5% fee to the project wallet shown in swap, multi-hop
  quotes, add/remove liquidity, faucet (1h cooldown).
- Staking tiers flex/30/60/90/120 days, APR 5/12/20/30/45%, points
  multipliers ×1/×1.5/×2/×3/×4, early-exit 10% penalty.
- Points: 100 per 10,000 tUSDC volume, 50 for following @LuminaSoulsNFT
  (claim + admin review), promo codes, daily check-in streak grid
  (days 1–6: 10, days 7 & 15: 50, day 30: 100; missing a day restarts).
- Launchpad: browse/create token/create presale/contribute/claim/refund/
  finalize-and-list, leaderboard, SVG price chart, recent trades, trending
  pools, token search/favorites, portfolio, tx history.
- Admin: stats + promo-code creation. Owner gate = connected address equals
  the owner address; in demo mode a clearly-labeled demo-admin toggle
  previews the panel.

With the deployed addresses (the default; see `.env.example`), reads use
viem public-client calls (balances, reserves, `getAmountsOut`, `feeBps`,
points, staking positions, check-in streak, presales) and writes go through
the injected wallet (approve → swap/liquidity/stake/check-in/redeem/
contribute/claim/refund/finalize, faucet claim, admin code creation + fee
setting). ABIs live in `src/abi/` and mirror the mobile app / contracts.

## Configuration

Copy `.env.example` to `.env` only to override the deployed public addresses:

```bash
VITE_ROBINHOOD_RPC_URL=https://rpc.testnet.chain.robinhood.com
VITE_OWNER_ADDRESS=0x42633262a611ca54ef0c1b984fe822cb9a3af38c
VITE_FACTORY_ADDRESS=0x05a825f522d25b81fa1103b0d83dccd0eff3316d
VITE_ROUTER_ADDRESS=0x1539d8dcb05a591bc5e3378920db7b5fc86b5dcf
# … faucet, faucetV2, soul, weth, tusdc, tusdt, tdai, twbtc, tlink,
# points, staking, checkin, tokenFactory, launchpad, locker, moderation,
# escrow, badges, futures, fusdt (all VITE_<NAME>_ADDRESS), plus
# VITE_DEPLOYMENT_BLOCK=168414804
```

Core DEX is considered deployed when factory + router are set; rewards /
staking / check-in / launchpad activate with their own addresses.
**Never** put keys or secrets in `.env` — only public addresses and RPC URLs.

## Deploy (static)

The build is fully static with relative asset paths and hash routing, so it
works on any static host with no rewrites — e.g. `dex.luminasouls.xyz`:

```bash
npm run build
# upload dist/ to your static host (Cloudflare Pages, Netlify, S3, nginx…)
```

nginx example:

```nginx
server {
  listen 443 ssl;
  server_name dex.luminasouls.xyz;
  root /var/www/lsaix-dex-web/dist;
  index index.html;
  location / {
    try_files $uri $uri/ /index.html;
    add_header Cache-Control "public, max-age=3600";
  }
  location /assets/ {
    add_header Cache-Control "public, max-age=31536000, immutable";
  }
}
```

## Layout / responsive

- Design tokens in `src/styles/tokens.css` (colors, 4/8/12/16/24/32 spacing,
  radius, type scale, shadows/glows); components use tokens only.
- Desktop ≥1024px: top nav, multi-column dashboards (swap card + side
  chart/stats, pools table, admin grid). Tablet 640–1023px: 2 columns.
  Phone <640px: single column, bottom tab bar, ≥44px touch targets.
- No horizontal overflow: `border-box` everywhere, `minmax(0,1fr)` grids,
  `min-width:0` flex children, tables scroll inside their wrapper,
  `overflow-x: clip` on body.

## Structure

```
src/config/    chains, contracts (env), tokens, official links, owner
src/abi/       Router/Factory/Pair/ERC20/Faucet/Points/Staking/CheckIn/
               TokenFactory/Launchpad ABIs
src/i18n/      Arabic + English dictionaries (dir=rtl/ltr switching)
src/lib/       demo simulator, EIP-1193 wallet, viem on-chain reads/writes
src/state/     AppContext (lang, hash routing, wallet, demo state, toasts)
src/components/ token picker, chart (SVG), badges, states
src/pages/     Home, Trade, Pools, Stake, Launch, Rewards, Wallet,
               About (من نحن), Admin, Settings
public/        favicon + brand images
```

Official links: https://luminasouls.xyz ·
https://app.lsaix.luminasouls.xyz · https://x.com/LuminaSoulsNFT ·
https://discord.gg/6QXdVPdpK6 · https://github.com/LuminaSouls


## Security headers (production hosting)

`index.html` ships a CSP `<meta>` tag as a baseline, but several protections
only work as real HTTP response headers. Configure your static host / nginx
with at least:

```
Content-Security-Policy: default-src 'self'; script-src 'self' https://accounts.google.com/gsi/client; style-src 'self' 'unsafe-inline'; img-src 'self' https: data:; font-src 'self' data:; connect-src 'self' https://rpc.testnet.chain.robinhood.com https://ethereum-rpc.publicnode.com https://accounts.google.com https://oauth2.googleapis.com https://www.googleapis.com; frame-src https://accounts.google.com; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'
X-Content-Type-Options: nosniff
Referrer-Policy: no-referrer
Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()
Strict-Transport-Security: max-age=31536000; includeSubDomains
Cross-Origin-Opener-Policy: same-origin
```

Notes:
- Tighten `connect-src` to your exact RPC origin(s) as above (the meta tag
  allows any `https:` because the RPC URL is build-time configurable).
- `frame-ancestors 'none'` prevents clickjacking (cannot be set via meta).
- Serve over HTTPS only; never put keys/seeds in `VITE_*` env vars — they are
  public in the bundle. Web uses an external wallet only.
- Moderation/escrow: `VITE_MODERATION_ADDRESS` / `VITE_ESCROW_ADDRESS`.
  Confiscated platform-custodied assets go to escrow pending appeal.


## Sign in with Google + encrypted cloud backup (setup)

Google sign-in is profile/session convenience only — trading, staking and
presales always require the external wallet's signature, and the web app
never asks for a seed/private key. Until `VITE_GOOGLE_CLIENT_ID` is set the
Google button shows a "setup needed" state (no fake login).

1. Google Cloud Console → APIs & Services → enable **Google Drive API**.
2. OAuth consent screen: External; scopes `openid`, `email`, `profile`,
   `https://www.googleapis.com/auth/drive.appdata` (Drive scope requested
   incrementally only when enabling cloud backup).
3. Credentials → OAuth client ID → **Web application**:
   - Authorized JavaScript origins: `https://dex.luminasouls.xyz`,
     `http://localhost:5173` (dev)
   - Authorized redirect URIs: `https://dex.luminasouls.xyz/`,
     `http://localhost:5173/` (GIS button flow is origin-based; add these
     for completeness)
   - Put the client ID in `VITE_GOOGLE_CLIENT_ID`.
4. CSP must allow GIS: `script-src https://accounts.google.com/gsi/client`,
   `frame-src https://accounts.google.com`,
   `connect-src https://accounts.google.com https://oauth2.googleapis.com
   https://www.googleapis.com` (already in `index.html` meta + header
   example above).

The ID token is decoded client-side for profile display only; a future
backend must verify it server-side before trusting `sub`. Wallet linking:
external wallet `personal_sign` of the linking message; links stored
locally keyed by Google `sub` (one Google → many wallets; one wallet →
one Google, relink needs fresh signature; unlink needs signature).
Access tokens are memory-only.

Encrypted cloud backup (web): wallet-link records only — never a seed —
password-encrypted in-browser (PBKDF2-HMAC-SHA256 210k + AES-256-GCM,
WebCrypto) into Drive `appDataFolder` (`lsaix-web-links-backup.json`).
Google cannot decrypt it. Seed backup/restore is in the mobile app, where
the phrase is encrypted on-device with the PIN before upload.

OAuth consent screen identity (company only): app name **LuminaSouls DEX**,
official logo, homepage `https://dex.luminasouls.xyz`, support email
`support@luminasouls.xyz`, authorized domain `luminasouls.xyz`. Never use a
personal email in the consent screen, app UI, or docs; a user's Google
email appears only in their own private profile.
