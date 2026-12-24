import React, { useState } from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { useApp } from '../state/AppContext';
import type { Lang } from '../i18n';
import { GhostButton } from './ui';
import { colors } from '../theme';

const TERMS_EN = [
  'LuminaSouls DEX is currently in its testnet phase on Robinhood Chain Testnet. All tokens, balances, points and rewards are test assets with no real monetary value.',
  'There is no Google sign-in and no account with us. You create a test wallet on your device or recover it with its recovery phrase (or private key). You are responsible for your device and for keeping your recovery phrase safe: whoever holds it owns the wallet. We cannot recover a lost wallet or phrase. An optional encrypted Google Drive backup may be kept with a password you choose; it is not a sign-in and Google cannot read it.',
  'Trading, staking, presales and points during Season 0 are for testing and community rewards (leaderboard tiers). Prices are set by test liquidity and can move sharply. The futures section is a labeled local test simulation (no futures contract is deployed on-chain yet; positions, test USDT balance, faucet, history and volume points stay on your device, isolated per wallet, and prices are simulated reference prices). Nothing here is financial advice or an offer of securities.',
  'Do not abuse the faucet, points, codes or presales (Sybil farming, bots, exploits). The project may warn, ban, and hold platform-held points/assets in escrow pending an appeal, as described in the app.',
  'Mainnet trading is locked until an independent security audit. Features may change or reset during testnet.',
  'Support: support@luminasouls.xyz',
];
const TERMS_AR = [
  'منصة LuminaSouls DEX في مرحلة الشبكة التجريبية (Robinhood Chain Testnet). كل العملات والأرصدة والنقاط والمكافآت أصول اختبار بلا قيمة مالية حقيقية.',
  'لا يوجد تسجيل دخول بجوجل ولا حساب لدينا. تنشئ محفظة اختبار على جهازك أو تستردها بعبارة الاسترداد (أو بالمفتاح الخاص). أنت مسؤول عن جهازك وعن حفظ عبارة الاسترداد بأمان: من يملكها يملك المحفظة. لا نستطيع استرداد محفظة أو عبارة ضائعة. يمكنك اختياريًا حفظ نسخة احتياطية مشفرة على Google Drive بكلمة سر تختارها؛ ليست تسجيل دخول ولا يستطيع جوجل قراءتها.',
  'التداول والتخزين والبيع المسبق والنقاط في Season 0 للاختبار ومكافآت المجتمع (فئات المتصدرين). الأسعار تحددها سيولة اختبارية وقد تتحرك بحدة. قسم العقود الآجلة محاكاة اختبار محلية موسومة (لا يوجد عقد عقود آجلة منشور على السلسلة بعد؛ المراكز ورصيد USDT التجريبي والصنبور والسجل ونقاط الحجم على جهازك ومعزولة لكل محفظة والأسعار مرجعية محاكاة). لا شيء هنا نصيحة مالية.',
  'يُمنع إساءة استخدام الصنبور والنقاط والرموز والبيع المسبق (حسابات وهمية، حسابات آلية، استغلال ثغرات). قد ينبّه المشروع أو يحظر ويحتجز النقاط/الأصول داخل المنصة في حساب الاحتجاز لحين الاستئناف كما هو موضح في التطبيق.',
  'التداول على الشبكة الرئيسية مقفول حتى تدقيق أمني مستقل، وقد تتغير الميزات أو تُصفّر أثناء مرحلة الاختبار.',
  'الدعم: support@luminasouls.xyz',
];
const PRIVACY_EN = [
  'Your wallet keys and recovery phrase are generated and stored encrypted on your device only. They are never sent to us, and never sent to Google in readable form.',
  'There is no Google sign-in: the app does not receive your Google name, email or picture, and admin access is by the owner wallet only. Only if you explicitly choose the optional Drive backup does Google grant the app access to its private Drive folder; the backup is encrypted on your device with your password before upload.',
  'Blockchain activity on Robinhood Chain Testnet is public by nature (wallet address, transactions, points events).',
  'App preferences (language, platform settings), your encrypted local wallet, its per-wallet history and the local futures test state are stored on your device. There is no external-wallet connection.',
  'We do not sell personal data. For questions or deletion requests: support@luminasouls.xyz',
];
const PRIVACY_AR = [
  'مفاتيح محفظتك وعبارة الاسترداد تُنشأ وتُحفظ مشفرة على جهازك فقط، ولا تُرسل إلينا أبدًا ولا إلى جوجل بصورة مقروءة.',
  'لا يوجد تسجيل دخول بجوجل: التطبيق لا يستلم اسمك أو بريدك أو صورتك من جوجل، وصلاحية الإدارة لمحفظة المالك فقط. فقط إن اخترت صراحة نسخة Drive الاحتياطية الاختيارية يمنح جوجل التطبيق الوصول إلى مجلده الخاص في Drive؛ والنسخة مشفرة على جهازك بكلمة سرك قبل الرفع.',
  'نشاط سلسلة الكتل على شبكة اختبار Robinhood Chain عام بطبيعته (عنوان المحفظة والمعاملات وأحداث النقاط).',
  'تفضيلات التطبيق (اللغة، إعدادات المنصة) ومحفظتك المحلية المشفرة وسجلها وحالة العقود الآجلة التجريبية المحلية محفوظة على جهازك. لا يوجد ربط بمحفظة خارجية.',
  'لا نبيع بيانات شخصية. للأسئلة أو طلبات الحذف: support@luminasouls.xyz',
];



/** Wallet + futures notice inside Terms & Privacy, in all 12 languages. */
export const WALLET_FUTURES_NOTICE: Record<Lang, string> = {
  en: 'Wallet & futures: there is no Google sign-in. Your wallet is created or recovered from its recovery phrase on your device and stored encrypted there; the optional Google Drive backup is encrypted on-device with your password and is not a sign-in. The futures section is a labeled local test simulation with simulated prices and test USDT — no futures contract is deployed on-chain yet and no real funds are involved.',
  ar: 'المحفظة والعقود الآجلة: لا يوجد تسجيل دخول بجوجل. محفظتك تُنشأ أو تُسترد بعبارة الاسترداد على جهازك وتُحفظ مشفرة فيه؛ ونسخة Google Drive الاحتياطية الاختيارية مشفرة على جهازك بكلمة سرك وليست تسجيل دخول. قسم العقود الآجلة محاكاة اختبار محلية موسومة بأسعار محاكاة وUSDT تجريبي — لا يوجد عقد عقود آجلة منشور على السلسلة بعد ولا أموال حقيقية.',
  es: 'Billetera y futuros: no hay inicio de sesión con Google. Tu billetera se crea o recupera con su frase en tu dispositivo y se guarda cifrada allí; la copia opcional de Google Drive se cifra en tu dispositivo con tu contraseña y no es un inicio de sesión. La sección de futuros es una simulación local de prueba etiquetada, con precios simulados y USDT de prueba: aún no hay contrato de futuros en cadena ni fondos reales.',
  fr: "Portefeuille et futures : aucune connexion Google. Votre portefeuille est créé ou récupéré avec sa phrase sur votre appareil et y est conservé chiffré ; la sauvegarde Google Drive optionnelle est chiffrée sur votre appareil avec votre mot de passe et n'est pas une connexion. La section futures est une simulation locale de test étiquetée, prix simulés et USDT de test : aucun contrat futures on-chain pour le moment, aucun fonds réel.",
  de: 'Wallet & Futures: keine Google-Anmeldung. Ihre Wallet wird mit ihrer Phrase auf Ihrem Gerät erstellt oder wiederhergestellt und dort verschlüsselt gespeichert; das optionale Google-Drive-Backup wird auf Ihrem Gerät mit Ihrem Passwort verschlüsselt und ist keine Anmeldung. Der Futures-Bereich ist eine gekennzeichnete lokale Testsimulation mit simulierten Preisen und Test-USDT — noch kein Futures-Vertrag on-chain, keine echten Mittel.',
  pt: 'Carteira e futuros: sem login com Google. Sua carteira é criada ou recuperada com a frase no seu dispositivo e guardada criptografada nele; o backup opcional do Google Drive é criptografado no dispositivo com sua senha e não é login. A seção de futuros é uma simulação local de teste rotulada, com preços simulados e USDT de teste: ainda não há contrato de futuros on-chain nem fundos reais.',
  ru: 'Кошелёк и фьючерсы: входа через Google нет. Кошелёк создаётся или восстанавливается по фразе на вашем устройстве и хранится там зашифрованным; необязательная копия Google Drive шифруется на устройстве вашим паролем и не является входом. Раздел фьючерсов — помеченная локальная тестовая симуляция с симулированными ценами и тестовыми USDT: контракта фьючерсов on-chain ещё нет, реальных средств нет.',
  tr: 'Cüzdan ve vadeli işlemler: Google girişi yok. Cüzdanınız ifadenizle cihazınızda oluşturulur veya geri yüklenir ve orada şifreli saklanır; isteğe bağlı Google Drive yedeği cihazınızda parolanızla şifrelenir ve giriş değildir. Vadeli işlem bölümü, simüle fiyatlar ve test USDT ile etiketli yerel test simülasyonudur: henüz on-chain vadeli işlem sözleşmesi yok, gerçek fon yok.',
  zh: '钱包与期货：没有 Google 登录。您的钱包用恢复短语在设备上创建或恢复，并加密保存在设备上；可选的 Google Drive 备份用您的密码在设备上加密，不是登录。期货区是带标注的本地测试模拟，使用模拟价格和测试 USDT——尚无链上期货合约，也没有真实资金。',
  ja: 'ウォレットと先物：Googleログインはありません。ウォレットはフレーズでデバイス上に作成または復元され、暗号化して保存されます。任意のGoogle Driveバックアップはデバイス上でパスワード暗号化され、ログインではありません。先物セクションはシミュレーション価格とテストUSDTのラベル付きローカルテストです。オンチェーン先物コントラクトはまだなく、実際の資金もありません。',
  ko: '지갑과 선물: Google 로그인은 없습니다. 지갑은 문구로 기기에서 생성 또는 복원되어 암호화 저장됩니다. 선택적 Google Drive 백업은 기기에서 비밀번호로 암호화되며 로그인이 아닙니다. 선물 섹션은 시뮬레이션 가격과 테스트 USDT를 사용하는 라벨된 로컬 테스트입니다. 아직 온체인 선물 계약이 없고 실제 자금도 없습니다.',
  hi: 'वॉलेट और फ्यूचर्स: Google साइन-इन नहीं है। आपका वॉलेट वाक्यांश से डिवाइस पर बनता या पुनर्स्थापित होता है और वहीं एन्क्रिप्टेड रहता है; वैकल्पिक Google Drive बैकअप डिवाइस पर आपके पासवर्ड से एन्क्रिप्ट होता है और साइन-इन नहीं है। फ्यूचर्स खंड सिम्युलेटेड कीमतों और टेस्ट USDT के साथ लेबल किया स्थानीय टेस्ट है — अभी ऑन-चेन फ्यूचर्स अनुबंध नहीं है और वास्तविक धन नहीं है।',
};

/** Formal market-risk notice inside the Terms, in all 12 languages. */
export const MARKET_RISK_NOTICE: Record<Lang, string> = {
  en: 'Market-risk notice: Upon launch, digital assets and NFTs are subject to market volatility and may lose part or all of their value. The project does not guarantee profits, does not promise substantial or any returns, and bears no liability for market losses you may incur, including losses arising from buying, selling, or holding NFTs after launch. You alone are responsible for your decisions; do not commit funds you cannot afford to lose.',
  ar: 'تنبيه بشأن مخاطر السوق: عند الإطلاق، تخضع الأصول الرقمية والرموز غير القابلة للاستبدال (NFTs) لتقلبات السوق، وقد تفقد جزءًا من قيمتها أو قيمتها كاملة. لا يضمن المشروع تحقيق أرباح، ولا يَعِد بعوائد كبيرة أو بأي عوائد، ولا يتحمل المسؤولية عن خسائر السوق التي قد تلحق بك، بما في ذلك الخسائر الناشئة عن شراء الرموز غير القابلة للاستبدال أو بيعها أو الاحتفاظ بها بعد الإطلاق. أنت وحدك المسؤول عن قراراتك؛ فلا تُخصِّص أموالًا لا تستطيع تحمّل خسارتها.',
  es: 'Aviso de riesgo de mercado: Tras el lanzamiento, los activos digitales y los NFT están sujetos a la volatilidad del mercado y pueden perder parte o la totalidad de su valor. El proyecto no garantiza beneficios, no promete rendimientos elevados ni de ningún tipo, y no asume responsabilidad por las pérdidas de mercado que puedas sufrir, incluidas las derivadas de comprar, vender o mantener NFT después del lanzamiento. Tú eres el único responsable de tus decisiones; no comprometas fondos que no puedas permitirte perder.',
  fr: 'Avis relatif au risque de marché : Après le lancement, les actifs numériques et les NFT sont soumis à la volatilité du marché et peuvent perdre une partie ou la totalité de leur valeur. Le projet ne garantit aucun bénéfice, ne promet aucun rendement important ni aucun rendement, et n’assume aucune responsabilité pour les pertes de marché que vous pourriez subir, y compris celles résultant de l’achat, de la vente ou de la détention de NFT après le lancement. Vous êtes seul responsable de vos décisions ; n’engagez pas de fonds que vous ne pouvez pas vous permettre de perdre.',
  de: 'Hinweis zum Marktrisiko: Nach dem Start unterliegen digitale Vermögenswerte und NFTs Marktschwankungen und können einen Teil oder ihren gesamten Wert verlieren. Das Projekt garantiert keine Gewinne, verspricht keine hohen oder sonstigen Erträge und übernimmt keine Haftung für Marktverluste, die Ihnen entstehen können, einschließlich Verlusten aus dem Kauf, Verkauf oder Halten von NFTs nach dem Start. Sie allein sind für Ihre Entscheidungen verantwortlich; setzen Sie keine Mittel ein, deren Verlust Sie sich nicht leisten können.',
  pt: 'Aviso de risco de mercado: Após o lançamento, os ativos digitais e os NFTs estão sujeitos à volatilidade do mercado e podem perder parte ou todo o seu valor. O projeto não garante lucros, não promete retornos elevados nem quaisquer retornos, e não assume responsabilidade por perdas de mercado que você possa sofrer, incluindo perdas decorrentes da compra, venda ou manutenção de NFTs após o lançamento. Você é o único responsável pelas suas decisões; não comprometa fundos que não possa se dar ao luxo de perder.',
  ru: 'Уведомление о рыночном риске: После запуска цифровые активы и NFT подвержены рыночной волатильности и могут потерять часть или всю свою стоимость. Проект не гарантирует прибыль, не обещает высоких или каких-либо доходов и не несёт ответственности за рыночные убытки, которые вы можете понести, включая убытки от покупки, продажи или удержания NFT после запуска. Вы несёте единоличную ответственность за свои решения; не вкладывайте средства, потерю которых вы не можете себе позволить.',
  tr: 'Piyasa riski bildirimi: Lansmandan sonra dijital varlıklar ve NFT’ler piyasa dalgalanmalarına tabidir ve değerlerinin bir kısmını veya tamamını kaybedebilir. Proje kâr garantisi vermez, yüksek veya herhangi bir getiri vaat etmez ve lansmandan sonra NFT satın alma, satma veya elde tutmaktan kaynaklananlar da dahil olmak üzere uğrayabileceğiniz piyasa kayıplarından sorumlu değildir. Kararlarınızdan yalnızca siz sorumlusunuz; kaybetmeyi göze alamayacağınız fonları ayırmayın.',
  zh: '市场风险提示：上线后，数字资产和 NFT 会受到市场波动的影响，可能损失部分或全部价值。本项目不保证盈利，不承诺高额或任何收益，也不承担您可能遭受的市场损失，包括上线后购买、出售或持有 NFT 所产生的损失。您应对自己的决定负全部责任；请勿投入您无法承受损失的资金。',
  ja: '市場リスクに関する通知：ローンチ後、デジタル資産およびNFTは市場の変動の影響を受け、価値の一部または全部を失う可能性があります。本プロジェクトは利益を保証せず、多額の収益やいかなる収益も約束せず、ローンチ後にNFTを購入、売却、または保有することにより生じる損失を含め、お客様が被る可能性のある市場損失について責任を負いません。決定に対する責任はお客様のみにあります。失う余裕のない資金を投じないでください。',
  ko: '시장 위험 고지: 출시 이후 디지털 자산과 NFT는 시장 변동성의 영향을 받으며 가치의 일부 또는 전부를 잃을 수 있습니다. 본 프로젝트는 수익을 보장하지 않으며, 높은 수익이나 어떠한 수익도 약속하지 않고, 출시 후 NFT를 구매, 판매 또는 보유함으로써 발생하는 손실을 포함하여 귀하가 입을 수 있는 시장 손실에 대해 책임을 지지 않습니다. 귀하의 결정에 대한 책임은 전적으로 귀하에게 있습니다. 잃어도 감당할 수 없는 자금을 투입하지 마십시오.',
  hi: 'बाज़ार जोखिम सूचना: लॉन्च के बाद डिजिटल परिसंपत्तियाँ और NFT बाज़ार के उतार-चढ़ाव के अधीन होते हैं और अपने मूल्य का एक हिस्सा या पूरा मूल्य खो सकते हैं। यह परियोजना लाभ की गारंटी नहीं देती, बड़े या किसी भी प्रकार के प्रतिफल का वादा नहीं करती, और लॉन्च के बाद NFT खरीदने, बेचने या रखने से होने वाले नुकसान सहित बाज़ार में आपको हो सकने वाले किसी भी नुकसान के लिए उत्तरदायी नहीं है। आपके निर्णयों के लिए आप स्वयं ही जिम्मेदार हैं; ऐसे धन का उपयोग न करें जिसे खोना आप वहन नहीं कर सकते।',
};

export function LegalModal({ kind, onClose }: { kind: 'terms' | 'privacy' | null; onClose: () => void }) {
  const app = useApp(); const { t } = app;
  const ar = app.lang === 'ar';
  const align = ar ? 'right' : 'left';
  const title = kind === 'terms' ? t.termsTitle : t.privacyTitle;
  const base = kind === 'terms' ? (ar ? TERMS_AR : TERMS_EN) : (ar ? PRIVACY_AR : PRIVACY_EN);
  // The formal market-risk notice is part of the Terms in all 12 languages.
  const body = kind === 'terms'
    ? [...base.slice(0, -1), WALLET_FUTURES_NOTICE[app.lang],
      MARKET_RISK_NOTICE[app.lang], base[base.length - 1]!]
    : [...base.slice(0, -1), WALLET_FUTURES_NOTICE[app.lang], base[base.length - 1]!];
  return (
    <Modal visible={!!kind} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={{ flex: 1, backgroundColor: 'rgba(10,4,24,0.72)' }} onPress={onClose} />
      <View style={{
        backgroundColor: colors.bg2, borderTopColor: colors.goldDark, borderTopWidth: 1,
        borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 22, maxHeight: '84%',
        width: '100%', maxWidth: 560, alignSelf: 'center',
      }}>
        <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 12 }}>
          <Text style={{ color: colors.text, fontSize: 21, lineHeight: 28, fontWeight: '900', textAlign: align, flexShrink: 1 }}>
            {title}
          </Text>
          {body.map((p, i) => (
            <Text key={i} style={{
              color: colors.muted, fontSize: 14, lineHeight: 22, textAlign: align, flexShrink: 1,
            }}>{p}</Text>
          ))}
          <GhostButton label={t.back} onPress={onClose} />
        </ScrollView>
      </View>
    </Modal>
  );
}

export function TermsCheckbox({ agreed, setAgreed }: {
  agreed: boolean; setAgreed: (v: boolean) => void;
}) {
  const app = useApp(); const { t } = app;
  const ar = app.lang === 'ar';
  const align = ar ? 'right' : 'left';
  const [legal, setLegal] = useState<'terms' | 'privacy' | null>(null);
  // Original sign-in look: the two links sit side by side on one row,
  // each in exactly half the row (flex: 1, minWidth: 0), so long
  // translations wrap/shrink inside their own half in all 12 languages
  // instead of overlapping each other or leaving the screen.
  const link = (kind: 'terms' | 'privacy', label: string) => (
    <Pressable key={kind} onPress={() => setLegal(kind)} accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => ({
        flex: 1, minWidth: 0, maxWidth: '50%', minHeight: 44,
        justifyContent: 'center', paddingVertical: 6, paddingHorizontal: 4,
        opacity: pressed ? 0.8 : 1,
      })}>
      <Text adjustsFontSizeToFit minimumFontScale={0.7} numberOfLines={2} style={{
        color: colors.gold, fontWeight: '800', fontSize: 14, lineHeight: 19,
        textDecorationLine: 'underline', textAlign: 'center', flexShrink: 1,
      }}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={{ gap: 8, width: '100%', maxWidth: '100%' }}>
      <Pressable onPress={() => setAgreed(!agreed)} accessibilityRole="checkbox"
        accessibilityState={{ checked: agreed }} accessibilityLabel={t.agreeTerms}
        style={{
          flexDirection: ar ? 'row-reverse' : 'row',
          alignItems: 'center', gap: 10, paddingVertical: 6, width: '100%', maxWidth: '100%',
        }}>
        <View style={{
          width: 26, height: 26, flexShrink: 0, borderRadius: 8, alignItems: 'center', justifyContent: 'center',
          borderWidth: 1.5, borderColor: colors.gold,
          backgroundColor: agreed ? colors.gold : 'transparent',
        }}>
          {agreed && <Text style={{ color: colors.goldText, fontWeight: '900', fontSize: 16 }}>✓</Text>}
        </View>
        <Text style={{ color: colors.text, fontSize: 14, lineHeight: 20, flex: 1, minWidth: 0, textAlign: align }}>
          {t.agreeTerms}
        </Text>
      </Pressable>
      <View style={{
        flexDirection: ar ? 'row-reverse' : 'row', alignItems: 'center',
        gap: 16, paddingHorizontal: 36, width: '100%', maxWidth: '100%',
      }}>
        {link('terms', t.termsTitle)}
        {link('privacy', t.privacyTitle)}
      </View>
      <LegalModal kind={legal} onClose={() => setLegal(null)} />
    </View>
  );
}
