import type { Lang } from '../i18n';

/** Bilingual long-form content for the Info screen (How to Use / Links /
 *  Transparency & Fees / Security & Audit / Help & Support). Short UI labels
 *  live in src/i18n; official URLs/emails come from src/config/contracts. */
export type InfoSection = 'howto' | 'links' | 'transparency' | 'security' | 'help';
export interface InfoBlock { h: string; lines: string[] }
export interface InfoSectionContent {
  id: InfoSection; icon: string; title: string; intro: string; blocks: InfoBlock[];
}

const ar: InfoSectionContent[] = [
  {
    id: 'howto', icon: '◎', title: 'تعليمات الاستخدام',
    intro: 'دليل خطوة بخطوة لاستخدام LuminaSouls DEX على شبكة اختبار Robinhood Chain. كل الأموال تجريبية وبلا قيمة حقيقية، والشبكة الرئيسية مقفلة للقراءة فقط.',
    blocks: [
      { h: '١) إنشاء محفظتك أو استردادها (لا تسجيل دخول بجوجل)', lines: [
        'لا يوجد تسجيل دخول بجوجل ولا حساب لدينا. من شاشة البداية: أنشئ محفظة جديدة، أو استعد محفظتك بعبارة الاسترداد (أو بالمفتاح الخاص)، ووافق على الشروط والخصوصية.',
        'عند الإنشاء تظهر عبارة الاسترداد (12 كلمة) مع تحذير وزر نسخ؛ اكتبها على ورق في مكان آمن، ثم أكّد النسخ بضغط 3 كلمات مخلوطة بترتيب مواضعها الصحيح — لن يكتمل الإنشاء إلا بالترتيب الصحيح.',
        'العبارة نفسها تسترد العنوان نفسه دائمًا على أي جهاز، والعبارة الخاطئة تُرفض. محفظتك مشفرة على جهازك وفتح التطبيق يفتح المحفوظة؛ المفتاح لا يغادر الجهاز ولا يُرسل إلى أي خادم.',
        'اختياريًا يمكنك حفظ نسخة احتياطية مشفرة على Google Drive بكلمة سر تختارها، واستعادتها منها لاحقًا. هذه ليست تسجيل دخول: جوجل لا يفتح محفظتك ولا يعرف عبارتك، والنسخة مشفرة على جهازك قبل الرفع.',
      ] },
      { h: '٢) محفظتك وقفلها وحذفها', lines: [
        'محفظتك هي هويتك على المنصة: سجل معاملاتك ونقاطك ومراكزك مرتبطة بعنوانها، وكل محفظة ترى سجلها فقط.',
        'تظهر كل معاملة في نموذج تأكيد داخل التطبيق يعرض المبالغ ورسوم المنصة بـSOUL ورسوم شبكة اختبار Robinhood Chain بصورة منفصلة، ويمكنك التأكيد أو الرفض قبل التنفيذ.',
        'القفل/الخروج (من القائمة ☰ أو الإعدادات) يغلق المحفظة بتحذير لكنها تبقى محفوظة مشفرة على الجهاز وتفتح من شاشة البداية. الحذف النهائي من الإعدادات بتحذير، وبعده لا استعادة إلا بعبارة الاسترداد أو المفتاح الخاص أو نسخة Drive المشفرة.',
      ] },
      { h: '٣) الحصول على عملات اختبار (الصنبور)', lines: [
        'من المحفظة ← الصنبور: اطلب 0.01 SOUL مجانًا كل 24 ساعة للتجربة.',
        'تحتاج أيضًا قليلًا من ETH لرسوم الغاز التجريبية عند النشر على الشبكة.',
      ] },
      { h: '٤) التبديل (Swap)', lines: [
        'اختر العملة التي تدفعها والتي تستلمها، أدخل المبلغ، وراجع السعر وتأثير السعر والحد الأدنى للاستلام والانزلاق المسموح.',
        'تُخصم رسوم منصة بنسبة 2.5% بـSOUL من كل صفقة وتذهب إلى محفظة المشروع، ويمكن للإدارة زيادتها حتى 5% كحد أقصى. إذا كان رصيد SOUL غير كافٍ للرسوم، تتوقف المعاملة حتى تشتري SOUL.',
        'السيولة التجريبية ضحلة — الصفقات الكبيرة تحرّك السعر كثيرًا. سعر SOUL المرجعي عند الإطلاق: 1 SOUL = 1 ETH.',
      ] },
      { h: '٥) إضافة السيولة (Pools)', lines: [
        'اختر مسبحًا وأضف العملتين بنسبة المسبح لتحصل على حصتك من السيولة ورسوم التداول، ويمكنك سحبها في أي وقت.',
        'يمكنك أيضًا إنشاء مسبح جديد لزوج غير موجود بسيولة أولية من محفظتك.',
      ] },
      { h: '٦) التخزين (Stake)', lines: [
        'قم بتخزين SOUL: خطة مرنة أو قفل لمدة 30/60/90/120 يومًا. كلما طالت مدة القفل زاد العائد ومضاعف النقاط.',
        'طالب بالعوائد ونقاط التخزين من مراكزك. الفك المبكر قبل موعد الفتح: تخسر العوائد المعلقة + غرامة 10% من رأس المال.',
      ] },
      { h: '٧) إطلاق عملة والبيع المسبق (Launch / Presale)', lines: [
        'أنشئ عملتك (الاسم، الرمز، المعروض) ثم بيعًا مسبقًا: سعر البيع، الحد الأدنى/الأقصى، المدة، نسبة السيولة عند الإدراج ومدة قفلها.',
        'للمشاركة في بيع مسبق: ساهم بـETH ضمن الحدين الأدنى والأقصى قبل انتهاء المدة. إن نجح البيع طالب بعملاتك بعد الإنهاء والإدراج في المنصة؛ وإن فشل استرد ETH.',
        'تحقق دائمًا من تفاصيل البيع قبل المساهمة — العملات الجديدة عالية المخاطر حتى على شبكة الاختبار.',
      ] },
      { h: '٨) العقود الآجلة (على شبكة الاختبار)', lines: [
        'قسم «العقود الآجلة» في الشريط السفلي وقائمة ☰: 20 سوقًا منها الذهب XAU وبيتكوين BTC وإيثريوم ETH، بهامش USDT تجريبي ورافعة حتى 20× ووقف خسارة وجني ربح وسعر تصفية وربح/خسارة PnL.',
        'صنبور العقود الآجلة يعطي 1000 USDT تجريبي كل 24 ساعة لكل محفظة مع عدّاد للمطالبة التالية.',
        'نقاط حجم العقود الآجلة: كل 50,000 USDT من حجم التداول التراكمي (قيمة فتح المركز + قيمة إغلاقه) تمنح 10 نقاط مرة واحدة عند عبور كل عتبة دون ازدواج، ويظهر تقدمك نحو النقاط التالية في شاشة العقود الآجلة وشاشة النقاط.',
        'عزل المحافظ: مراكز العقود الآجلة وسجلها ونقاطها وصنبورها وحجمها منفصلة لكل محفظة، كما أن معاملات كل محفظة وسجلها ونقاطها منفصلة عن أي محفظة أخرى؛ تبديل المحفظة لا يُظهر شيئًا من محفظة أخرى.',
        'تنبيه صريح: عقد العقود الآجلة منشور على شبكة Robinhood Chain التجريبية؛ الصنبور والمراكز والرصيد على سلسلة الكتل لكل محفظة، والأسعار المرجعية للتنفيذ من العقد بينما الرسم البياني ودفتر الأوامر بيانات سوق مرجعية حية، ولا أموال حقيقية. فتح المركز وإغلاقه يمران بنموذج تأكيد يعرض الرسوم (0.05% من قيمة المركز) والهامش والرافعة وسعر التصفية قبل التأكيد أو الرفض.',
      ] },
      { h: '٩) النقاط والتسجيل اليومي والرموز', lines: [
        'كل 10,000 tUSDC حجم تداول = 10 نقاط، ومتابعة @LuminaSoulsNFT على X (بعد الاعتماد) = 50 نقطة، ودخول خادم ديسكورد الرسمي وإرسال اسم حسابك أو معرّفك (بعد الاعتماد) = 50 نقطة، والتخزين يمنح نقاطًا يومية.',
        'التسجيل اليومي معاملة على شبكة اختبار Robinhood Chain تدفع رسوم الشبكة: الأيام 1–6 عشر نقاط، اليومان 7 و15 خمسون نقطة، اليوم 30 مئة نقطة. تفويت يوم يعيد السلسلة إلى البداية.',
        'أدخل رمز النقاط في قسم التسجيل اليومي من خيار «لديّ رمز». تُسجّل المحاولات الخاطئة المتكررة وقد تؤدي إلى التحذير أو الحظر.',
        'النقاط تحدد ترتيبك في المتصدرون وجوائز سك الرموز غير القابلة للاستبدال: أول 100 OG، ومن 101–250 WL، ومن 251–500 أولوية FCFS، و200 عشوائيًا من المؤهلين خارج أول 500.',
      ] },
      { h: '١٠) تحذيرات الأمان', lines: [
        'عبارة الاسترداد = محفظتك. لا تشاركها ولا تصوّرها ولا تلصقها في أي موقع أو محادثة — الدعم الرسمي لن يطلبها أبدًا.',
        'هذه شبكة اختبار: لا ترسل أموالًا حقيقية إلى هذه المحفظة أو العقود، ولا تثق بأي رابط خارج الروابط الرسمية في قسم «روابط وحسابات المشروع».',
        'احتفظ بنسخة آمنة من عبارة الاسترداد مكتوبة، واقفل المحفظة عند الانتهاء من استخدام جهاز مشترك. لا أحد يستطيع استعادة محفظتك إن فقدت العبارة.',
      ] },
    ],
  },
  {
    id: 'links', icon: '⬡', title: 'روابط وحسابات المشروع',
    intro: 'القنوات الرسمية الوحيدة لمنظومة LuminaSouls. أي حساب أو رابط آخر يدّعي تمثيل المشروع قد يكون احتياليًا.',
    blocks: [
      { h: 'الحسابات الرسمية', lines: [
        'الموقع الرسمي ومجموعة الرموز غير القابلة للاستبدال «Lumina Souls» (5,555 روحًا مضيئة) وتطبيق المحادثة LS AI X ومنصة التداول هذه — منظومة واحدة بهوية ذهبية مضيئة.',
        'تابع X وDiscord للإعلانات الرسمية (موعد السك، اللقطة، الرموز)، وراجع الرمز مفتوح المصدر على GitHub.',
      ] },
    ],
  },
  {
    id: 'transparency', icon: '◉', title: 'الشفافية والرسوم',
    intro: 'كل ما يخص الرسوم وصلاحيات الإدارة موثّق علنًا، والرمز مفتوح المصدر على GitHub.',
    blocks: [
      { h: 'الرسوم', lines: [
        'رسوم تداول 2.5% من كل صفقة تذهب لمحفظة المشروع، وقابلة للرفع من الإدارة حتى 5% كحد أقصى مبرمج في العقد — لا يمكن تجاوزه.',
        'رسوم إنشاء العملات ورسوم مشروع البيع المسبق تظهر قبل التأكيد في شاشة الإطلاق.',
        'لا رسوم خفية: السعر وتأثير السعر ومبلغ الرسوم والحد الأدنى للاستلام تظهر قبل كل تبديل.',
      ] },
      { h: 'صلاحيات الإدارة', lines: [
        'المالك يستطيع: ضبط الرسوم ضمن الحد، إنشاء رموز نقاط، اعتماد مهام المتابعة، منح نقاط، إيقاف الصنبور/الإطلاق، والتحذير/الحظر عند مخالفة القواعد.',
        'الأدمن بمحفظة المالك فقط. محفظة المشروع الحالية في OKX بتسجيل دخول جوجل وبدون عبارة استرداد، فلا يطلب التطبيق سرّها أبدًا. لاحقًا يستطيع المالك استرداد محفظة مالك جديدة داخل التطبيق بعبارة الاسترداد أو المفتاح الخاص (من شاشة البداية أو الإعدادات) ثم تعيينها محفظة مالك/أدمن على الجهاز من الإعدادات؛ توصيل محفظة خارجية مثل OKX غير متاح حاليًا. إجراءات العقود على السلسلة تظل onlyOwner حتى تُنقل ملكيتها للمحفظة الجديدة.',
        'المصادرة تشمل فقط الأصول المحتجزة داخل عقود المنصة (نقاط/تخزين/تخصيص بيع مسبق) — أصولك خارج عقود المنصة لا يمكن مصائرتها أبدًا.',
      ] },
      { h: 'ضمان الاستئناف (Escrow)', lines: [
        'الأصول المصادرة تذهب إلى عقد احتجاز بانتظار الاستئناف، لا إلى محفظة المشروع مباشرة.',
        'قدّم دليلك أنك لم تغش: إن ثبت أن الحظر خطأ تُعاد إليك كل الأصول بالكامل. لا تُحوَّل للمشروع إلا بعد رفض الاستئناف أو انتهاء مهلته وفترة السماح.',
      ] },
      { h: 'الشبكة ووضع الاختبار', lines: [
        'التداول على Robinhood Chain Testnet فقط؛ الشبكة الرئيسية مقفلة للقراءة فقط ولا يمكن نقل قيمة عليها من هذا التطبيق.',
        'يُبنى مشروع LuminaSouls ومنصته ليُطلقا على الشبكة الرئيسية لشبكة Robinhood Chain: النسخة الحالية على شبكة الاختبار للتجربة والتحقق، وعند الإطلاق الرسمي سيتم النشر والتداول على الشبكة الرئيسية.',
        'العقود منشورة على شبكة اختبار Robinhood Chain وعناوينها مضبوطة في التطبيق؛ المعاملات معاملات اختبار على سلسلة الكتل، وكل الأصول تجريبية بلا قيمة حقيقية.',
      ] },
    ],
  },
  {
    id: 'security', icon: '⬢', title: 'الأمان والتدقيق',
    intro: 'ملخص حالة أمان المنصة وحدودها بصراحة — مرحلة اختبار، لا أموال حقيقية.',
    blocks: [
      { h: 'التدقيق', lines: [
        'أُجري تدقيق داخلي شامل للعقود والتطبيقين (موبايل وويب) وهوجم التطبيق لفحص الحماية، وأُصلحت النتائج قبل الإطلاق التجريبي.',
        'الشبكة الرئيسية تبقى مقفلة حتى اكتمال تدقيق طرف ثالث مستقل — لن تُفتح بأموال حقيقية قبل ذلك.',
      ] },
      { h: 'حماية المحفظة والحساب', lines: [
        'مفتاح محفظتك مشفّر على جهازك ولا يصل إلينا أو إلى أي خادم أبدًا؛ ويتم التوقيع محليًا بعد تأكيدك في نموذج المعاملة، ولا تُعرض عبارة الاسترداد أو المفتاح الخاص إلا بعد التحذير والتحقق بالبصمة أو قفل الجهاز.',
        'لا يوجد تسجيل دخول بجوجل: محفظتك تُنشأ أو تُسترد بعبارة الاسترداد على جهازك وتُحفظ مشفّرة فيه. نسخة Google Drive الاحتياطية اختيارية ومشفرة على جهازك بكلمة سر تختارها قبل الرفع، فلا يستطيع جوجل قراءتها ولا فتح محفظتك.',
        'صفحة الإدارة لمحفظة المالك فقط — أي محفظة أخرى لا تراها، وإجراءاتها على السلسلة بتوقيع محفظة المالك.',
      ] },
      { h: 'حدود يجب معرفتها', lines: [
        'محفظة اختبار: لا ترسل إليها أموالًا حقيقية. عبارة الاسترداد مسؤوليتك — فقدانها يعني فقدان المحفظة.',
        'السيولة ضحلة والأسعار تتحرك بقوة؛ العملات المُطلقة من المستخدمين غير مُدققة — تعامل معها بحذر.',
        'أبلغ عن أي ثغرة أو اشتباه احتيال عبر بريد الدعم الرسمي فقط.',
      ] },
    ],
  },
  {
    id: 'help', icon: '✉', title: 'المساعدة والدعم',
    intro: 'تواصل معنا عبر القنوات الرسمية فقط. الدعم لن يطلب عبارة الاسترداد أو المفتاح الخاص أو الرمز السري أبدًا.',
    blocks: [
      { h: 'أسئلة شائعة', lines: [
        'لماذا لا يعمل التداول؟ تأكد أنك على شبكة اختبار Robinhood Chain — الشبكة الرئيسية مقفلة للقراءة فقط.',
        'الصنبور لا يعطيني؟ توجد فترة انتظار بين المطالبات، وإساءة الاستخدام قد تؤدي للتحذير.',
        'الرمز لا يعمل؟ قد يكون منتهيًا أو مستنفدًا أو مستخدمًا منك من قبل. المحاولات الخاطئة المتكررة تُسجّل.',
        'إذا فاتك يوم تسجيل، تعود السلسلة إلى البداية. سجّل يوميًا؛ يبدأ اليوم عند منتصف الليل بتوقيت UTC.',
        'حُظرت وأرى أن الحظر خطأ؟ قدّم استئنافًا من شاشة الحظر مع الدليل؛ أصولك المحتجزة تبقى في حساب الاحتجاز وتُعاد بالكامل إن ثبت الخطأ.',
        'إذا فقدت الوصول إلى محفظتك، استعدها بعبارة الاسترداد (العبارة نفسها تعطي العنوان نفسه) أو بالمفتاح الخاص أو من نسخة Drive المشفرة الاختيارية. لا نملك مفاتيحك ولا نستطيع استعادتها لك.',
        'هل المعاملات حقيقية؟ نعم، على شبكة اختبار Robinhood Chain: معاملات اختبار حقيقية على السلسلة بأصول بلا قيمة مالية.',
      ] },
    ],
  },
];

const en: InfoSectionContent[] = [
  {
    id: 'howto', icon: '◎', title: 'How to Use',
    intro: 'A step-by-step guide to LuminaSouls DEX on the Robinhood Chain Testnet. All funds are test funds with no real value, and mainnet is locked read-only.',
    blocks: [
      { h: '1) Create or recover your wallet (no Google sign-in)', lines: [
        'There is no Google sign-in and no account with us. From the start screen: create a new wallet, or recover yours with its recovery phrase (or private key), and agree to the Terms & Privacy.',
        'On creation the recovery phrase (12 words) is shown with a warning and a copy button; write it on paper somewhere safe, then confirm the backup by tapping 3 shuffled words in the correct order of their positions — creation cannot finish until the order is correct.',
        'The same phrase always restores the same address on any device, and a wrong phrase is rejected. Your wallet is encrypted on your device and opening the app opens the saved wallet; the key never leaves the device and is never sent to any server.',
        'Optionally, you can keep an encrypted backup on Google Drive with a password you choose and restore from it later. That is not a sign-in: Google does not open your wallet and never sees your phrase; the backup is encrypted on your device before upload.',
      ] },
      { h: '2) Your wallet, locking and deleting it', lines: [
        'Your wallet is your identity on the platform: your transaction history, points and positions are tied to its address, and each wallet only sees its own history.',
        'Every transaction shows an in-app confirmation form with amounts, the platform fee in SOUL, and the Robinhood Chain Testnet network fee as separate lines; you confirm or reject before it executes.',
        'Lock/exit (from the ☰ menu or Settings) closes the wallet with a warning, but it stays saved encrypted on the device and reopens from the start screen. Permanent deletion is in Settings with a warning; afterwards recovery is only via the recovery phrase, private key, or the encrypted Drive backup.',
      ] },
      { h: '3) Get test tokens (faucet)', lines: [
        'Wallet → Faucet: claim 0.01 SOUL free every 24 hours for testing.',
        'You also need a little ETH for testnet gas once contracts are live.',
      ] },
      { h: '4) Swap', lines: [
        'Pick the token you pay and the token you receive, enter an amount, and review rate, price impact, minimum received and slippage.',
        'A 2.5% platform fee in SOUL is taken from every trade to the project wallet (admin may raise it up to a hard 5% cap). If your SOUL balance cannot cover the fee, the trade stops until you buy SOUL.',
        'Testnet liquidity is shallow — large trades move the price a lot. SOUL launch reference: 1 SOUL = 1 ETH.',
      ] },
      { h: '5) Add liquidity (Pools)', lines: [
        'Pick a pool and add both tokens at the pool ratio to earn your share of liquidity and trading fees; withdraw any time.',
        'You can also create a new pool for a pair that does not exist yet with your own initial liquidity.',
      ] },
      { h: '6) Stake', lines: [
        'Stake SOUL flexible or locked 30/60/90/120 days — longer locks earn higher APR and points multipliers.',
        'Claim rewards and staking points from your positions. Early unstake forfeits pending rewards plus a 10% principal penalty.',
      ] },
      { h: '7) Launch a token & presales', lines: [
        'Create your token (name, symbol, supply), then a presale: rate, soft/hard cap, duration, listing-liquidity % and LP lock.',
        'To join a presale, contribute ETH within the min/max before it ends. If it succeeds, claim your tokens after finalize/listing; if it fails, refund your ETH.',
        'Always check presale details before contributing — new tokens are high-risk even on testnet.',
      ] },
      { h: '8) Futures (local test section)', lines: [
        'The Futures section in the bottom bar and the ☰ menu: 20 markets including gold XAU, Bitcoin BTC and Ethereum ETH, with test USDT margin, leverage up to 20x, stop loss, take profit, liquidation price and PnL.',
        'The futures faucet gives 1000 test USDT every 24 hours per wallet, with a countdown to the next claim.',
        'Futures volume points: every 50,000 USDT of cumulative futures trading volume (open position value + close position value) grants 10 points once per threshold crossed, never twice, with progress to the next points shown in the Futures screen and the Points screen.',
        'Wallet isolation: futures positions, history, points, faucet and volume are separate per wallet, and the transactions of every wallet, history and points are separate from any other wallet; switching wallets shows nothing from another wallet.',
        'Explicit limit: the Futures contract is deployed on the Robinhood Chain Testnet — positions, balance and faucet are on-chain per wallet, execution reference prices come from the contract while the chart and order book are live reference market data, and there are no real funds. Opening and closing a position go through a confirmation form showing the fee (0.05% of position value), margin, leverage and liquidation price before you confirm or reject.',
      ] },
      { h: '9) Points, daily check-in & codes', lines: [
        'Every 10,000 tUSDC of trading volume = 10 points, following @LuminaSoulsNFT on X (after approval) = 50 points, joining the official Discord server and submitting your username or ID (after approval) = 50 points, and staking earns daily points.',
        'Daily check-in is a Robinhood Chain Testnet transaction you pay gas for: days 1–6 = 10 pts, days 7 & 15 = 50 pts, day 30 = 100 pts. Missing a day restarts the streak.',
        'Redeem a points code in Daily Check-in → “I have a code”. Repeated invalid attempts are recorded and may lead to a warning/ban.',
        'Points set your leaderboard rank and NFT mint rewards: top 100 OG, 101–250 WL, 251–500 FCFS priority, plus 200 drawn randomly from eligible below 500.',
      ] },
      { h: '10) Safety warnings', lines: [
        'Your recovery phrase IS your wallet. Never share, photograph, or paste it into any website or chat — official support will never ask for it.',
        'This is a testnet: never send real funds to this wallet or these contracts, and trust no link outside the official ones in “Project Links & Accounts”.',
        'Keep a safe written copy of the recovery phrase, and lock the wallet when done on a shared device. Nobody can recover your wallet if you lose the phrase.',
      ] },
    ],
  },
  {
    id: 'links', icon: '⬡', title: 'Project Links & Accounts',
    intro: 'The only official channels of the LuminaSouls ecosystem. Any other account or link claiming to represent the project may be a scam.',
    blocks: [
      { h: 'Official accounts', lines: [
        'The official website, the “Lumina Souls” NFT collection (5,555 glowing souls), the LS AI X chat app and this DEX — one ecosystem with a glowing gold identity.',
        'Follow X and Discord for official announcements (mint date, snapshot, codes), and review the open-source code on GitHub.',
      ] },
    ],
  },
  {
    id: 'transparency', icon: '◉', title: 'Transparency & Fees',
    intro: 'Everything about fees and admin powers is publicly documented, and the code is open source on GitHub.',
    blocks: [
      { h: 'Fees', lines: [
        'A 2.5% trading fee from every swap goes to the project wallet; the admin may raise it only up to a contract-enforced 5% cap.',
        'Token-creation and presale project fees are shown before you confirm on the Launch screen.',
        'No hidden fees: rate, price impact, fee amount and minimum received are shown before every swap.',
      ] },
      { h: 'Admin powers', lines: [
        'The owner can: set the fee within the cap, create points codes, approve follow claims, award points, pause the faucet/launchpad, and warn/ban rule breakers.',
        'Confiscation covers ONLY assets custodied inside the platform contracts (points / staking / presale allocation) — assets outside the platform contracts can never be seized.',
      ] },
      { h: 'Appeal guarantee (escrow)', lines: [
        'Confiscated assets go to an escrow contract pending appeal, NOT straight to the project wallet.',
        'Submit evidence you did not cheat: if the ban was wrong, everything is returned in full. Assets move to the project only after a rejected appeal or an expired appeal window plus grace period.',
      ] },
      { h: 'Network & test mode', lines: [
        'Trading is Robinhood Chain Testnet only; mainnet is locked read-only and no value can move on it from this app.',
        'The LuminaSouls project and its platform are being built to launch on the Robinhood Chain mainnet: the current version runs on the testnet for testing and verification, and at the official launch, deployment and trading will take place on mainnet.',
        'Contracts are deployed on Robinhood Chain Testnet and their addresses are configured in the app; transactions are testnet transactions on-chain, and all assets are test assets with no real value.',
      ] },
    ],
  },
  {
    id: 'security', icon: '⬢', title: 'Security & Audit',
    intro: 'An honest summary of the platform security status and its limits — testnet phase, no real funds.',
    blocks: [
      { h: 'Audit', lines: [
        'A full internal audit of the contracts and both apps (mobile & web) was performed, the app was attack-tested, and findings were fixed before the testnet launch.',
        'Mainnet stays locked until an independent third-party audit is complete — it will not open with real funds before that.',
      ] },
      { h: 'Wallet & account protection', lines: [
        'Your wallet key is encrypted on your device and never reaches us or any server; signing happens locally after you confirm in the transaction form, and showing the recovery phrase or private key sits behind a warning and biometric/device lock.',
        'There is no Google sign-in: your wallet is created or recovered from its recovery phrase on your device and stored encrypted there. The optional Google Drive backup is encrypted on your device with a password you choose before upload, so Google cannot read it or open your wallet.',
        'The Admin page is for the owner wallet only — other wallets never see it, and its on-chain actions are signed by the owner wallet.',
        'The current project wallet lives in OKX behind Google sign-in with no recovery phrase, so the app never asks for its secret. Later, the owner can recover a new owner wallet inside the app by recovery phrase or private key (start screen or Settings) and designate it as the owner/admin wallet on the device in Settings; connecting an external wallet such as OKX is not available yet. On-chain contract actions stay onlyOwner until ownership is transferred to the new wallet.',
      ] },
      { h: 'Limits to know', lines: [
        'Test wallet: never send real funds to it. Your recovery phrase is your responsibility — losing it means losing the wallet.',
        'Liquidity is shallow and prices move sharply; user-launched tokens are unaudited — handle with care.',
        'Report any vulnerability or suspected scam via the official support email only.',
      ] },
    ],
  },
  {
    id: 'help', icon: '✉', title: 'Help & Support',
    intro: 'Contact us through official channels only. Support will never ask for your recovery phrase, private key, or PIN.',
    blocks: [
      { h: 'FAQ', lines: [
        'Why can’t I trade? Make sure you are on Robinhood Chain Testnet — mainnet is locked read-only.',
        'Faucet not giving tokens? There is a cooldown between claims, and abuse may lead to a warning.',
        'Code not working? It may be expired, fully redeemed, or already used by you. Repeated invalid attempts are recorded.',
        'Missed a check-in day? The streak restarts from zero — check in daily (days start at UTC midnight).',
        'Banned but believe it is wrong? Submit an appeal from the ban screen with evidence; seized assets stay in escrow and are returned in full if the ban was wrong.',
        'Lost wallet access? Recover with the recovery phrase (the same phrase gives the same address), the private key, or the optional encrypted Drive backup — we do not hold your keys and cannot recover them for you.',
        'Are transactions real? Yes — real Robinhood Chain Testnet transactions on-chain, with test assets that have no monetary value.',
      ] },
    ],
  },
];

export const infoSections = (lang: Lang): InfoSectionContent[] => (lang === 'ar' ? ar : en);
export const REPO_URL = 'https://github.com/LuminaSouls/lsaix-dex';
