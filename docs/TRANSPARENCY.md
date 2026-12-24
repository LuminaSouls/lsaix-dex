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
