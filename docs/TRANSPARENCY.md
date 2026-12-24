# الشفافية — Transparency

كود المنصة كله عام ومفتوح للمراجعة: العقود والتطبيق والويب والاختبارات.
الأمان يعتمد على توقيع المحفظة وصلاحيات العقود (`onlyOwner`)، لا على إخفاء
الكود — كود صفحة الأدمن نفسه عام، لكن إجراءاته لا تنفذ إلا بمحفظة المالك.

The full platform source is public: contracts, mobile app, web app, tests.
Security relies on wallet signatures and on-chain `onlyOwner` checks, not on
hiding code — the Admin page code is public, its actions require the owner
wallet.

## ما يقدر الأدمن يعمله — What admin can do

| الصلاحية | الحد |
|---|---|
| رسم التداول | افتراضي 2.5% من الإدخال لمحفظة المشروع، قابل للضبط حتى **5% كحد أقصى** في العقد |
| رسم إنشاء عملة | 0.001 ETH تجريبي، قابل للضبط |
| رسم البيع المسبق | 2% من المبلغ المجموع، حد أقصى 10% |
| إيقاف مؤقت | الصنبور/الستيك/الإطلاق/التسجيل (لا يمنع الاسترداد أو سحب السيولة) |
| معدلات النقاط والستيك والتسجيل اليومي | قابلة للضبط، موثقة في [النقاط والستيك](rewards-staking.md) |
| أكواد نقاط | إنشاء/تعطيل (الهاش فقط على السلسلة) |
| تحذير/حظر حسابات | بسبب مسجل وحدث عام؛ المحظور يقدر يسحب سيولته ويستأنف |
| مصادرة أصول محتجزة في عقود المنصة | إلى **حساب ضمان (escrow)** لا لمحفظة المشروع مباشرة — انظر الاستئناف |

## ما لا يقدر الأدمن يعمله — What admin cannot do

- لا يقدر يلمس أصول محفظتك الخارجية أبدًا؛ المصادرة تطال فقط النقاط
  والستيك ومخصصات البيع المسبق المحتجزة داخل عقود المنصة.
- لا يقدر يسحب أموال مجمعات السيولة أو يغيّر معادلة AMM أو يصك SOUL
  إضافية (المعروض ثابت 1,000,000).
- لا يقدر يرفع رسم التداول فوق 5% ولا رسم البيع المسبق فوق 10% — حدود
  مبرمجة في العقود.
- لا يقدر يحرّر أصول مصادرة لمحفظة المشروع قبل انتهاء مهلة الاستئناف أو
  رفضه وانتهاء فترة السماح — مفروض على السلسلة.

## ضمان الاستئناف — Appeal guarantee

عند الحظر والمصادرة تُحجز الأصول في عقد ضمان `ConfiscationEscrow` مع قضية
مسجلة (السبب والتوقيت والمبالغ الدقيقة). للمستخدم **30 يومًا** (قابلة للضبط)
لتقديم إثبات أنه لم يغش (شرح + رابط أدلة + وسيلة تواصل). لو ثبت الخطأ
تُعاد **كل** الأصول والنقاط كما كانت بالضبط، مع رفع الحظر اختياريًا. لو
رُفض الاستئناف تبدأ فترة سماح 7 أيام قبل إمكانية التحرير لمحفظة المشروع،
ولو لم يُقدَّم استئناف أصلًا لا تحرير قبل انتهاء الثلاثين يومًا.

Seized assets are held in escrow, never sent straight to the project
wallet. Users have 30 days to appeal with evidence; if it was an error,
everything is returned exactly. Release to the project is enforced on-chain
to be impossible before the appeal window (or rejection + grace period).

## الرسوم والقواعد — Fees & rules

- تداول: رسوم منصة 2.5% افتراضيًا (حد أقصى 5%) **بـSOUL دائمًا** لمحفظة المشروع (من إدخال بيع SOUL / ناتج شراء SOUL / رصيد SOUL في باقي الأزواج).
- نقاط: 10 لكل 10,000 حجم تداول tUSDC؛ متابعة X ‏50 باعتماد الأدمن؛
  ستيك حتى ×4؛ تسجيل يومي 10/50/100 بدورة 30 يومًا؛ أكواد من الأدمن.
- ستيك SOUL: مرن 5% / 30 يوم 12% / 60 يوم 20% / 90 يوم 30% / 120 يوم
  45% APR تجريبي؛ فك مبكر يخسر المكافآت + 10% من الأصل لمجمع المكافآت.
- بيع مسبق: رسم مشروع 2%، سيولة تُقفل عند الإدراج، استرداد كامل عند
  الفشل أو الإلغاء.
- سعر SOUL الابتدائي **1 SOUL = 1 Robinhood Chain testnet ETH** من نسبة بذرة المجمع ويتحرك مع التداول.

## العقود والتحقق — Contracts & verification

عناوين العقود بعد النشر تُنشر هنا وفي `packages/shared/robinhood-addresses.json`
مع روابط مستكشف Robinhood Chain testnet. التحقق: `cd contracts && npm install && npx
hardhat test` — كل الاختبارات بما فيها اختبارات الهجوم في
`test/security.test.ts`. ملخص التدقيق الداخلي في
[SECURITY-AUDIT.md](SECURITY-AUDIT.md). المنصة على شبكة اختبار ولم تخضع
لتدقيق طرف ثالث بعد؛ التداول على الشبكة الرئيسية مقفول حتى يتم.

Contract addresses will be published here after deployment. Verify with the
Hardhat test suite including adversarial tests. Testnet only, no third-party
audit yet; mainnet trading stays locked until one is done.

## خارطة الطريق — Roadmap

1. نشر Robinhood Chain testnet + تحقق العقود على المستكشف + عناوين عامة.
2. تعميق السيولة وإطلاق تجريبي للمجتمع.
3. تدقيق أمني مستقل، نقل الملكية إلى Safe multisig مع timelock.
4. مفهرس بيانات لتحليلات أغنى، ثم تقييم الشبكة الرئيسية.

## تسجيل الدخول بجوجل — Google sign-in

تسجيل جوجل اختياري لراحة الجلسة والملف الشخصي فقط (الاسم والصورة والبريد
تظهر في حسابك). التداول والستيك والبيع المسبق تظل تتطلب توقيع محفظة
(مدمجة أو خارجية)، والمفاتيح لا تغادر جهازك أبدًا. تسجيل الخروج من جوجل
لا يمس المحفظة.

Google sign-in is optional, for session/profile convenience only. Trading
actions always require a wallet signature; keys never leave your device.

### ربط المحفظة والنسخة الاحتياطية السحابية

تقدر تربط محفظتك بحساب جوجل بتوقيع من المحفظة نفسها، واختياريًا تحفظ
نسخة احتياطية مشفرة على جهازك برمزك السري في Google Drive الخاص بالتطبيق.
جوجل وحدها **لا تقدر تفك التشفير** — بدون رمزك لا استرداد، وعبارة
الاسترداد الورقية تظل الأساس. تقدر تفك الربط وتمسح النسخة السحابية في أي
وقت.

Optional encrypted cloud backup: ciphertext only in Drive appData; Google
alone cannot decrypt it. Your PIN/password is required to restore.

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

### مفتاحك لا يغادر جهازك

محفظتك التلقائية (دخول جوجل) مشفرة على جهازك فقط: موبايل في
Keychain/Keystore، وويب بمفتاح WebCrypto غير قابل للاستخراج. لا يُرسل
المفتاح الخاص أو عبارة الاسترداد لأي خادم، ولا يُحفظ عندنا، ولا توجد
أدوات تتبع أو سجلات تحمل أسرارًا. تقدر تعرض المفتاح الخاص/العبارة من
الإعدادات بنفسك بعد تحذير وبصمة/تأكيد كتابي — ومن يملكهما يملك
المحفظة بالكامل، فلا تشاركهما مع أي شخص أو موقع أبدًا؛ فريق
LuminaSouls لن يطلبهما منك. وكل معاملة داخل التطبيق تظهر أولًا في
فورم تأكيد زي المحافظ القوية (المبالغ ورسوم المنصة بـSOUL ورسوم شبكة
Robinhood Chain testnet منفصلين) ولا تتنفذ إلا بتأكيدك.

### نظام إحالات «دعوة صديق» وحدّه الحالي

لكل مستخدم كود دعوة قصير `LS-XXXXXX` ورابط دعوة خاصان. الكود القصير
(6 رموز) لا يستطيع تشفير عنوان محفظة كامل، لذلك يُفعَّل مرة واحدة بمعاملة
تحويل 0 SOUL إلى عقد النقاط (سجل التفعيل على السلسلة)، وتفكّ الواجهة الكود
بمطابقته مع عناوين المفعِّلين؛ عند تطابق أكثر من عنوان (تصادم نادر) يُرفض
الكود ويُقبل الكود الطويل القديم `LSREF-…` أو عنوان المحفظة مباشرة كبديل. عقد النقاط
المنشور حاليًا لا يحتوي نقطة دخول للإحالات، لذلك لا يوجد منح تلقائي
فوري على السلسلة: المدعو يسجّل الإحالة بمعاملة تحويل 0 SOUL إلى
المُحيل (حدث Transfer هو سجل المطالبة)، ثم يعتمد الأدمن الإحالة من
صفحة الأدمن فيمنح الطرفين عبر `awardPoints` الموجودة أصلًا في العقد
بأسباب `referral:referrer:<invitee>` و`referral:invitee:<invitee>`.
الإحالة الذاتية والتكرار مرفوضان في الواجهة وقبل الإرسال. إعدادات
نقاط الإحالة (افتراضيًا 20 نقطة للمُحيل عن كل إحالة معتمدة و50 للمدعو، قابلة للتعديل من الأدمن) محفوظة محليًا على
جهاز الأدمن وتُستخدم وقت الاعتماد، وليست إعدادًا عالميًا على
السلسلة. أي تحويل 0 SOUL آخر قد يظهر كمحاولة إحالة، لذلك الاعتماد
اليدوي جزء من التصميم الحالي حتى يُنشر عقد إحالات مخصص مستقبلًا.

#### شارات إحالات NFT (10 / 50 / 100 / 500)

عند بلوغ 10 أو 50 أو 100 أو 500 إحالة **معتمدة** يستطيع المُحيل سكّ
شارة NFT فعليًا (ERC1155 soulbound عبر `LuminaBadges.claim` بمعاملة
Robinhood Chain testnet وفورم تأكيد) بصورة من مجموعة Lumina Souls الحقيقية
(`luminasouls.xyz/nft/{42,512,1203,5000}.webp`). الحد الحالي: عقد
الشارات المنشور لا يعرف عدد الإحالات (لا يوجد شرط إحالات فيه)، لذلك
الشارات من نوع ManualWhitelist (شرط 6، والعتبة = عدد الإحالات):
الأدمن ينشئ الشارات الأربع من صفحة الأدمن (قسم إحالات دعوة صديق)
ويعتمد المستحقين (whitelist) بعد التحقق من عدد إحالاتهم المعتمدة،
ثم يسكّها المستخدم بنفسه. التقدم (عندك كام من كام والمتبقي) ظاهر في صفحة
دعوة صديق وفي قسم الشارات، والشارة مقفولة ولا يمكن سكّها قبل إكمال عدد
الإحالات المعتمدة. إنشاء الشارات الأربع يتم من صفحة الأدمن بتوقيع محفظة المشروع مالكة العقد.
الشارات **Soulbound**: مرتبطة بمحفظة من يسكّها ولا يمكن نقلها أو بيعها
أبدًا — عقد `LuminaBadges` (ERC1155) يرفض دائمًا `safeTransferFrom`
و`safeBatchTransferFrom` و`setApprovalForAll`.

#### شارات التسجيل اليومي NFT (اليوم الأول + 12 أسبوعًا)

شارة «اليوم الأول» عند أول تسجيل يومي، ثم شارة كل أسبوع لمدة 12 أسبوعًا
بشرط سلسلة تسجيل يومي متصلة: أسبوع 1 عند 7 أيام، أسبوع 2 عند 14، …
أسبوع 12 عند 84 يومًا، بصور من مجموعة Lumina Souls الحقيقية. عقد
`LuminaBadges` يتحقق من السلسلة بنفسه (`StreakDays`/`FirstCheckIn` عبر
`DailyCheckIn.currentStreak`) فلا تحتاج اعتماد أدمن؛ لكن السلسلة حية:
تفويت يوم يعيدها من الأول، فالسكّ يكون أثناء اكتمال السلسلة. الشارات
مقفولة في الواجهة مع التقدم والمتبقي حتى إكمال السلسلة، وتُسك بمعاملة
Robinhood Chain testnet وفورم تأكيد، وهي Soulbound غير قابلة للنقل أو البيع أبدًا.
إنشاؤها من صفحة الأدمن بتوقيع محفظة المشروع مع شارات الإحالات.
