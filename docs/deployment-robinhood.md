# نشر العقود على Robinhood Chain testnet

> النشر لم يتم بعد. محفظة المشروع جاهزة ومموّلة: `0x42633262a611ca54ef0c1b984fe822cb9a3af38c` (0.2 Robinhood Chain testnet ETH)،
> وهي المالك و`feeTo`. التوقيع على النشر بيد صاحب المشروع.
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

نُشرت العقود على Robinhood Chain testnet في 2026-12-22، بلوك النشر **12391590**،
المالك ومستلم الرسوم محفظة المشروع `0x42633262a611ca54ef0c1b984fe822cb9a3af38c`،
رسوم المنصة 2.5% بـSOUL (250 bps). التطبيق والويب يعملان الآن في الوضع الحي على Robinhood Chain testnet.

| العقد | العنوان |
|---|---|
| ConfiscationEscrow | [0x4bc89c1daaebc71f1fe873221dfbd0b71ebc11c6](https://robinhoodTestnet.etherscan.io/address/0x4bc89c1daaebc71f1fe873221dfbd0b71ebc11c6) |
| DailyCheckIn | [0xb6586f11f522551c483c18d1b7c51fd5c3df9d86](https://robinhoodTestnet.etherscan.io/address/0xb6586f11f522551c483c18d1b7c51fd5c3df9d86) |
| Faucet | [0xae33da00b188cd4809558caf52566d4278b61bc7](https://robinhoodTestnet.etherscan.io/address/0xae33da00b188cd4809558caf52566d4278b61bc7) |
| Launchpad | [0x421fb94857da93592ec5fdfe790cad92d060894c](https://robinhoodTestnet.etherscan.io/address/0x421fb94857da93592ec5fdfe790cad92d060894c) |
| LpLocker | [0x1b9528ccb4c590fee8984a70f5df0f0b4df41977](https://robinhoodTestnet.etherscan.io/address/0x1b9528ccb4c590fee8984a70f5df0f0b4df41977) |
| LuminaBadges | [0xafd9feb6122ea93f0c730867db80a571e21f75b4](https://robinhoodTestnet.etherscan.io/address/0xafd9feb6122ea93f0c730867db80a571e21f75b4) |
| LuminaFactory | [0xcd1b0c2149b666ac0f3fe7d6d8691d567cd61f8a](https://robinhoodTestnet.etherscan.io/address/0xcd1b0c2149b666ac0f3fe7d6d8691d567cd61f8a) |
| LuminaPoints | [0x7dd620131e02c56b3d46a5c318d5df9f890d2d09](https://robinhoodTestnet.etherscan.io/address/0x7dd620131e02c56b3d46a5c318d5df9f890d2d09) |
| LuminaRouter | [0xa929cfec0bc4a4d99644c5b6d08536aecb2aebf5](https://robinhoodTestnet.etherscan.io/address/0xa929cfec0bc4a4d99644c5b6d08536aecb2aebf5) |
| LuminaStaking | [0xc566db31f9a89c91f5b7da4a52ec69c0f7617f47](https://robinhoodTestnet.etherscan.io/address/0xc566db31f9a89c91f5b7da4a52ec69c0f7617f47) |
| Moderation | [0x03bcac6e3204b9f7abd4d44830d959c902db6447](https://robinhoodTestnet.etherscan.io/address/0x03bcac6e3204b9f7abd4d44830d959c902db6447) |
| SoulToken | [0x1a0b384566ecfcca6b155e5485f8ea368dce333a](https://robinhoodTestnet.etherscan.io/address/0x1a0b384566ecfcca6b155e5485f8ea368dce333a) |
| TestDAI | [0x86c693c92b1f30991d214e734329da82ceac0b38](https://robinhoodTestnet.etherscan.io/address/0x86c693c92b1f30991d214e734329da82ceac0b38) |
| TestLINK | [0xd31fe3f33686bc202b244b64e5a11e1a8abda838](https://robinhoodTestnet.etherscan.io/address/0xd31fe3f33686bc202b244b64e5a11e1a8abda838) |
| TestUSDC | [0x097041a10d64af2e9ce726f5b4a07e4f73bd945b](https://robinhoodTestnet.etherscan.io/address/0x097041a10d64af2e9ce726f5b4a07e4f73bd945b) |
| TestUSDT | [0xa6a4ce50e5940ae45eadc2525d0243e198d00e34](https://robinhoodTestnet.etherscan.io/address/0xa6a4ce50e5940ae45eadc2525d0243e198d00e34) |
| TestWBTC | [0x671914a0f6d3376846edf93b628ae1b9d45067ab](https://robinhoodTestnet.etherscan.io/address/0x671914a0f6d3376846edf93b628ae1b9d45067ab) |
| TokenFactory | [0xd641ace8b8a4bbe47919b4e45756163f1fe544bb](https://robinhoodTestnet.etherscan.io/address/0xd641ace8b8a4bbe47919b4e45756163f1fe544bb) |
| WETH | [0x07ec1690f9caa59b525612dc23d8407e3b5db061](https://robinhoodTestnet.etherscan.io/address/0x07ec1690f9caa59b525612dc23d8407e3b5db061) |

| المجمع | العنوان |
|---|---|
| SOUL/WETH | [0x838ceaad408c46c5e35c6adc106bc4481fbada78](https://robinhoodTestnet.etherscan.io/address/0x838ceaad408c46c5e35c6adc106bc4481fbada78) |
| SOUL/tLINK | [0x7775c56944e5fdf826e938ca6e8e8744d74049da](https://robinhoodTestnet.etherscan.io/address/0x7775c56944e5fdf826e938ca6e8e8744d74049da) |
| SOUL/tUSDC | [0x73f2259ad9a69e2d9bea60e5c3ec1694b6f1e000](https://robinhoodTestnet.etherscan.io/address/0x73f2259ad9a69e2d9bea60e5c3ec1694b6f1e000) |
| SOUL/tUSDT | [0x10f2877a0800c53122e7830e7f27af4f2907eb97](https://robinhoodTestnet.etherscan.io/address/0x10f2877a0800c53122e7830e7f27af4f2907eb97) |
| SOUL/tWBTC | [0xf49fa8126e41db912e6056eec8c4fe1ff5714444](https://robinhoodTestnet.etherscan.io/address/0xf49fa8126e41db912e6056eec8c4fe1ff5714444) |
| WETH/tUSDC | [0x57db32911b7f2e67b439d30139b142cd4b84a4d0](https://robinhoodTestnet.etherscan.io/address/0x57db32911b7f2e67b439d30139b142cd4b84a4d0) |
| tUSDC/tUSDT | [0xb59393a1586af1bba981afb606c7e35460ef1085](https://robinhoodTestnet.etherscan.io/address/0xb59393a1586af1bba981afb606c7e35460ef1085) |
