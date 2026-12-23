import React, { useState } from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { useApp } from '../state/AppContext';
import { GhostButton } from './ui';
import { colors } from '../theme';

const TERMS_EN = [
  'LuminaSouls DEX is currently in its testnet phase on Ethereum Sepolia. All tokens, balances, points and rewards are test assets with no real monetary value.',
  'Sign-in is with Google. A test wallet is created automatically on your device and linked to your Google account. You are responsible for your device, your Google account, and for keeping a copy of your recovery phrase (Settings). We cannot recover a lost wallet or seed phrase.',
  'Trading, staking, presales and points during Season 0 are for testing and community rewards (leaderboard tiers). Prices are set by test liquidity and can move sharply. Nothing here is financial advice or an offer of securities.',
  'Do not abuse the faucet, points, codes or presales (Sybil farming, bots, exploits). The project may warn, ban, and hold platform-held points/assets in escrow pending an appeal, as described in the app.',
  'Mainnet trading is locked until an independent security audit. Features may change or reset during testnet.',
  'Support: support@luminasouls.xyz',
];
const TERMS_AR = [
  'منصة LuminaSouls DEX في مرحلة الشبكة التجريبية (Ethereum Sepolia). كل العملات والأرصدة والنقاط والمكافآت أصول اختبار بلا قيمة مالية حقيقية.',
  'تسجيل الدخول بجوجل، وتُنشأ محفظة اختبار تلقائيًا على جهازك وتُربط بحساب جوجل. أنت مسؤول عن جهازك وحسابك وعن حفظ نسخة من عبارة الاسترداد من الإعدادات. لا نستطيع استرداد محفظة أو عبارة ضائعة.',
  'التداول والتخزين والبيع المسبق والنقاط في Season 0 للاختبار ومكافآت المجتمع (فئات المتصدرين). الأسعار تحددها سيولة اختبارية وقد تتحرك بحدة. لا شيء هنا نصيحة مالية.',
  'يُمنع إساءة استخدام الصنبور والنقاط والرموز والبيع المسبق (حسابات وهمية، حسابات آلية، استغلال ثغرات). قد ينبّه المشروع أو يحظر ويحتجز النقاط/الأصول داخل المنصة في حساب الاحتجاز لحين الاستئناف كما هو موضح في التطبيق.',
  'التداول على الشبكة الرئيسية مقفول حتى تدقيق أمني مستقل، وقد تتغير الميزات أو تُصفّر أثناء مرحلة الاختبار.',
  'الدعم: support@luminasouls.xyz',
];
const PRIVACY_EN = [
  'Your wallet keys and seed phrase are generated and stored encrypted on your device only. They are never sent to us or to Google.',
  'Google sign-in gives the app your name, email and profile picture for your profile/session. The admin check compares a hash of the email; your email is not published.',
  'Blockchain activity on Sepolia is public by nature (wallet address, transactions, points events).',
  'App preferences (language, platform settings) and your encrypted automatic wallet are stored locally on your device. Sign-in is with Google only; there is no external-wallet connection.',
  'We do not sell personal data. For questions or deletion requests: support@luminasouls.xyz',
];
const PRIVACY_AR = [
  'مفاتيح محفظتك وعبارة الاسترداد تُنشأ وتُحفظ مشفرة على جهازك فقط، ولا تُرسل إلينا أو إلى جوجل أبدًا.',
  'تسجيل الدخول بجوجل يعطي التطبيق اسمك وبريدك وصورتك للملف الشخصي والجلسة. التحقق من صلاحية الإدارة يقارن بصمة البريد، ولا يُنشر بريدك.',
  'نشاط سلسلة الكتل على Sepolia عام بطبيعته (عنوان المحفظة والمعاملات وأحداث النقاط).',
  'تفضيلات التطبيق (اللغة، إعدادات المنصة) ومحفظتك التلقائية المشفرة محفوظة محليًا على جهازك. الدخول باستخدام جوجل فقط، ولا يوجد ربط بمحفظة خارجية.',
  'لا نبيع بيانات شخصية. للأسئلة أو طلبات الحذف: support@luminasouls.xyz',
];

export function LegalModal({ kind, onClose }: { kind: 'terms' | 'privacy' | null; onClose: () => void }) {
  const app = useApp(); const { t } = app;
  const ar = app.lang === 'ar';
  const title = kind === 'terms' ? t.termsTitle : t.privacyTitle;
  const body = kind === 'terms' ? (ar ? TERMS_AR : TERMS_EN) : (ar ? PRIVACY_AR : PRIVACY_EN);
  return (
    <Modal visible={!!kind} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={{ flex: 1, backgroundColor: 'rgba(10,4,24,0.72)' }} onPress={onClose} />
      <View style={{
        backgroundColor: colors.bg2, borderTopColor: colors.goldDark, borderTopWidth: 1,
        borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 22, maxHeight: '84%',
      }}>
        <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 12 }}>
          <Text style={{ color: colors.text, fontSize: 21, fontWeight: '900', textAlign: ar ? 'right' : 'left' }}>
            {title}
          </Text>
          {body.map((p, i) => (
            <Text key={i} style={{
              color: colors.muted, fontSize: 14, lineHeight: 22, textAlign: ar ? 'right' : 'left',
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
  const [legal, setLegal] = useState<'terms' | 'privacy' | null>(null);
  return (
    <View style={{ gap: 6 }}>
      <Pressable onPress={() => setAgreed(!agreed)} style={{
        flexDirection: app.lang === 'ar' ? 'row-reverse' : 'row',
        alignItems: 'center', gap: 10, paddingVertical: 6,
      }}>
        <View style={{
          width: 26, height: 26, borderRadius: 8, alignItems: 'center', justifyContent: 'center',
          borderWidth: 1.5, borderColor: colors.gold,
          backgroundColor: agreed ? colors.gold : 'transparent',
        }}>
          {agreed && <Text style={{ color: colors.goldText, fontWeight: '900', fontSize: 16 }}>✓</Text>}
        </View>
        <Text style={{ color: colors.text, fontSize: 14, flex: 1, textAlign: app.lang === 'ar' ? 'right' : 'left' }}>
          {t.agreeTerms}
        </Text>
      </Pressable>
      <View style={{
        flexDirection: app.lang === 'ar' ? 'row-reverse' : 'row', gap: 16,
        paddingHorizontal: 36,
      }}>
        <Pressable onPress={() => setLegal('terms')}>
          <Text style={{ color: colors.gold, fontWeight: '800', textDecorationLine: 'underline' }}>{t.termsTitle}</Text>
        </Pressable>
        <Pressable onPress={() => setLegal('privacy')}>
          <Text style={{ color: colors.gold, fontWeight: '800', textDecorationLine: 'underline' }}>{t.privacyTitle}</Text>
        </Pressable>
      </View>
      <LegalModal kind={legal} onClose={() => setLegal(null)} />
    </View>
  );
}
