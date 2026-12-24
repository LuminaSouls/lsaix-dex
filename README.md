# LuminaSouls DEX ✨

منصة تداول لامركزية كاملة لمشروع **LuminaSouls** — تطبيق موبايل حقيقي
(Android/iOS) بعقود AMM وسيولة ومحفظة تجريبية مدمجة مع الاسترداد، تعمل على
شبكة **Robinhood Chain testnet** التجريبية. الهوية بنفسجية داكنة وذهبية مضيئة مطابقة لهوية LS AI X وموقع
[luminasouls.xyz](https://luminasouls.xyz).

![LuminaSouls DEX — Robinhood Chain testnet Testnet](assets/luminasouls-dex-robinhoodTestnet-testnet.webp)

> ⚠️ نسخة تجريبية على شبكة اختبار. التوكنات هنا بلا قيمة مالية، والتداول
> على الشبكة الرئيسية مقفول حتى تدقيق أمني مستقل.

## إيه اللي جوّه؟

- **مبادلة (Swap)** بين SOUL وETH/WETH وtUSDC وtUSDT وtDAI وtWBTC وtLINK (كلها تجريبية)
  بمعادلة AMM، مع توجيه متعدد القفزات واستيراد توكن مخصص بالعنوان.
  مع عرض السعر وتأثيره والانزلاق والحد الأدنى المستلم.
- **رسوم منصة 2.5% بـSOUL دائمًا** تذهب لمحفظة المشروع بـSOUL: بيع SOUL
  يخصمها من الإدخال، وشراء SOUL من الناتج، وأي زوج آخر يخصمها من رصيد
  SOUL فوق قيمة الصفقة (المعاملة تقف لو الرصيد مش كفاية). تظهر في شاشة
  تأكيد المعاملة بسطر مستقل عن رسوم شبكة Robinhood Chain testnet ETH. قابلة للضبط من
  الأدمن بحد أقصى 5%.
- **سعر SOUL الابتدائي 1 SOUL = 1 Robinhood Chain testnet ETH** (نسبة بذرة المجمع؛ مرجع
  1 ETH = 3,000 tUSDC فيكون 1 SOUL = 3,000 tUSDC)، والسعر يتحرك مع التداول. سيولة
  جانب WETH ضحلة لأن ميزانية النشر 0.2 Robinhood Chain testnet ETH، فتأثير السعر كبير
  حتى تُعمَّق السيولة.
- **سيولة (Pools)**: إنشاء مجمعات، إضافة/سحب سيولة، حصص LP وأرباح الرسوم.
- **محفظة تجريبية مدمجة**: إنشاء بعبارة استرداد، استيراد واسترداد، تشفير
  على الجهاز برمز PIN وبصمة، نسخة احتياطية مشفرة، إرسال واستقبال (QR)،
  وسجل نشاط.
- **صنبور (Faucet)**: ‏0.01 SOUL كل 24 ساعة لكل محفظة، ورسوم المعاملة بـRobinhood Chain testnet ETH (روابط صنابير Robinhood Chain testnet الرسمية داخل التطبيق). السواب يدعم Robinhood Chain testnet ETH الأصلي شراءً وبيعًا عبر WETH.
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
- **تبديل شبكات**: Robinhood Chain testnet للتداول التجريبي، وEthereum ظاهرة لكن مقفولة
  للتداول حتى التدقيق.
- **حي على Robinhood Chain testnet**: العقود منشورة (بلوك 168414804) والتطبيق يعمل على الشبكة فعليًا.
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
- [النشر على Robinhood Chain testnet](docs/deployment-robinhood.md)
- [بناء APK/AAB](docs/build-mobile.md)
- [النقاط والستيك والأكواد والتسجيل اليومي](docs/rewards-staking.md)
- [الأمان](docs/security.md)

## الحالة

- العقود والتطبيق مبنيان ومختبَران محليًا.
- محفظة المشروع `0x42633262a611ca54ef0c1b984fe822cb9a3af38c` نشرت العقود على Robinhood Chain testnet (بلوك 168414804)، والويب والموبايل موصّلان بالعناوين المنشورة.
- الدومين المستهدف: `dex.luminasouls.xyz` لنسخة الويب المتجاوبة وروابط
  تنزيل التطبيق. التصميم منسق للكمبيوتر (تنقل علوي وأعمدة متعددة)
  والتلفون (شريط تبويبات سفلي وعمود واحد) بهوية واحدة بنفسجية/ذهبية.

## ملحوظة عن الصور الثنائية / Binary assets note

الصور (أيقونة التطبيق، شاشة البداية، الشارات) محفوظة أيضًا بنسخ base64 داخل `assets-b64/` لأن قناة الرفع الأولى كانت نصية فقط. لاستعادتها محليًا أو في CI شغّل:

```bash
bash scripts/restore-assets.sh
```

Image assets are also stored base64-encoded under `assets-b64/` (the initial upload channel was text-only). Run `bash scripts/restore-assets.sh` to restore them; the APK workflow does this automatically.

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
| LuminaFutures | [0x285e0bc2f154a1b24ab347a64ff5a25888a0dd8f](https://explorer.testnet.chain.robinhood.com/address/0x285e0bc2f154a1b24ab347a64ff5a25888a0dd8f) |

| المجمع | العنوان |
|---|---|
| SOUL/WETH | [0x32387680e5f397589f81b04cb3c357dbad7b3b0c](https://explorer.testnet.chain.robinhood.com/address/0x32387680e5f397589f81b04cb3c357dbad7b3b0c) |
| SOUL/tUSDC | [0xfc0ecebed20ab4fb28ce647c2b19150e833aabed](https://explorer.testnet.chain.robinhood.com/address/0xfc0ecebed20ab4fb28ce647c2b19150e833aabed) |
| SOUL/tUSDT | [0xfc479ffc966cf66859b48c17962d0de53e237eb9](https://explorer.testnet.chain.robinhood.com/address/0xfc479ffc966cf66859b48c17962d0de53e237eb9) |
| tUSDC/tUSDT | [0xf819e0dfcb3adc08d0fdb1d3eddca1cd27f23e82](https://explorer.testnet.chain.robinhood.com/address/0xf819e0dfcb3adc08d0fdb1d3eddca1cd27f23e82) |
| WETH/tUSDC | [0xffd3183c606df48c36e25b105f55277197bba4e6](https://explorer.testnet.chain.robinhood.com/address/0xffd3183c606df48c36e25b105f55277197bba4e6) |
| SOUL/tWBTC | [0xe9e664e6dc02138c607c3192e04906cc2bd2d395](https://explorer.testnet.chain.robinhood.com/address/0xe9e664e6dc02138c607c3192e04906cc2bd2d395) |
| SOUL/tLINK | [0x09a2b171e96a1f5effe8fe52e2954390087fcd8d](https://explorer.testnet.chain.robinhood.com/address/0x09a2b171e96a1f5effe8fe52e2954390087fcd8d) |
