# LuminaSouls DEX ✨

منصة تداول لامركزية كاملة لمشروع **LuminaSouls** — تطبيق موبايل حقيقي
(Android/iOS) بعقود AMM وسيولة ومحفظة تجريبية مدمجة مع الاسترداد، تعمل على
شبكة **Ethereum Sepolia** التجريبية. الهوية بنفسجية داكنة وذهبية مضيئة مطابقة لهوية LS AI X وموقع
[luminasouls.xyz](https://luminasouls.xyz).

![LuminaSouls DEX — Sepolia Testnet](assets/luminasouls-dex-sepolia-testnet.webp)

> ⚠️ نسخة تجريبية على شبكة اختبار. التوكنات هنا بلا قيمة مالية، والتداول
> على الشبكة الرئيسية مقفول حتى تدقيق أمني مستقل.

## إيه اللي جوّه؟

- **مبادلة (Swap)** بين SOUL وETH/WETH وtUSDC وtUSDT وtDAI وtWBTC وtLINK (كلها تجريبية)
  بمعادلة AMM، مع توجيه متعدد القفزات واستيراد توكن مخصص بالعنوان.
  مع عرض السعر وتأثيره والانزلاق والحد الأدنى المستلم.
- **رسوم منصة 2.5% بـSOUL دائمًا** تذهب لمحفظة المشروع بـSOUL: بيع SOUL
  يخصمها من الإدخال، وشراء SOUL من الناتج، وأي زوج آخر يخصمها من رصيد
  SOUL فوق قيمة الصفقة (المعاملة تقف لو الرصيد مش كفاية). تظهر في شاشة
  تأكيد المعاملة بسطر مستقل عن رسوم شبكة Sepolia ETH. قابلة للضبط من
  الأدمن بحد أقصى 5%.
- **سعر SOUL الابتدائي 1 SOUL = 1 Sepolia ETH** (نسبة بذرة المجمع؛ مرجع
  1 ETH = 3,000 tUSDC فيكون 1 SOUL = 3,000 tUSDC)، والسعر يتحرك مع التداول. سيولة
  جانب WETH ضحلة لأن ميزانية النشر 0.2 Sepolia ETH، فتأثير السعر كبير
  حتى تُعمَّق السيولة.
- **سيولة (Pools)**: إنشاء مجمعات، إضافة/سحب سيولة، حصص LP وأرباح الرسوم.
- **محفظة تجريبية مدمجة**: إنشاء بعبارة استرداد، استيراد واسترداد، تشفير
  على الجهاز برمز PIN وبصمة، نسخة احتياطية مشفرة، إرسال واستقبال (QR)،
  وسجل نشاط.
- **صنبور (Faucet)**: ‏0.01 SOUL كل 24 ساعة لكل محفظة، ورسوم المعاملة بـSepolia ETH (روابط صنابير Sepolia الرسمية داخل التطبيق). السواب يدعم Sepolia ETH الأصلي شراءً وبيعًا عبر WETH.
- **نقاط ومكافآت**: 10 نقاط لكل 10,000 حجم تداول، 50 نقطة لمتابعة X
  (باعتماد الأدمن)، نقاط ستيك، أكواد نقاط ينشئها الأدمن، وتسجيل يومي
  بسلسلة 30 يومًا (10/50/100 نقطة) — تفاصيلها في
  [النقاط والستيك](docs/rewards-staking.md).
- **ستيك SOUL**: مرن أو قفل 30/60/90/120 يومًا بعوائد تجريبية حتى 45%.
- **شارة Testnet** واضحة وصفحة **من نحن** تعرض منظومة LuminaSouls كلها
  وروابطها الرسمية، و**صفحة أدمن** للمالك بالإحصائيات والإجراءات.
- تسجيل الدخول بالمحفظة فقط: إنشاء/استعادة/استيراد/توصيل خارجي.
- **منصة إطلاق (Launchpad)**: إنشاء عملات جديدة وبيع مسبق بإدراج وسيولة
  مقفلة تلقائيًا، ورسم بياني وبحث ومفضلة وآخر الصفقات ومحفظة شاملة —
  [التفاصيل](docs/launchpad.md).
- **تبديل شبكات**: Sepolia للتداول التجريبي، وEthereum ظاهرة لكن مقفولة
  للتداول حتى التدقيق.
- **حي على Sepolia**: العقود منشورة (بلوك 12391590) والتطبيق يعمل على الشبكة فعليًا.
- واجهة عربية RTL مع تبديل للإنجليزية.

## هيكل المشروع

```
contracts/        عقود Solidity (Factory / Pair / Router / Tokens / Faucet)
apps/mobile/      تطبيق Expo React Native (أندرويد/iOS)
apps/web/         نسخة ويب متجاوبة للكمبيوتر والتلفون (Vite + React)
packages/shared/  عناوين العقود المنشورة
docs/             التوثيق العربي
```

## بدء سريع

```bash
# العقود: تجميع + اختبارات
cd contracts && npm install && npx hardhat compile && npx hardhat test

# تطبيق الموبايل
cd apps/mobile && npm install && npx expo start

# نسخة الويب (كمبيوتر + تلفون)
cd apps/web && npm install && npm run dev
```

## التوثيق

- [المعمارية](docs/architecture.md)
- [محفظة المشروع: الملكية والرسوم](docs/project-wallet.md)
- [النشر على Sepolia](docs/deployment-sepolia.md)
- [بناء APK/AAB](docs/build-mobile.md)
- [النقاط والستيك والأكواد والتسجيل اليومي](docs/rewards-staking.md)
- [الأمان](docs/security.md)

## الحالة

- العقود والتطبيق مبنيان ومختبَران محليًا.
- محفظة المشروع جاهزة ومموّلة بـ0.2 Sepolia ETH (`0xb8f3e17e51ba0fe1fe927a1a0c3f11000cc271f6`)؛ النشر بانتظار توقيع صاحب المشروع.
- الدومين المستهدف: `dex.luminasouls.xyz` لنسخة الويب المتجاوبة وروابط
  تنزيل التطبيق. التصميم منسق للكمبيوتر (تنقل علوي وأعمدة متعددة)
  والتلفون (شريط تبويبات سفلي وعمود واحد) بهوية واحدة بنفسجية/ذهبية.

## ملحوظة عن الصور الثنائية / Binary assets note

الصور (أيقونة التطبيق، شاشة البداية، الشارات) محفوظة أيضًا بنسخ base64 داخل `assets-b64/` لأن قناة الرفع الأولى كانت نصية فقط. لاستعادتها محليًا أو في CI شغّل:

```bash
bash scripts/restore-assets.sh
```

Image assets are also stored base64-encoded under `assets-b64/` (the initial upload channel was text-only). Run `bash scripts/restore-assets.sh` to restore them; the APK workflow does this automatically.

## العقود المنشورة على Sepolia (حي)

نُشرت العقود على Ethereum Sepolia في 2026-12-22، بلوك النشر **12391590**،
المالك ومستلم الرسوم محفظة المشروع `0xb8f3e17e51ba0fe1fe927a1a0c3f11000cc271f6`،
رسوم المنصة 2.5% بـSOUL (250 bps). التطبيق والويب يعملان الآن في الوضع الحي على Sepolia.

| العقد | العنوان |
|---|---|
| ConfiscationEscrow | [0x4bc89c1daaebc71f1fe873221dfbd0b71ebc11c6](https://sepolia.etherscan.io/address/0x4bc89c1daaebc71f1fe873221dfbd0b71ebc11c6) |
| DailyCheckIn | [0xb6586f11f522551c483c18d1b7c51fd5c3df9d86](https://sepolia.etherscan.io/address/0xb6586f11f522551c483c18d1b7c51fd5c3df9d86) |
| Faucet | [0xae33da00b188cd4809558caf52566d4278b61bc7](https://sepolia.etherscan.io/address/0xae33da00b188cd4809558caf52566d4278b61bc7) |
| Launchpad | [0x421fb94857da93592ec5fdfe790cad92d060894c](https://sepolia.etherscan.io/address/0x421fb94857da93592ec5fdfe790cad92d060894c) |
| LpLocker | [0x1b9528ccb4c590fee8984a70f5df0f0b4df41977](https://sepolia.etherscan.io/address/0x1b9528ccb4c590fee8984a70f5df0f0b4df41977) |
| LuminaBadges | [0xafd9feb6122ea93f0c730867db80a571e21f75b4](https://sepolia.etherscan.io/address/0xafd9feb6122ea93f0c730867db80a571e21f75b4) |
| LuminaFactory | [0xcd1b0c2149b666ac0f3fe7d6d8691d567cd61f8a](https://sepolia.etherscan.io/address/0xcd1b0c2149b666ac0f3fe7d6d8691d567cd61f8a) |
| LuminaPoints | [0x7dd620131e02c56b3d46a5c318d5df9f890d2d09](https://sepolia.etherscan.io/address/0x7dd620131e02c56b3d46a5c318d5df9f890d2d09) |
| LuminaRouter | [0xa929cfec0bc4a4d99644c5b6d08536aecb2aebf5](https://sepolia.etherscan.io/address/0xa929cfec0bc4a4d99644c5b6d08536aecb2aebf5) |
| LuminaStaking | [0xc566db31f9a89c91f5b7da4a52ec69c0f7617f47](https://sepolia.etherscan.io/address/0xc566db31f9a89c91f5b7da4a52ec69c0f7617f47) |
| Moderation | [0x03bcac6e3204b9f7abd4d44830d959c902db6447](https://sepolia.etherscan.io/address/0x03bcac6e3204b9f7abd4d44830d959c902db6447) |
| SoulToken | [0x1a0b384566ecfcca6b155e5485f8ea368dce333a](https://sepolia.etherscan.io/address/0x1a0b384566ecfcca6b155e5485f8ea368dce333a) |
| TestDAI | [0x86c693c92b1f30991d214e734329da82ceac0b38](https://sepolia.etherscan.io/address/0x86c693c92b1f30991d214e734329da82ceac0b38) |
| TestLINK | [0xd31fe3f33686bc202b244b64e5a11e1a8abda838](https://sepolia.etherscan.io/address/0xd31fe3f33686bc202b244b64e5a11e1a8abda838) |
| TestUSDC | [0x097041a10d64af2e9ce726f5b4a07e4f73bd945b](https://sepolia.etherscan.io/address/0x097041a10d64af2e9ce726f5b4a07e4f73bd945b) |
| TestUSDT | [0xa6a4ce50e5940ae45eadc2525d0243e198d00e34](https://sepolia.etherscan.io/address/0xa6a4ce50e5940ae45eadc2525d0243e198d00e34) |
| TestWBTC | [0x671914a0f6d3376846edf93b628ae1b9d45067ab](https://sepolia.etherscan.io/address/0x671914a0f6d3376846edf93b628ae1b9d45067ab) |
| TokenFactory | [0xd641ace8b8a4bbe47919b4e45756163f1fe544bb](https://sepolia.etherscan.io/address/0xd641ace8b8a4bbe47919b4e45756163f1fe544bb) |
| WETH | [0x07ec1690f9caa59b525612dc23d8407e3b5db061](https://sepolia.etherscan.io/address/0x07ec1690f9caa59b525612dc23d8407e3b5db061) |

| المجمع | العنوان |
|---|---|
| SOUL/WETH | [0x838ceaad408c46c5e35c6adc106bc4481fbada78](https://sepolia.etherscan.io/address/0x838ceaad408c46c5e35c6adc106bc4481fbada78) |
| SOUL/tLINK | [0x7775c56944e5fdf826e938ca6e8e8744d74049da](https://sepolia.etherscan.io/address/0x7775c56944e5fdf826e938ca6e8e8744d74049da) |
| SOUL/tUSDC | [0x73f2259ad9a69e2d9bea60e5c3ec1694b6f1e000](https://sepolia.etherscan.io/address/0x73f2259ad9a69e2d9bea60e5c3ec1694b6f1e000) |
| SOUL/tUSDT | [0x10f2877a0800c53122e7830e7f27af4f2907eb97](https://sepolia.etherscan.io/address/0x10f2877a0800c53122e7830e7f27af4f2907eb97) |
| SOUL/tWBTC | [0xf49fa8126e41db912e6056eec8c4fe1ff5714444](https://sepolia.etherscan.io/address/0xf49fa8126e41db912e6056eec8c4fe1ff5714444) |
| WETH/tUSDC | [0x57db32911b7f2e67b439d30139b142cd4b84a4d0](https://sepolia.etherscan.io/address/0x57db32911b7f2e67b439d30139b142cd4b84a4d0) |
| tUSDC/tUSDT | [0xb59393a1586af1bba981afb606c7e35460ef1085](https://sepolia.etherscan.io/address/0xb59393a1586af1bba981afb606c7e35460ef1085) |
