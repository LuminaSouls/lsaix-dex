# Contributing

Thanks for helping build LuminaSouls DEX. The platform is testnet-first:
Ethereum Sepolia only, mainnet trading locked until an external audit.

## Setup

```bash
# Contracts
cd contracts && npm install && npx hardhat compile && npx hardhat test

# Mobile app
cd apps/mobile && npm install && npx tsc --noEmit && npx expo start

# Web app
cd apps/web && npm install && npm run dev
```

## Rules

- Never commit `.env` files, private keys, seed phrases, keystores, or
  server credentials. `.gitignore` covers these; keep it that way.
- Contract changes need tests, including adversarial cases for anything
  touching funds, points, moderation, or escrow.
- Keep Arabic RTL + English i18n in sync for new UI strings.
- Fees/admin powers changes must update `docs/TRANSPARENCY.md` in the same PR.
- Security issues: see [SECURITY.md](SECURITY.md) — report privately first.

## Pull requests

Small, focused PRs with a clear description and test results. CI runs
contract tests and mobile/web typechecks.
