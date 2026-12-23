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
      { h: '١) الدخول بجوجل والمحفظة التلقائية', lines: [
        'الدخول باستخدام جوجل فقط: اضغط «المتابعة بحساب جوجل» ووافق على الشروط والخصوصية. لا يوجد ربط بمحفظة خارجية ولا رمز سري عند الدخول.',
        'بعد تسجيل الدخول تُنشأ محفظة اختبار جديدة تلقائيًا على جهازك وترتبط بحساب جوجل، ويؤدي تسجيل الدخول بالحساب نفسه على الجهاز نفسه إلى فتح المحفظة نفسها.',
        'المفتاح مشفّر على جهازك ولا يغادره ولا يُرسل إلى أي خادم. يمكنك الحصول على المفتاح الخاص وعبارة الاسترداد من الإعدادات بعد التحذير والتحقق بالبصمة أو قفل الجهاز.',
      ] },
      { h: '٢) حسابك ومحفظتك', lines: [
        'حساب جوجل هو هويتك، ومحفظتك التلقائية مربوطة بيه على هذا الجهاز. حساب جوجل مختلف = محفظة مختلفة.',
        'تظهر كل معاملة في نموذج تأكيد داخل التطبيق يعرض المبالغ ورسوم المنصة بـSOUL ورسوم شبكة Sepolia بصورة منفصلة، ويمكنك التأكيد أو الرفض قبل التنفيذ.',
        'يعيدك تسجيل الخروج إلى شاشة جوجل. احتفظ بالمفتاح الخاص وعبارة الاسترداد من الإعدادات في مكان آمن إذا أردت استعادة محفظتك على جهاز آخر.',
      ] },
      { h: '٣) الحصول على عملات اختبار (الصنبور)', lines: [
        'من المحفظة ← الصنبور: اطلب 0.01 SOUL مجانًا كل 24 ساعة للتجربة.',
        'تحتاج أيضًا قليلًا من Sepolia ETH لرسوم الغاز التجريبية عند النشر على الشبكة.',
      ] },
      { h: '٤) التبديل (Swap)', lines: [
        'اختر العملة التي تدفعها والتي تستلمها، أدخل المبلغ، وراجع السعر وتأثير السعر والحد الأدنى للاستلام والانزلاق المسموح.',
        'تُخصم رسوم منصة بنسبة 2.5% بـSOUL من كل صفقة وتذهب إلى محفظة المشروع، ويمكن للإدارة زيادتها حتى 5% كحد أقصى. إذا كان رصيد SOUL غير كافٍ للرسوم، تتوقف المعاملة حتى تشتري SOUL.',
        'السيولة التجريبية ضحلة — الصفقات الكبيرة تحرّك السعر كثيرًا. سعر SOUL المرجعي عند الإطلاق: 1 SOUL = 1 Sepolia ETH.',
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
      { h: '٨) النقاط والتسجيل اليومي والرموز', lines: [
        'كل 10,000 tUSDC حجم تداول = 10 نقاط، ومتابعة @LuminaSoulsNFT على X (بعد الاعتماد) = 50 نقطة، والتخزين يمنح نقاطًا يومية.',
        'التسجيل اليومي معاملة على Sepolia تدفع رسوم الشبكة: الأيام 1–6 عشر نقاط، اليومان 7 و15 خمسون نقطة، اليوم 30 مئة نقطة. تفويت يوم يعيد السلسلة إلى البداية.',
        'أدخل رمز النقاط في قسم التسجيل اليومي من خيار «لديّ رمز». تُسجّل المحاولات الخاطئة المتكررة وقد تؤدي إلى التحذير أو الحظر.',
        'النقاط تحدد ترتيبك في المتصدرون وجوائز سك الرموز غير القابلة للاستبدال: أول 100 OG، ومن 101–250 WL، ومن 251–500 أولوية FCFS، و200 عشوائيًا من المؤهلين خارج أول 500.',
      ] },
      { h: '٩) تحذيرات الأمان', lines: [
        'عبارة الاسترداد = محفظتك. لا تشاركها ولا تصوّرها ولا تلصقها في أي موقع أو محادثة — الدعم الرسمي لن يطلبها أبدًا.',
        'هذه شبكة اختبار: لا ترسل أموالًا حقيقية إلى هذه المحفظة أو العقود، ولا تثق بأي رابط خارج الروابط الرسمية في قسم «روابط وحسابات المشروع».',
        'احتفظ بنسخة آمنة من المفتاح الخاص وعبارة الاسترداد من الإعدادات، وسجّل الخروج عند الانتهاء من استخدام جهاز مشترك.',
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
        'المصادرة تشمل فقط الأصول المحتجزة داخل عقود المنصة (نقاط/تخزين/تخصيص بيع مسبق) — أصولك خارج عقود المنصة لا يمكن مصائرتها أبدًا.',
      ] },
      { h: 'ضمان الاستئناف (Escrow)', lines: [
        'الأصول المصادرة تذهب إلى عقد احتجاز بانتظار الاستئناف، لا إلى محفظة المشروع مباشرة.',
        'قدّم دليلك أنك لم تغش: إن ثبت أن الحظر خطأ تُعاد إليك كل الأصول بالكامل. لا تُحوَّل للمشروع إلا بعد رفض الاستئناف أو انتهاء مهلته وفترة السماح.',
      ] },
      { h: 'الشبكة والوضع التجريبي', lines: [
        'التداول على Ethereum Sepolia فقط؛ الشبكة الرئيسية مقفلة للقراءة فقط ولا يمكن نقل قيمة عليها من هذا التطبيق.',
        'العقود منشورة على Sepolia (بلوك 12391590) والتطبيق يعمل حيًا على الشبكة؛ كل الأصول تجريبية بلا قيمة حقيقية.',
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
        'مفتاح محفظتك التلقائية مشفّر على جهازك ولا يصل إلينا أو إلى أي خادم أبدًا؛ ويتم التوقيع محليًا بعد تأكيدك في نموذج المعاملة، ولا يُعرض المفتاح الخاص إلا بعد التحقق بالبصمة أو قفل الجهاز.',
        'تسجيل جوجل مخصص للهوية فقط ولا يحمل مفاتيح أبدًا؛ وتُنشأ محفظتك وتُحفظ مشفّرة على جهازك.',
        'صفحة الإدارة للمالك فقط (بريد الإدارة أو محفظة المشروع) — أي حساب آخر لا يراها، وإجراءاتها على السلسلة بتوقيع محفظة المالك.',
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
        'لماذا لا يعمل التداول؟ تأكد أنك على Sepolia — الشبكة الرئيسية مقفلة للقراءة فقط.',
        'الصنبور لا يعطيني؟ توجد فترة انتظار بين المطالبات، وإساءة الاستخدام قد تؤدي للتحذير.',
        'الرمز لا يعمل؟ قد يكون منتهيًا أو مستنفدًا أو مستخدمًا منك من قبل. المحاولات الخاطئة المتكررة تُسجّل.',
        'إذا فاتك يوم تسجيل، تعود السلسلة إلى البداية. سجّل يوميًا؛ يبدأ اليوم عند منتصف الليل بتوقيت UTC.',
        'حُظرت وأرى أن الحظر خطأ؟ قدّم استئنافًا من شاشة الحظر مع الدليل؛ أصولك المحتجزة تبقى في حساب الاحتجاز وتُعاد بالكامل إن ثبت الخطأ.',
        'إذا فقدت الوصول إلى محفظتك، سجّل الدخول بحساب جوجل نفسه على الجهاز نفسه، أو استعدها باستخدام المفتاح الخاص أو عبارة الاسترداد التي حصلت عليها من الإعدادات. لا نملك مفاتيحك.',
        'هل المعاملات حقيقية؟ نعم، على شبكة Sepolia التجريبية: معاملات اختبار حقيقية على السلسلة بأصول بلا قيمة مالية.',
      ] },
    ],
  },
];

const en: InfoSectionContent[] = [
  {
    id: 'howto', icon: '◎', title: 'How to Use',
    intro: 'A step-by-step guide to LuminaSouls DEX on the Sepolia testnet. All funds are test funds with no real value, and mainnet is locked read-only.',
    blocks: [
      { h: '1) Google sign-in & your automatic wallet', lines: [
        'Sign-in is with Google only: tap “Continue with Google” and agree to the Terms & Privacy. There is no external-wallet connection and no PIN at login.',
        'After signing in, a new test wallet is created automatically on your device and linked to your Google account; signing in with the same account on the same device opens the same wallet.',
        'The key is encrypted on your device, never leaves it, and is never sent to any server. You can export the private key and recovery phrase from Settings after a warning and biometric/device lock.',
      ] },
      { h: '2) Your account & wallet', lines: [
        'Your Google account is your identity, and your automatic wallet is linked to it on this device. A different Google account means a different wallet.',
        'Every transaction shows an in-app confirmation form with amounts, the platform fee in SOUL, and the Sepolia network fee as separate lines; you confirm or reject before it executes.',
        'Signing out returns you to the Google screen. Keep the private key and recovery phrase from Settings somewhere safe if you want to restore your wallet on another device.',
      ] },
      { h: '3) Get test tokens (faucet)', lines: [
        'Wallet → Faucet: claim 0.01 SOUL free every 24 hours for testing.',
        'You also need a little Sepolia ETH for testnet gas once contracts are live.',
      ] },
      { h: '4) Swap', lines: [
        'Pick the token you pay and the token you receive, enter an amount, and review rate, price impact, minimum received and slippage.',
        'A 2.5% platform fee in SOUL is taken from every trade to the project wallet (admin may raise it up to a hard 5% cap). If your SOUL balance cannot cover the fee, the trade stops until you buy SOUL.',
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
        'Redeem a points code in Daily Check-in → “I have a code”. Repeated invalid attempts are recorded and may lead to a warning/ban.',
        'Points set your leaderboard rank and NFT mint rewards: top 100 OG, 101–250 WL, 251–500 FCFS priority, plus 200 drawn randomly from eligible below 500.',
      ] },
      { h: '9) Safety warnings', lines: [
        'Your recovery phrase IS your wallet. Never share, photograph, or paste it into any website or chat — official support will never ask for it.',
        'This is a testnet: never send real funds to this wallet or these contracts, and trust no link outside the official ones in “Project Links & Accounts”.',
        'Keep a safe copy of the private key and recovery phrase from Settings, and sign out when done on a shared device.',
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
      { h: 'Network & demo mode', lines: [
        'Trading is Ethereum Sepolia only; mainnet is locked read-only and no value can move on it from this app.',
        'Contracts are deployed on Sepolia (block 12391590) and the app runs live on-chain; all assets are test assets with no real value.',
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
        'Your automatic wallet key is encrypted on your device and never reaches us or any server; signing happens locally after you confirm in the transaction form, and private-key export sits behind biometric/device lock.',
        'Google sign-in is identity-only and never holds keys; your wallet is created and stored encrypted on your device.',
        'The Admin page is owner-only (admin email or project wallet) — other accounts never see it, and its on-chain actions are signed by the owner wallet.',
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
        'Lost wallet access? Sign in with the same Google account on the same device, or restore with the private key/recovery phrase you exported from Settings — we do not hold your keys.',
        'Are transactions real? Yes — real Sepolia testnet transactions on-chain, with test assets that have no monetary value.',
      ] },
    ],
  },
];

export const infoSections = (lang: Lang): InfoSectionContent[] => (lang === 'ar' ? ar : en);
export const REPO_URL = 'https://github.com/LuminaSouls/lsaix-dex';
