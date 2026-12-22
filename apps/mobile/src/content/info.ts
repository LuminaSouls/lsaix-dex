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
    intro: 'دليل خطوة بخطوة لاستخدام LuminaSouls DEX على شبكة Sepolia التجريبية. كل الأموال تجريبية وبلا قيمة حقيقية، والشبكة الرئيسية مقفلة للقراءة فقط.',
    blocks: [
      { h: '١) إنشاء أو استعادة المحفظة', lines: [
        'من شاشة الدخول: «إنشاء محفظة جديدة» تولّد عبارة استرداد من 12/24 كلمة — اكتبها على ورق واحفظها سرًا، ثم عيّن رمز PIN من 6 أرقام على الأقل.',
        '«استعادة بعبارة الاسترداد» تعيد محفظتك على أي جهاز. الاستيراد بمفتاح خاص للاختبار فقط — لا تستخدم أبدًا مفتاحًا يحمل أموالًا حقيقية.',
        'يمكنك أيضًا الدخول كضيف تجريبي أو ربط عنوان خارجي للعرض والمتابعة (لا يمنح صلاحية توقيع أو إدارة).',
        'المحفظة المدمجة هي التي توقّع المعاملات؛ المفتاح مشفّر على جهازك ولا يغادره أبدًا.',
      ] },
      { h: '٢) تسجيل جوجل وربط المحفظة', lines: [
        '«المتابعة بحساب جوجل» للملف الشخصي والجلسة فقط — التداول والستيك والبيع المسبق يتطلب توقيع المحفظة دائمًا.',
        'بعد فتح المحفظة، من الإعدادات اربطها بحساب جوجل بتوقيع رسالة تثبت الملكية (لا تنقل أي أموال)، ويمكنك فك الربط بتوقيع أو PIN.',
        'النسخة السحابية اختيارية: تُشفّر العبارة على جهازك بـPIN قبل رفعها إلى Google Drive، وجوجل لا يستطيع فك تشفيرها أبدًا.',
      ] },
      { h: '٣) الحصول على عملات اختبار (الصنبور)', lines: [
        'من المحفظة ← صنبور الاختبار: اطلب SOUL وtUSDC وغيرها مجانًا للتجربة، مع فترة انتظار بين المطالبات.',
        'تحتاج أيضًا قليلًا من Sepolia ETH لرسوم الغاز التجريبية عند النشر على الشبكة.',
      ] },
      { h: '٤) التبديل (Swap)', lines: [
        'اختر العملة التي تدفعها والتي تستلمها، أدخل المبلغ، وراجع السعر وتأثير السعر والحد الأدنى للاستلام والانزلاق المسموح.',
        'تُخصم رسوم 2.5% من كل صفقة وتذهب لمحفظة المشروع (قابلة للرفع من الأدمن حتى 5% كحد أقصى).',
        'السيولة التجريبية ضحلة — الصفقات الكبيرة تحرّك السعر كثيرًا. سعر SOUL المرجعي عند الإطلاق: 1 SOUL = 1 Sepolia ETH.',
      ] },
      { h: '٥) إضافة السيولة (Pools)', lines: [
        'اختر مجمعًا وأضف العملتين بنسبة المجمع لتحصل على حصتك من السيولة ورسوم التداول، ويمكنك سحبها في أي وقت.',
        'يمكنك أيضًا إنشاء مجمع جديد لزوج غير موجود بسيولة أولى من عندك.',
      ] },
      { h: '٦) الستيك (Stake)', lines: [
        'اعمل ستيك لـSOUL: مرن أو قفل 30/60/90/120 يومًا — كلما طال القفل زاد العائد ومضاعف النقاط.',
        'طالب بالعوائد ونقاط الستيك من مراكزك. الفك المبكر قبل موعد الفتح: تخسر العوائد المعلقة + غرامة 10% من رأس المال.',
      ] },
      { h: '٧) إطلاق عملة والبيع المسبق (Launch / Presale)', lines: [
        'أنشئ عملتك (الاسم، الرمز، المعروض) ثم بيعًا مسبقًا: سعر البيع، الحد الأدنى/الأقصى، المدة، نسبة السيولة عند الإدراج ومدة قفلها.',
        'للمشاركة في بيع مسبق: ساهم بـETH ضمن الحدين الأدنى والأقصى قبل انتهاء المدة. إن نجح البيع طالب بعملاتك بعد الإنهاء والإدراج في المنصة؛ وإن فشل استرد ETH.',
        'تحقق دائمًا من تفاصيل البيع قبل المساهمة — العملات الجديدة عالية المخاطر حتى على شبكة الاختبار.',
      ] },
      { h: '٨) النقاط والتسجيل اليومي والأكواد', lines: [
        'كل 10,000 tUSDC حجم تداول = 10 نقاط، ومتابعة @LuminaSoulsNFT على X (بعد الاعتماد) = 50 نقطة، والستيك يمنح نقاطًا يومية.',
        'التسجيل اليومي معاملة على Sepolia تدفع رسوم غازها: الأيام 1–6 عشر نقاط، اليومان 7 و15 خمسون نقطة، اليوم 30 مئة نقطة. تفويت يوم يعيد السلسلة من الأول.',
        'أدخل كود النقاط في المكافآت ← «عندي كود». المحاولات الخاطئة المتكررة تُسجّل وقد تؤدي للتحذير/الحظر.',
        'النقاط تحدد ترتيبك في لوحة المتصدرين وجوائز مينت الـNFT: أول 100 OG، ومن 101–250 WL، ومن 251–500 أولوية FCFS، و200 عشوائيًا من المؤهلين خارج أول 500.',
      ] },
      { h: '٩) تحذيرات الأمان', lines: [
        'عبارة الاسترداد = محفظتك. لا تشاركها ولا تصوّرها ولا تلصقها في أي موقع أو محادثة — الدعم الرسمي لن يطلبها أبدًا.',
        'هذه شبكة اختبار: لا ترسل أموالًا حقيقية إلى هذه المحفظة أو العقود، ولا تثق بأي رابط خارج الروابط الرسمية في قسم «روابط وحسابات المشروع».',
        'فعّل البصمة/الوجه من الإعدادات، واقفل المحفظة عند الانتهاء، واحتفظ بنسخة ورقية من العبارة في مكان آمن.',
      ] },
    ],
  },
  {
    id: 'links', icon: '⬡', title: 'روابط وحسابات المشروع',
    intro: 'القنوات الرسمية الوحيدة لمنظومة LuminaSouls. أي حساب أو رابط آخر يدّعي تمثيل المشروع قد يكون احتياليًا.',
    blocks: [
      { h: 'الحسابات الرسمية', lines: [
        'الموقع الرسمي ومجموعة NFT «Lumina Souls» (5,555 روحًا مضيئة) وتطبيق الشات LS AI X ومنصة التداول هذه — منظومة واحدة بهوية ذهبية مضيئة.',
        'تابع X وDiscord للإعلانات الرسمية (موعد المينت، اللقطة، الأكواد)، وراجع الكود مفتوح المصدر على GitHub.',
      ] },
    ],
  },
  {
    id: 'transparency', icon: '◉', title: 'الشفافية والرسوم',
    intro: 'كل ما يخص الرسوم وصلاحيات الإدارة موثّق علنًا، والكود مفتوح المصدر على GitHub.',
    blocks: [
      { h: 'الرسوم', lines: [
        'رسوم تداول 2.5% من كل صفقة تذهب لمحفظة المشروع، وقابلة للرفع من الأدمن حتى 5% كحد أقصى مبرمج في العقد — لا يمكن تجاوزه.',
        'رسوم إنشاء العملات ورسوم مشروع البيع المسبق تظهر قبل التأكيد في شاشة الإطلاق.',
        'لا رسوم خفية: السعر وتأثير السعر ومبلغ الرسوم والحد الأدنى للاستلام تظهر قبل كل تبديل.',
      ] },
      { h: 'صلاحيات الإدارة', lines: [
        'المالك يستطيع: ضبط الرسوم ضمن الحد، إنشاء أكواد نقاط، اعتماد مهام المتابعة، منح نقاط، إيقاف الصنبور/منصة الإطلاق، والتحذير/الحظر عند مخالفة القواعد.',
        'المصادرة تشمل فقط الأصول المحتجزة داخل عقود المنصة (نقاط/ستيك/تخصيص بيع مسبق) — لا يمكن مصادرة أصول محفظتك الخارجية أبدًا.',
      ] },
      { h: 'ضمان الاستئناف (Escrow)', lines: [
        'الأصول المصادرة تذهب إلى عقد احتجاز (escrow) بانتظار الاستئناف، لا إلى محفظة المشروع مباشرة.',
        'قدّم دليلك أنك لم تغش: إن ثبت أن الحظر خطأ تُعاد إليك كل الأصول بالكامل. لا تُحوَّل للمشروع إلا بعد رفض الاستئناف أو انتهاء مهلته وفترة السماح.',
      ] },
      { h: 'الشبكة والوضع التجريبي', lines: [
        'التداول على Ethereum Sepolia فقط؛ الشبكة الرئيسية مقفلة للقراءة فقط ولا يمكن نقل قيمة عليها من هذا التطبيق.',
        'قبل نشر العقود يعمل التطبيق في وضع محاكاة محلي موسوم بوضوح — الأرصدة والأسعار ليست بيانات شبكة حقيقية.',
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
        'المفاتيح مشفّرة على جهازك بـPIN (مع بصمة/وجه اختياريًا)، وقفل تلقائي بعد فترة في الخلفية، وحذف محلي بعد محاولات PIN خاطئة كثيرة.',
        'تسجيل جوجل للملف الشخصي فقط ولا يحمل مفاتيح أبدًا؛ النسخة السحابية مشفّرة على الجهاز قبل الرفع.',
        'عنوان للعرض فقط لا يمنح أي صلاحية إدارة أو توقيع — صفحة الأدمن للمالك فقط بمحفظته المفتوحة.',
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
    intro: 'تواصل معنا عبر القنوات الرسمية فقط. الدعم لن يطلب عبارة الاسترداد أو المفتاح الخاص أو رمز PIN أبدًا.',
    blocks: [
      { h: 'أسئلة شائعة', lines: [
        'لماذا لا يعمل التداول؟ تأكد أنك على Sepolia — الشبكة الرئيسية مقفلة للقراءة فقط.',
        'الصنبور لا يعطيني؟ توجد فترة انتظار بين المطالبات، وإساءة الاستخدام قد تؤدي للتحذير.',
        'الكود لا يعمل؟ قد يكون منتهيًا أو مستنفدًا أو مستخدمًا منك من قبل. المحاولات الخاطئة المتكررة تُسجّل.',
        'فوّتُّ يوم تسجيل؟ تعود السلسلة من الأول — سجّل يوميًا (اليوم يبدأ منتصف الليل UTC).',
        'حُظرت وأرى أن الحظر خطأ؟ قدّم استئنافًا من شاشة الحظر مع الدليل؛ أصولك المحتجزة تبقى في escrow وتُعاد بالكامل إن ثبت الخطأ.',
        'نسيت PIN؟ استعد المحفظة بعبارة الاسترداد أو النسخة المشفرة — لا توجد طريقة أخرى.',
        'ما الفرق بين التجريبي وعلى الشبكة؟ قبل نشر العقود كل شيء محاكاة محلية موسومة؛ بعد النشر تصبح المعاملات على Sepolia حقيقية كمعاملات اختبار.',
      ] },
    ],
  },
];

const en: InfoSectionContent[] = [
  {
    id: 'howto', icon: '◎', title: 'How to Use',
    intro: 'A step-by-step guide to LuminaSouls DEX on the Sepolia testnet. All funds are test funds with no real value, and mainnet is locked read-only.',
    blocks: [
      { h: '1) Create or restore your wallet', lines: [
        'On the login screen, “Create new wallet” generates a 12/24-word recovery phrase — write it on paper, keep it secret, then set a PIN of at least 6 digits.',
        '“Recover with recovery phrase” restores your wallet on any device. Private-key import is test-only — never use a key holding real funds.',
        'You can also enter as a demo guest or link an external address for viewing/tracking (it grants no signing or admin rights).',
        'The built-in wallet signs transactions; the key is encrypted on your device and never leaves it.',
      ] },
      { h: '2) Google sign-in & wallet linking', lines: [
        '“Continue with Google” is for profile/session only — trading, staking and presales always require a wallet signature.',
        'After unlocking, link the wallet to Google from Settings by signing a message that proves ownership (it moves no funds); unlink with a signature or PIN.',
        'Cloud backup is optional: your phrase is encrypted on-device with your PIN before upload to Google Drive, and Google can never decrypt it.',
      ] },
      { h: '3) Get test tokens (faucet)', lines: [
        'Wallet → Test faucet: claim free SOUL, tUSDC and more for testing, with a cooldown between claims.',
        'You also need a little Sepolia ETH for testnet gas once contracts are live.',
      ] },
      { h: '4) Swap', lines: [
        'Pick the token you pay and the token you receive, enter an amount, and review rate, price impact, minimum received and slippage.',
        'A 2.5% fee is taken from every trade to the project wallet (admin may raise it up to a hard 5% cap).',
        'Testnet liquidity is shallow — large trades move the price a lot. SOUL launch reference: 1 SOUL = 1 Sepolia ETH.',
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
      { h: '8) Points, daily check-in & codes', lines: [
        'Every 10,000 tUSDC of trading volume = 10 points, following @LuminaSoulsNFT on X (after approval) = 50 points, and staking earns daily points.',
        'Daily check-in is a Sepolia transaction you pay gas for: days 1–6 = 10 pts, days 7 & 15 = 50 pts, day 30 = 100 pts. Missing a day restarts the streak.',
        'Redeem a points code in Rewards → “I have a code”. Repeated invalid attempts are recorded and may lead to a warning/ban.',
        'Points set your leaderboard rank and NFT mint rewards: top 100 OG, 101–250 WL, 251–500 FCFS priority, plus 200 drawn randomly from eligible below 500.',
      ] },
      { h: '9) Safety warnings', lines: [
        'Your recovery phrase IS your wallet. Never share, photograph, or paste it into any website or chat — official support will never ask for it.',
        'This is a testnet: never send real funds to this wallet or these contracts, and trust no link outside the official ones in “Project Links & Accounts”.',
        'Enable biometric unlock in Settings, lock the wallet when done, and keep a paper backup of the phrase somewhere safe.',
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
        'Confiscation covers ONLY assets custodied inside the platform contracts (points / staking / presale allocation) — assets in your external wallet can never be seized.',
      ] },
      { h: 'Appeal guarantee (escrow)', lines: [
        'Confiscated assets go to an escrow contract pending appeal, NOT straight to the project wallet.',
        'Submit evidence you did not cheat: if the ban was wrong, everything is returned in full. Assets move to the project only after a rejected appeal or an expired appeal window plus grace period.',
      ] },
      { h: 'Network & demo mode', lines: [
        'Trading is Ethereum Sepolia only; mainnet is locked read-only and no value can move on it from this app.',
        'Before contracts are deployed the app runs a clearly labeled local simulation — balances and prices are not real network data.',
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
        'Keys are encrypted on your device with a PIN (optional biometric), auto-lock after time in the background, and local wipe after too many wrong PIN attempts.',
        'Google sign-in is profile-only and never holds keys; cloud backup is encrypted on-device before upload.',
        'A watch-only address grants no admin or signing rights — the Admin page is owner-only with the unlocked owner wallet.',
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
        'Why can’t I trade? Make sure you are on Sepolia — mainnet is locked read-only.',
        'Faucet not giving tokens? There is a cooldown between claims, and abuse may lead to a warning.',
        'Code not working? It may be expired, fully redeemed, or already used by you. Repeated invalid attempts are recorded.',
        'Missed a check-in day? The streak restarts from zero — check in daily (days start at UTC midnight).',
        'Banned but believe it is wrong? Submit an appeal from the ban screen with evidence; seized assets stay in escrow and are returned in full if the ban was wrong.',
        'Forgot your PIN? Restore with your recovery phrase or encrypted backup — there is no other way.',
        'Demo vs on-chain? Before deployment everything is a labeled local simulation; after deployment transactions are real Sepolia testnet transactions.',
      ] },
    ],
  },
];

export const infoSections = (lang: Lang): InfoSectionContent[] => (lang === 'ar' ? ar : en);
export const REPO_URL = 'https://github.com/LuminaSouls/lsaix-dex';
