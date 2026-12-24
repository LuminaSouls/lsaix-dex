# نشر العقود على Robinhood Chain testnet

> تم النشر في 2026-12-24 (بلوك 168414804) من محفظة المشروع
> `0x42633262a611ca54ef0c1b984fe822cb9a3af38c`، وهي المالك و`feeTo`.
> العناوين في `contracts/deployments/robinhoodTestnet.json` وموصّلة بالويب
> والموبايل، وصفحة النشر أُغلقت تحويلًا للمنصة.
> انظر [محفظة المشروع](project-wallet.md).

## المتطلبات

- Node.js 20+ وnpm.
- محفظة نشر المشروع فيها ETH تجريبي على Robinhood Chain testnet (الحالية 0.2 ETH؛ بذرة
  السيولة الافتراضية 0.1 ETH إجمالًا والباقي لرسوم النشر).
- رابط RPC لشبكة Robinhood Chain testnet.

## الخطوات

```bash
cd contracts
npm install
cp .env.example .env   # املأ ROBINHOOD_RPC_URL وDEPLOYER_PRIVATE_KEY بنفسك
npx hardhat compile
npx hardhat test       # لازم كل الاختبارات تنجح قبل النشر
npx hardhat run scripts/deploy.ts --network robinhoodTestnet
```

السكربت:

1. يتحقق أن `chainId == 46630` ويرفض النشر على أي شبكة أخرى.
2. ينشر: WETH، SOUL، tUSDC، Factory، Router، Faucet، LuminaPoints،
   LuminaStaking، DailyCheckIn، ويربطها (Router مبلّغ نقاط، والستيك
   والتسجيل اليومي مانحا نقاط) ويموّل مجمع مكافآت الستيك.
3. يضبط `feeTo` على محفظة المشروع.
4. ينشئ المجمعات: SOUL/tUSDC وSOUL/WETH وtUSDC/WETH.
5. يبذر سيولة أولى في كل مجمع (الكميات قابلة للضبط من متغيرات البيئة —
   انظر `contracts/.env.example`).
6. يموّل الصنبور بتوكنات SOUL وtUSDC.
7. يكتب العناوين ورقم كتلة النشر في `contracts/deployments/robinhoodTestnet.json`
   ويطبع ملخصًا.

## بعد النشر

1. انسخ العناوين من `contracts/deployments/robinhoodTestnet.json` إلى
   `packages/shared/robinhood-addresses.json` وإلى إعدادات التطبيق
   (`apps/mobile/src/config/`). عندها يخرج التطبيق من وضع المحاكاة تلقائيًا.
2. تحقق من العقود على Etherscan Robinhood Chain testnet (اختياري لكنه مهم للثقة):
   `npx hardhat verify --network robinhoodTestnet <address> <constructor args...>`.
3. جرّب من التطبيق: مطالبة الصنبور، مبادلة صغيرة، إضافة/سحب سيولة،
   وتأكد من ظهور المعاملات على مستكشف Robinhood Chain testnet.
4. احفظ نسخة من `deployments/robinhoodTestnet.json` في الريبو (عناوين عامة فقط،
   آمنة للنشر).

## تجربة محلية قبل Robinhood Chain testnet

نفس السكربت يعمل على شبكة Hardhat المحلية للتجربة دون أي ETH:

```bash
npx hardhat run scripts/deploy.ts --network hardhat
```

ويكتب `deployments/local.json` (مستثنى من Git).

## العقود المنشورة على Robinhood Chain testnet (حي)

نُشرت العقود على Robinhood Chain testnet في 2026-12-24، بلوك النشر **168414804**،
المالك ومستلم الرسوم محفظة المشروع `0x42633262a611ca54ef0c1b984fe822cb9a3af38c`،
رسوم المنصة 2.5% بـSOUL (250 bps). التطبيق والويب موصّلان بهذه العناوين ويعملان
في الوضع الحي على Robinhood Chain testnet. تم التحقق على السلسلة من وجود كود
للعقود الـ22 والمسابح الـ7 كلها.

| العقد | العنوان |
|---|---|
| WETH | [0xe51d6f4c933fca9e68cde22c364f8ef0fda7b5e8](https://explorer.testnet.chain.robinhood.com/address/0xe51d6f4c933fca9e68cde22c364f8ef0fda7b5e8) |
| SoulToken | [0x8e7f514b6184546bcafd5e71ec29ea3ccc9a15bb](https://explorer.testnet.chain.robinhood.com/address/0x8e7f514b6184546bcafd5e71ec29ea3ccc9a15bb) |
| TestUSDC | [0xbd24806aeec0a85c7430dc7760b8bcdd29fbbf6e](https://explorer.testnet.chain.robinhood.com/address/0xbd24806aeec0a85c7430dc7760b8bcdd29fbbf6e) |
| TestUSDT | [0x3e5d0c1a9bf84ab380f7f7fcbf9e1b471ae8e5ef](https://explorer.testnet.chain.robinhood.com/address/0x3e5d0c1a9bf84ab380f7f7fcbf9e1b471ae8e5ef) |
| TestDAI | [0x248f2e7de84b47d8abb07796543712c115f31208](https://explorer.testnet.chain.robinhood.com/address/0x248f2e7de84b47d8abb07796543712c115f31208) |
| TestWBTC | [0x521b88df8c2c73453f68519a32d46aa708848183](https://explorer.testnet.chain.robinhood.com/address/0x521b88df8c2c73453f68519a32d46aa708848183) |
| TestLINK | [0xa68a78671dcaa43242a9748a4fca329b77482d07](https://explorer.testnet.chain.robinhood.com/address/0xa68a78671dcaa43242a9748a4fca329b77482d07) |
| LuminaFactory | [0x05a825f522d25b81fa1103b0d83dccd0eff3316d](https://explorer.testnet.chain.robinhood.com/address/0x05a825f522d25b81fa1103b0d83dccd0eff3316d) |
| LuminaRouter | [0x1539d8dcb05a591bc5e3378920db7b5fc86b5dcf](https://explorer.testnet.chain.robinhood.com/address/0x1539d8dcb05a591bc5e3378920db7b5fc86b5dcf) |
| LuminaPoints | [0xfaa1198ba1260dc5832669f309be3ff30ee7d7ed](https://explorer.testnet.chain.robinhood.com/address/0xfaa1198ba1260dc5832669f309be3ff30ee7d7ed) |
| LuminaStaking | [0xf9faad7bc8f1d184b6fe23d3587f4c64842b17f3](https://explorer.testnet.chain.robinhood.com/address/0xf9faad7bc8f1d184b6fe23d3587f4c64842b17f3) |
| DailyCheckIn | [0x29ad95a0b464078994d7ef8a76289924ec89ded4](https://explorer.testnet.chain.robinhood.com/address/0x29ad95a0b464078994d7ef8a76289924ec89ded4) |
| Faucet | [0x616e7d0b53f147051604bb2d84ba867b58847c65](https://explorer.testnet.chain.robinhood.com/address/0x616e7d0b53f147051604bb2d84ba867b58847c65) |
| TokenFactory | [0x224a7a7f48928ed8b96e13569778fbf77ded9c74](https://explorer.testnet.chain.robinhood.com/address/0x224a7a7f48928ed8b96e13569778fbf77ded9c74) |
| LpLocker | [0xef3a82f83375c5430c49cb759f9c65fb278e3eaf](https://explorer.testnet.chain.robinhood.com/address/0xef3a82f83375c5430c49cb759f9c65fb278e3eaf) |
| Launchpad | [0x091e9a04aad767a7d89ddc667711a94352891981](https://explorer.testnet.chain.robinhood.com/address/0x091e9a04aad767a7d89ddc667711a94352891981) |
| Moderation | [0xafd122e295cdb5057662e80c0a9b583b60ae593a](https://explorer.testnet.chain.robinhood.com/address/0xafd122e295cdb5057662e80c0a9b583b60ae593a) |
| ConfiscationEscrow | [0x5328030dc0c4a7b23e3e868cd81cc3427a6c8987](https://explorer.testnet.chain.robinhood.com/address/0x5328030dc0c4a7b23e3e868cd81cc3427a6c8987) |
| LuminaBadges | [0x2476a53e4ba803165b1c3d23dc9c10d510e7ebdb](https://explorer.testnet.chain.robinhood.com/address/0x2476a53e4ba803165b1c3d23dc9c10d510e7ebdb) |
| FaucetV2 | [0x5c2ea80cd39c1f5d1964ac7bbd351d4a07430f53](https://explorer.testnet.chain.robinhood.com/address/0x5c2ea80cd39c1f5d1964ac7bbd351d4a07430f53) |
| FuturesUSDT | [0xbab60ebf901a9ac8369404b11e3319891e8b8ae9](https://explorer.testnet.chain.robinhood.com/address/0xbab60ebf901a9ac8369404b11e3319891e8b8ae9) |
| LuminaFutures | [0xAE38c944969E9297083d1792aaA73fA4A00efD15](https://explorer.testnet.chain.robinhood.com/address/0xAE38c944969E9297083d1792aaA73fA4A00efD15) |

| المجمع | العنوان |
|---|---|
| SOUL/WETH | [0x32387680e5f397589f81b04cb3c357dbad7b3b0c](https://explorer.testnet.chain.robinhood.com/address/0x32387680e5f397589f81b04cb3c357dbad7b3b0c) |
| SOUL/tUSDC | [0xfc0ecebed20ab4fb28ce647c2b19150e833aabed](https://explorer.testnet.chain.robinhood.com/address/0xfc0ecebed20ab4fb28ce647c2b19150e833aabed) |
| SOUL/tUSDT | [0xfc479ffc966cf66859b48c17962d0de53e237eb9](https://explorer.testnet.chain.robinhood.com/address/0xfc479ffc966cf66859b48c17962d0de53e237eb9) |
| tUSDC/tUSDT | [0xf819e0dfcb3adc08d0fdb1d3eddca1cd27f23e82](https://explorer.testnet.chain.robinhood.com/address/0xf819e0dfcb3adc08d0fdb1d3eddca1cd27f23e82) |
| WETH/tUSDC | [0xffd3183c606df48c36e25b105f55277197bba4e6](https://explorer.testnet.chain.robinhood.com/address/0xffd3183c606df48c36e25b105f55277197bba4e6) |
| SOUL/tWBTC | [0xe9e664e6dc02138c607c3192e04906cc2bd2d395](https://explorer.testnet.chain.robinhood.com/address/0xe9e664e6dc02138c607c3192e04906cc2bd2d395) |
| SOUL/tLINK | [0x09a2b171e96a1f5effe8fe52e2954390087fcd8d](https://explorer.testnet.chain.robinhood.com/address/0x09a2b171e96a1f5effe8fe52e2954390087fcd8d) |
