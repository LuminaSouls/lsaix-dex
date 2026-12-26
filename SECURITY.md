# Security Policy

LuminaSouls DEX is currently a **Robinhood Chain testnet testnet** platform. Contracts have
not yet had a third-party audit; mainnet trading is locked in the apps until
one is completed.

## Reporting a vulnerability

Please report security issues privately — do **not** open a public issue with
exploit details for an unpatched vulnerability.

- Support email: support@luminasouls.xyz
- X: [@LSLabsHQ](https://x.com/LSLabsHQ) (DM)
- Discord: https://discord.gg/6QXdVPdpK6 (message a moderator)

Include: affected contract/app version, reproduction steps, and impact.
We will acknowledge, fix, and credit reporters who wish to be named after the
fix ships.

## Scope

- `contracts/` — AMM, points, staking, check-in, launchpad, moderation,
  confiscation escrow.
- `apps/mobile/`, `apps/web/` — wallet handling, input validation, admin
  gating.

## Out of scope

- Testnet token value, demo-mode simulation data, social engineering,
  vulnerabilities in third-party dependencies without a platform-specific
  exploit path (report those upstream, tell us too).

## Admin powers disclosure

See [docs/TRANSPARENCY.md](docs/TRANSPARENCY.md) for exactly what the owner
wallet can and cannot do, including ban/confiscation escrow and the appeal
guarantee.
