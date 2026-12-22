# نشر العقود على Ethereum Sepolia

> النشر لم يتم بعد. محفظة المشروع جاهزة ومموّلة: `0xb8f3e17e51ba0fe1fe927a1a0c3f11000cc271f6` (0.2 Sepolia ETH)،
> وهي المالك و`feeTo`. التوقيع على النشر بيد صاحب المشروع.
> انظر [محفظة المشروع](project-wallet.md).

## المتطلبات

- Node.js 20+ وnpm.
- محفظة نشر المشروع فيها ETH تجريبي على Sepolia (الحالية 0.2 ETH؛ بذرة
  السيولة الافتراضية 0.1 ETH إجمالًا والباقي لرسوم النشر).
- رابط RPC لشبكة Sepolia.

## الخطوات

```bash
cd contracts
npm install
cp .env.example .env   # املأ SEPOLIA_RPC_URL وDEPLOYER_PRIVATE_KEY بنفسك
npx hardhat compile
npx hardhat test       # لازم كل الاختبارات تنجح قبل النشر
npx hardhat run scripts/deploy.ts --network sepolia
```

السكربت:

1. يتحقق أن `chainId == 11155111` ويرفض النشر على أي شبكة أخرى.
2. ينشر: WETH، SOUL، tUSDC، Factory، Router، Faucet، LuminaPoints،
   LuminaStaking، DailyCheckIn، ويربطها (Router مبلّغ نقاط، والستيك
   والتسجيل اليومي مانحا نقاط) ويموّل مجمع مكافآت الستيك.
3. يضبط `feeTo` على محفظة المشروع.
4. ينشئ المجمعات: SOUL/tUSDC وSOUL/WETH وtUSDC/WETH.
5. يبذر سيولة أولى في كل مجمع (الكميات قابلة للضبط من متغيرات البيئة —
   انظر `contracts/.env.example`).
6. يموّل الصنبور بتوكنات SOUL وtUSDC.
7. يكتب العناوين ورقم كتلة النشر في `contracts/deployments/sepolia.json`
   ويطبع ملخصًا.

## بعد النشر

1. انسخ العناوين من `contracts/deployments/sepolia.json` إلى
   `packages/shared/sepolia-addresses.json` وإلى إعدادات التطبيق
   (`apps/mobile/src/config/`). عندها يخرج التطبيق من وضع المحاكاة تلقائيًا.
2. تحقق من العقود على Etherscan Sepolia (اختياري لكنه مهم للثقة):
   `npx hardhat verify --network sepolia <address> <constructor args...>`.
3. جرّب من التطبيق: مطالبة الصنبور، مبادلة صغيرة، إضافة/سحب سيولة،
   وتأكد من ظهور المعاملات على مستكشف Sepolia.
4. احفظ نسخة من `deployments/sepolia.json` في الريبو (عناوين عامة فقط،
   آمنة للنشر).

## تجربة محلية قبل Sepolia

نفس السكربت يعمل على شبكة Hardhat المحلية للتجربة دون أي ETH:

```bash
npx hardhat run scripts/deploy.ts --network hardhat
```

ويكتب `deployments/local.json` (مستثنى من Git).
