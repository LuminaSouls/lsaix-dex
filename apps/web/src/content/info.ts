import type { Lang } from '../i18n';

/** Bilingual long-form content for the Info screen (How to Use / Links /
 *  Transparency & Fees / Security & Audit / Help & Support). Short UI labels
 *  live in src/i18n; official URLs/emails come from src/config. */
export type InfoSection = 'howto' | 'links' | 'transparency' | 'security' | 'help';
export interface InfoBlock { h: string; lines: string[] }
export interface InfoSectionContent {
  id: InfoSection; icon: string; title: string; intro: string; blocks: InfoBlock[];
}

const ar: InfoSectionContent[] = [
  {
    id: 'howto', icon: '◎', title: 'تعليمات الاستخدام',
    intro: 'دليل خطوة بخطوة لاستخدام LuminaSouls DEX على شبكة Robinhood Chain التجريبية. كل الأموال تجريبية وبلا قيمة حقيقية، ولا يمكن نقل قيمة على أي شبكة أخرى من هذا التطبيق.',
    blocks: [
      { h: '١) إنشاء محفظتك أو استردادها', lines: [
        'لا يوجد تسجيل دخول بحساب ولا ربط بمحفظة خارجية. عند فتح الموقع أول مرة تظهر شاشة البداية: أنشئ محفظة جديدة أو استرد محفظتك الحالية، بعد الموافقة على الشروط والخصوصية.',
        'إنشاء محفظة جديدة: ستظهر عبارة استرداد من 12 كلمة. اكتبها بالترتيب واحفظها في مكان آمن غير متصل بالإنترنت، ثم أكّد حفظها واختر 3 كلمات منها بالترتيب المطلوب لإتمام الإنشاء. زر نسخ العبارة متاح، لكن النسخ يضعها في حافظة جهازك وقد تقرؤها تطبيقات أخرى: الصقها في مكان آمن ثم امسح الحافظة فورًا، ولا تلصقها أبدًا في أي موقع أو محادثة.',
        'استرداد محفظة: خيارا الاسترداد ظاهران معًا في شاشة الاسترداد — عبارة الاسترداد (12 كلمة) والمفتاح الخاص — اختر أيهما لديك. العبارة نفسها تعطي العنوان نفسه في الموقع والتطبيق، والعبارة أو المفتاح الخاطئ يُرفض ولا يفتح محفظة مختلفة. أدخل السر في شاشة الاسترداد الرسمية فقط، ولا ترسله أبدًا في محادثة أو إلى الدعم.',
        'محفظتك مشفّرة على جهازك وتُفتح تلقائيًا عند فتح الموقع. عبارة الاسترداد هي الطريق الوحيد لاستعادتها على جهاز آخر، وفقدانها يعني فقدان المحفظة نهائيًا.',
        'اختياري تمامًا: يمكنك حفظ نسخة احتياطية مشفّرة على Google Drive من الإعدادات. تُشفَّر النسخة بكلمة مرورك في متصفحك قبل الرفع، فلا يرى Google إلا نصًا مشفّرًا لا يستطيع فكّه، والاسترداد منها يفتح العنوان نفسه. هذه النسخة ليست طريقة دخول؛ دخولك الأساسي بعبارة الاسترداد.',
      ] },
      { h: '٢) محفظتك ومعاملاتك', lines: [
        'عنوان محفظتك هو هويتك في المنصة: النقاط والشارات والإحالات وسجل المعاملات مرتبطة به، وسجل كل محفظة يظهر لها وحدها.',
        'تظهر كل معاملة في نموذج تأكيد داخل المنصة يعرض المبالغ ورسوم المنصة بـSOUL ورسوم شبكة Robinhood Chain بصورة منفصلة، ويمكنك التأكيد أو الرفض قبل التنفيذ.',
        'من الإعدادات أو المحفظة يمكنك قفل المحفظة (خروج من الجلسة مع بقائها مشفّرة على الجهاز) أو حذفها من الجهاز نهائيًا بعد تحذير وتأكيد؛ بعد الحذف لا تُفتح إلا بعبارة الاسترداد أو المفتاح الخاص أو النسخة الاحتياطية الاختيارية.',
        'يمكنك عرض عبارة الاسترداد أو المفتاح الخاص من الإعدادات بعد التحذير والتأكيد؛ وأي صفحة تطلبهما منك خارج الإعدادات احتيالية.',
      ] },
      { h: '٣) الحصول على عملات اختبار (الصنبور)', lines: [
        'من المحفظة ← الصنبور: اطلب 0.01 SOUL مجانًا كل 24 ساعة للتجربة.',
        'تحتاج أيضًا قليلًا من ETH لرسوم الغاز التجريبية عند النشر على الشبكة.',
      ] },
      { h: '٤) التبديل', lines: [
        'اختر العملة التي تدفعها والتي تستلمها، أدخل المبلغ، وراجع السعر وتأثير السعر والحد الأدنى للاستلام والانزلاق المسموح.',
        'تُخصم رسوم منصة بنسبة 2.5% بـSOUL من كل صفقة وتذهب إلى محفظة المشروع، ويمكن للإدارة زيادتها حتى 5% كحد أقصى. إذا كان رصيد SOUL غير كافٍ للرسوم، تتوقف المعاملة حتى تشتري SOUL.',
        'السيولة التجريبية ضحلة — الصفقات الكبيرة تحرّك السعر كثيرًا. سعر SOUL المرجعي عند الإطلاق: 1 SOUL = 1 ETH.',
      ] },
      { h: '٥) إضافة السيولة إلى المسبح', lines: [
        'اختر مسبحًا وأضف العملتين بنسبة المسبح لتحصل على حصتك من السيولة ورسوم التداول، ويمكنك سحبها في أي وقت.',
        'يمكنك أيضًا إنشاء مسبح جديد لزوج غير موجود بسيولة أولية من محفظتك.',
      ] },
      { h: '٦) التخزين', lines: [
        'قم بتخزين SOUL: خطة مرنة أو قفل لمدة 30/60/90/120 يومًا. كلما طالت مدة القفل زاد العائد ومضاعف النقاط.',
        'طالب بالعوائد ونقاط التخزين من مراكزك. الفك المبكر قبل موعد الفتح: تخسر العوائد المعلقة + غرامة 10% من رأس المال.',
      ] },
      { h: '٧) إطلاق عملة والبيع المسبق', lines: [
        'أنشئ عملتك (الاسم، الرمز، المعروض) ثم بيعًا مسبقًا: سعر البيع، الحد الأدنى/الأقصى، المدة، نسبة السيولة عند الإدراج ومدة قفلها.',
        'للمشاركة في بيع مسبق: ساهم بـETH ضمن الحدين الأدنى والأقصى قبل انتهاء المدة. إن نجح البيع طالب بعملاتك بعد الإنهاء والإدراج في المنصة؛ وإن فشل استرد ETH.',
        'تحقق دائمًا من تفاصيل البيع قبل المساهمة — العملات الجديدة عالية المخاطر حتى على شبكة الاختبار.',
      ] },
      { h: '٨) النقاط والتسجيل اليومي والرموز', lines: [
        'كل 10,000 tUSDC حجم تداول = 10 نقاط، ومتابعة @LuminaSoulsNFT على X (بعد الاعتماد) = 50 نقطة، ودخول خادم ديسكورد الرسمي وإرسال اسم حسابك أو معرّفك (بعد الاعتماد) = 50 نقطة، والتخزين يمنح نقاطًا يومية. وفي العقود الآجلة: كل 50,000 USDT حجم تداول تراكمي (فتح + إغلاق) = 10 نقاط محلية لهذه المحفظة على هذا الجهاز، تظهر في قسم العقود الآجلة وقسم النقاط موسومة بأنها محلية، ولا تُضاف إلى نقاط العقد على سلسلة الكتل ولا إلى المتصدرين.',
        'التسجيل اليومي معاملة على شبكة Robinhood Chain التجريبية تدفع رسوم الشبكة: الأيام 1–6 عشر نقاط، اليومان 7 و15 خمسون نقطة، اليوم 30 مئة نقطة. تفويت يوم يعيد السلسلة إلى البداية.',
        'أدخل رمز النقاط في قسم التسجيل اليومي من خيار «لديّ رمز». تُسجّل المحاولات الخاطئة المتكررة وقد تؤدي إلى التحذير أو الحظر.',
        'النقاط تحدد ترتيبك في المتصدرون وجوائز سك الرموز غير القابلة للاستبدال: أول 100 OG، ومن 101–250 WL، ومن 251–500 أولوية FCFS، و200 عشوائيًا من المؤهلين خارج أول 500.',
      ] },
      { h: '٩) العقود الآجلة', lines: [
        'قسم العقود الآجلة في الشريط السفلي وقائمة ☰ معًا، وفيه 20 سوقًا منها الذهب XAU وبيتكوين وإيثيريوم. اختر العملة والاتجاه (شراء/لونج أو بيع/شورت) والرافعة المالية والهامش، وراجع قيمة المركز وسعر التصفية التقديري ورسوم الفتح قبل التأكيد.',
        'صنبور العقود الآجلة يعطي 1,000 USDT تجريبي كل 24 ساعة لكل محفظة، مع عدّاد للطلب التالي. فتح المركز وإغلاقه برسوم ظاهرة في نموذج التأكيد، ويمكنك ضبط وقف الخسارة وجني الأرباح وإضافة هامش وإغلاق المركز جزئيًا أو كليًا ومتابعة الربح والخسارة.',
        'نقاط حجم العقود الآجلة: كل 50,000 USDT حجم تداول تراكمي (قيمة الفتح + قيمة الإغلاق، بما فيه الإغلاق الجزئي ووقف الخسارة وجني الأرباح والتصفية) = 10 نقاط محلية. تتبّع شاشة العقود الآجلة حجمك التراكمي وتقدمك نحو الـ 10 نقاط التالية ونقاطك المكتسبة، لكل محفظة على حدة، ولا تُمنح العتبة الواحدة مرتين. هذه النقاط محلية على جهازك ولا تُضاف إلى نقاط العقد على سلسلة الكتل ولا إلى المتصدرين.',
        'تنبيه صريح: لا يوجد عقد آجلة منشور بعد، فقسم العقود الآجلة محاكاة محلية على شبكة الاختبار: الأسعار تجريبية محاكاة، والأرصدة والمراكز والرسوم محفوظة على جهازك لكل محفظة، ولا تُرسل أي معاملة على سلسلة الكتل ولا توجد أموال حقيقية.',
      ] },
      { h: '١٠) تحذيرات الأمان', lines: [
        'عبارة استرداد محفظتك = أموالك. لا تشاركها ولا تلصقها في أي موقع أو محادثة — الدعم الرسمي لن يطلبها أبدًا. أدخلها فقط في شاشة استرداد المحفظة في هذا الموقع أو التطبيق الرسمي عندما تريد استرداد محفظتك بنفسك.',
        'هذه شبكة اختبار: لا ترسل أموالًا حقيقية إلى هذه العقود، ولا تثق بأي رابط خارج الروابط الرسمية في قسم «روابط وحسابات المشروع».',
        'راجع نموذج تأكيد كل معاملة قبل التأكيد، واقفل محفظتك عند الانتهاء من استخدام جهاز مشترك.',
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
        'لوحة الإدارة لمحفظة المالك فقط: لا تظهر ولا تعمل لأي محفظة أخرى. لفتحها لاحقًا بمحفظة المالك: من الإعدادات اقفل المحفظة الحالية ثم اختر الاسترداد، وستجد خياري عبارة الاسترداد والمفتاح الخاص ظاهرين — أدخل أيهما في شاشة الاسترداد الرسمية فقط وتأكد أن العنوان الظاهر هو عنوان المالك، ولا ترسل العبارة أو المفتاح أبدًا في محادثة أو إلى الدعم.',
        'إنشاء محفظة جديدة لا يجعلها محفظة مالك تلقائيًا: صلاحية الإدارة مربوطة بعنوان المالك المسجل في العقود وإعدادات المنصة. إن أُنشئت محفظة مالك جديدة، احفظ عبارتها أو مفتاحها دون اتصال وشارك عنوانها العام فقط مع الفريق لتحديث الإعدادات ونقل ملكية العقود إليها حيث تدعم العقود ذلك؛ وحتى يكتمل ذلك تبقى الإدارة لمحفظة المالك الحالية وحدها.',
        'المصادرة تشمل فقط الأصول المحتجزة داخل عقود المنصة (نقاط/تخزين/تخصيص بيع مسبق) — أصولك خارج عقود المنصة لا يمكن مصائرتها أبدًا.',
      ] },
      { h: 'ضمان الاستئناف والاحتجاز', lines: [
        'الأصول المصادرة تذهب إلى عقد احتجاز بانتظار الاستئناف، لا إلى محفظة المشروع مباشرة.',
        'قدّم دليلك أنك لم تغش: إن ثبت أن الحظر خطأ تُعاد إليك كل الأصول بالكامل. لا تُحوَّل للمشروع إلا بعد رفض الاستئناف أو انتهاء مهلته وفترة السماح.',
      ] },
      { h: 'الشبكة والوضع التجريبي', lines: [
        'التداول على شبكة Robinhood Chain التجريبية فقط، ولا يمكن نقل قيمة على أي شبكة أخرى من هذا التطبيق.',
        'يُبنى مشروع LuminaSouls ومنصته ليُطلقا على الشبكة الرئيسية لشبكة Robinhood Chain: النسخة الحالية على شبكة الاختبار للتجربة والتحقق، وعند الإطلاق الرسمي سيتم النشر والتداول على الشبكة الرئيسية.',
        'العقود غير منشورة بعد على شبكة Robinhood Chain التجريبية؛ تعمل المنصة في وضع محاكاة موسوم حتى تُنشر العقود وتُضبط عناوينها، وكل الأصول تجريبية بلا قيمة حقيقية.',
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
      { h: 'حماية المحفظة', lines: [
        'عبارة استرداد محفظتك ومفتاحها مشفّران في متصفحك ولا يصلان إلينا أو إلى أي خادم أبدًا؛ ويتم التوقيع محليًا بعد تأكيدك في نموذج المعاملة.',
        'لا يوجد تسجيل دخول بحساب: لا نجمع اسمًا أو بريدًا أو صورة. النسخة الاحتياطية على Google Drive اختيارية تمامًا ومشفّرة بكلمة مرورك قبل الرفع، فلا يستطيع Google فكّها، وليست طريقة دخول.',
        'صفحة الإدارة لمحفظة المالك فقط — أي محفظة أخرى لا تراها، وإجراءاتها على سلسلة الكتل بتوقيع محفظة المالك وحدها.',
        'قسم العقود الآجلة محاكاة محلية على شبكة الاختبار بلا عقد منشور: بياناته على جهازك لكل محفظة ولا تُرسل معاملاته على سلسلة الكتل.',
      ] },
      { h: 'حدود يجب معرفتها', lines: [
        'عقود اختبار: لا ترسل إليها أموالًا حقيقية. عبارة استرداد محفظتك مسؤوليتك — فقدانها يعني فقدان المحفظة.',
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
        'لماذا لا يعمل التداول؟ تأكد أنك على شبكة Robinhood Chain التجريبية، فهي الشبكة الوحيدة المتاحة في هذا التطبيق.',
        'الصنبور لا يعطيني؟ توجد فترة انتظار بين المطالبات، وإساءة الاستخدام قد تؤدي للتحذير.',
        'الرمز لا يعمل؟ قد يكون منتهيًا أو مستنفدًا أو مستخدمًا منك من قبل. المحاولات الخاطئة المتكررة تُسجّل.',
        'إذا فاتك يوم تسجيل، تعود السلسلة إلى البداية. سجّل يوميًا؛ يبدأ اليوم عند منتصف الليل بتوقيت UTC.',
        'حُظرت وأرى أن الحظر خطأ؟ قدّم استئنافًا من شاشة الحظر مع الدليل؛ أصولك المحتجزة تبقى في حساب الاحتجاز وتُعاد بالكامل إن ثبت الخطأ.',
        'إذا فقدت الوصول إلى محفظتك، استردها بعبارة الاسترداد أو المفتاح الخاص، أو من النسخة الاحتياطية الاختيارية المشفّرة على Google Drive إن كنت قد رفعتها. لا نملك مفاتيحك ولا نستطيع استعادتها لك.',
        'هل المعاملات حقيقية؟ العقود غير منشورة بعد على شبكة Robinhood Chain التجريبية، لذا تعمل المنصة حاليًا في وضع محاكاة موسوم؛ وبعد نشر العقود تصبح المعاملات معاملات اختبار حقيقية على السلسلة بأصول بلا قيمة مالية.',
      ] },
    ],
  },
];

const en: InfoSectionContent[] = [
  {
    id: 'howto', icon: '◎', title: 'How to Use',
    intro: 'A step-by-step guide to LuminaSouls DEX on the Robinhood Chain testnet. All funds are test funds with no real value, and no value can move on any other network from this app.',
    blocks: [
      { h: '1) Create or recover your wallet', lines: [
        'There is no account sign-in and no external-wallet connection. When you open the site for the first time you get the start screen: create a new wallet or recover your existing one, after agreeing to the Terms & Privacy.',
        'Creating a new wallet: a 12-word recovery phrase is shown. Write it down in order, keep it somewhere safe offline, confirm you saved it, then tap 3 of its words in the requested order to finish. A copy button is available, but copying puts the phrase in your device clipboard where other apps may read it: paste it somewhere safe, clear the clipboard immediately, and never paste it into any website or chat.',
        'Recovering a wallet: both recovery options are shown together on the recovery screen — the recovery phrase (12 words) and the private key — use whichever you hold. The same phrase gives the same address on the website and in the app, and a wrong phrase or key is rejected — it never opens a different wallet. Enter the secret only on the official recovery screen, and never send it in a chat or to support.',
        'Your wallet is encrypted on your device and opens automatically when you open the site. The recovery phrase is the only way to restore it on another device, and losing it means losing the wallet for good.',
        'Entirely optional: you can keep an encrypted backup on Google Drive from Settings. It is encrypted with your password in your browser before upload, so Google only sees ciphertext it cannot decrypt, and restoring from it opens the same address. That backup is not a way to sign in; your main entry is the recovery phrase.',
      ] },
      { h: '2) Your wallet & transactions', lines: [
        'Your wallet address is your identity on the platform: points, badges, referrals and transaction history are tied to it, and each wallet only ever sees its own history.',
        'Every transaction shows an in-app confirmation form with amounts, the platform fee in SOUL, and the Robinhood Chain network fee as separate lines; you confirm or reject before it executes.',
        'From Settings or Wallet you can lock the wallet (exit the session while it stays encrypted on the device) or delete it from the device permanently after a warning and confirmation; after deletion it can only be opened with the recovery phrase, private key, or the optional backup.',
        'You can reveal the recovery phrase or private key from Settings after a warning and confirmation — any other page asking for them is a scam.',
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
      { h: '8) Points, daily check-in & codes', lines: [
        'Every 10,000 tUSDC of trading volume = 10 points, following @LuminaSoulsNFT on X (after approval) = 50 points, joining the official Discord server and submitting your username or ID (after approval) = 50 points, and staking earns daily points. In Futures, every cumulative 50,000 USDT of trading volume (open + close) = 10 local points for that wallet on this device, shown labeled as local in Futures and in Points, and never added to on-chain contract points or the leaderboard.',
        'Daily check-in is a Robinhood Chain transaction you pay gas for: days 1–6 = 10 pts, days 7 & 15 = 50 pts, day 30 = 100 pts. Missing a day restarts the streak.',
        'Redeem a points code in Daily Check-in → “I have a code”. Repeated invalid attempts are recorded and may lead to a warning/ban.',
        'Points set your leaderboard rank and NFT mint rewards: top 100 OG, 101–250 WL, 251–500 FCFS priority, plus 200 drawn randomly from eligible below 500.',
      ] },
      { h: '9) Futures', lines: [
        'The Futures section is in both the bottom bar and the ☰ menu, with 20 markets including gold (XAU), Bitcoin and Ethereum. Pick the coin, direction (Buy/Long or Sell/Short), leverage and margin, and review the position value, estimated liquidation price and opening fee before confirming.',
        'The futures faucet gives 1,000 test USDT every 24 hours per wallet, with a countdown to the next claim. Opening and closing a position charge fees shown in the confirmation form, and you can set stop-loss/take-profit, add margin, close partially or fully, and track profit/loss.',
        'Futures volume points: every cumulative 50,000 USDT of trading volume (opening value + closing value, including partial closes, stop-loss/take-profit and liquidations) = 10 local points. The Futures screen tracks your cumulative volume, progress to the next 10 points and points earned, separately for each wallet, and a threshold is never awarded twice. These points are local to your device and are not added to on-chain contract points or the leaderboard.',
        'Plainly stated: no futures contract is deployed yet, so Futures is a local testnet simulation — simulated test prices, and balances, positions and fees stored on your device per wallet. No transaction is sent on-chain and there are no real funds.',
      ] },
      { h: '10) Safety warnings', lines: [
        'Your wallet recovery phrase IS your funds. Never share or paste it into any website or chat — official support will never ask for it. Enter it only on the wallet recovery screen of this site or the official app when you recover your wallet yourself.',
        'This is a testnet: never send real funds to these contracts, and trust no link outside the official ones in “Project Links & Accounts”.',
        'Review the confirmation form of every transaction before confirming, and lock your wallet when done on a shared device.',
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
        'The Admin panel is for the owner wallet only: it neither appears nor works for any other wallet. To open it later with the owner wallet: lock the current wallet in Settings, choose Recover, and both options — recovery phrase and private key — are shown; enter either only on the official recovery screen, confirm the address shown is the owner address, and never send the phrase or key in a chat or to support.',
        'Creating a new wallet does not make it the owner wallet automatically: admin rights are tied to the owner address recorded in the contracts and platform configuration. If a new owner wallet is created, keep its phrase or key offline and share only its public address with the team so the configuration can be updated and contract ownership transferred to it where the contracts support that; until that is complete, admin remains with the current owner wallet alone.',
        'Confiscation covers ONLY assets custodied inside the platform contracts (points / staking / presale allocation) — assets outside the platform contracts can never be seized.',
      ] },
      { h: 'Appeal guarantee (escrow)', lines: [
        'Confiscated assets go to an escrow contract pending appeal, NOT straight to the project wallet.',
        'Submit evidence you did not cheat: if the ban was wrong, everything is returned in full. Assets move to the project only after a rejected appeal or an expired appeal window plus grace period.',
      ] },
      { h: 'Network & demo mode', lines: [
        'Trading is on the Robinhood Chain Testnet only; no value can move on any other network from this app.',
        'The LuminaSouls project and its platform are being built to launch on the Robinhood Chain mainnet: the current version runs on the testnet for testing and verification, and at the official launch, deployment and trading will take place on mainnet.',
        'Contracts are not deployed on the Robinhood Chain Testnet yet; the platform runs in a clearly labeled simulation until the contracts are deployed and their addresses are configured. All assets are test assets with no real value.',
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
      { h: 'Wallet protection', lines: [
        'Your recovery phrase and wallet key are encrypted in your browser and never reach us or any server; signing happens locally after you confirm in the transaction form.',
        'There is no account sign-in: we collect no name, email or picture. The Google Drive backup is entirely optional and encrypted with your password before upload, so Google cannot decrypt it, and it is not a way to sign in.',
        'The Admin page is for the owner wallet only — no other wallet sees it, and its on-chain actions are signed by the owner wallet alone.',
        'Futures is a local testnet simulation with no deployed contract: its data lives on your device per wallet and its actions are never sent on-chain.',
      ] },
      { h: 'Limits to know', lines: [
        'Test contracts: never send real funds to them. Your wallet recovery phrase is your responsibility — losing it means losing the wallet.',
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
        'Why can’t I trade? Make sure you are on the Robinhood Chain Testnet — it is the only network available in this app.',
        'Faucet not giving tokens? There is a cooldown between claims, and abuse may lead to a warning.',
        'Code not working? It may be expired, fully redeemed, or already used by you. Repeated invalid attempts are recorded.',
        'Missed a check-in day? The streak restarts from zero — check in daily (days start at UTC midnight).',
        'Banned but believe it is wrong? Submit an appeal from the ban screen with evidence; seized assets stay in escrow and are returned in full if the ban was wrong.',
        'Lost wallet access? Recover it with the recovery phrase or private key, or from the optional encrypted Google Drive backup if you uploaded one — we do not hold your keys and cannot recover them for you.',
        'Are transactions real? Contracts are not deployed on the Robinhood Chain Testnet yet, so the platform currently runs in a clearly labeled simulation; after deployment, transactions become real testnet transactions on-chain, with test assets that have no monetary value.',
      ] },
    ],
  },
];

export const infoSections = (lang: Lang): InfoSectionContent[] => (lang === 'ar' ? ar : en);
export const REPO_URL = 'https://github.com/LuminaSouls/lsaix-dex';
