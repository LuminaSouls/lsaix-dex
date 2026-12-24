import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Image, Pressable, Share, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useApp } from '../state/AppContext';
import { useTxConfirm } from './TxConfirm';
import { Card, ErrorText, Field, GhostButton, GoldButton, Row, Sub, Title, s } from './ui';
import { colors } from '../theme';
import { shortAddr } from '../utils/format';
import {
  REFERRAL_BADGE_TIERS, findReferralBadge, referralBadgeDescription, referralBadgeName,
  CHECKIN_BADGE_TIERS, checkinBadgeName, findCheckinBadge, normalizeShortReferralCode, referralCodeFor, referralLinkFor, referrerFromCode, type ReferralRecord,
} from '../chain/referral';
import { fetchBadges, type BadgeView } from '../chain/badges';
import { badgesDeployed } from '../config/contracts';
import { BADGE_ART, BADGE_ART_DATA } from './badgeArt';
import { useGridLayout } from './useGridLayout';
import { demoBadgeEligible } from '../chain/demo';
import { demoBadgeView } from '../chain/badges';
import { fetchReferrals, fetchReferralRegistry, resolveReferrerCode } from '../chain/rewards';

export const PENDING_REF_KEY = 'lsaix.pendingReferral.v1';
const STR = {
  ar: {
    title: 'دعوة صديق', desc: 'ادعُ أصدقاءك إلى المنصة: تحصل على نقاط ويحصل المدعو على نقاط بعد اعتماد الإدارة.',
    myCode: 'رمز الدعوة الخاص بك', myLink: 'رابط الدعوة', copy: 'نسخ', share: 'مشاركة', copied: 'تم النسخ',
    enter: 'هل لديك رمز دعوة؟ أدخله هنا', claim: 'تسجيل الإحالة', bound: 'إحالتك مسجلة',
    pending: 'بانتظار اعتماد الإدارة', approved: 'معتمدة وقد مُنحت النقاط',
    mine: 'إحالاتي', none: 'لا توجد إحالات بعد. شارك رابطك للبدء.', count: 'عدد الإحالات', earned: 'نقاط كسبتها من الإحالات',
    youGet: 'نقاطك كمُحيل', theyGet: 'نقاط المدعو', limit: 'ملاحظة: عقد النقاط الحالي لا يدعم الإحالات تلقائيًا، لذلك يتم التسجيل بمعاملة على شبكة اختبار Robinhood Chain، ويتم الاعتماد ومنح النقاط من الإدارة.',
    invalid: 'رمز إحالة غير صالح', self: 'لا يمكنك إحالة نفسك', already: 'سجّلت إحالة من قبل',
    adminTitle: 'إحالات دعوة صديق', total: 'إجمالي الإحالات', pend: 'بانتظار الاعتماد', appr: 'معتمدة',
    pointsIssued: 'نقاط إحالات مُنحت', approve: 'اعتماد ومنح النقاط', referrer: 'المُحيل', invitee: 'المدعو',
    refPts: 'نقاط المُحيل', invPts: 'نقاط المدعو', savePts: 'حفظ إعدادات النقاط', refresh: 'تحديث',
    loadErr: 'تعذر تحميل الإحالات من السلسلة', empty: 'لا توجد إحالات مسجلة بعد',
    checkinBadgeTitle: 'شارات التسجيل اليومي', checkinBadgeDesc: 'شارة اليوم الأول وشارة لكل أسبوع لمدة 12 أسبوعًا: يجب التسجيل كل يوم، والسلسلة المتصلة هي الشرط (7/14/…/84 يومًا). إذا فاتك يوم، تعود السلسلة إلى البداية.', checkinStreak: 'سلسلتك الحالية', checkinDay: 'يوم', checkinFirstDay: 'أول تسجيل يومي', badgeTitle: 'شارات الإحالات', badgeDesc: 'عند 10 و50 و100 و500 إحالة معتمدة تُسك شارة بصورة من المجموعة.',
    badgeProgress: 'إحالات معتمدة', badgeMint: 'سك الشارة', badgeOwned: 'مسكوكة ✓',
    badgeWaitAdmin: 'لقد بلغت العدد المطلوب، وبانتظار اعتماد الإدارة لتتمكن من السك.',
    badgeNotCreated: 'لم تُنشأ الشارة بعد من الإدارة.', badgePrice: 'سعر السك',
    badgeFree: 'مجاني', badgeRemaining: 'المتبقي', badgeSoulbound: 'شارة غير قابلة للنقل: مرتبطة بمحفظتك ولا يمكن نقلها أو بيعها أبدًا.', codeActivate: 'فعّل رمزك القصير (معاملة واحدة)', codeActive: '✓ رمزك القصير مفعّل', codeActivating: 'جارٍ التفعيل…', badgeAdminTitle: 'شارات الإحالات (أدمن)',
    badgeCreate: 'إنشاء شارة', badgeWhitelist: 'اعتماد المستحقين للسك', badgeEligible: 'مستحقون',
    badgeNote: 'عقد الشارات الحالي لا يعرف عدد الإحالات، لذلك تعتمد الشارة على القائمة البيضاء اليدوية: تنشئها الإدارة وتعتمد المستحقين، ويقوم المستخدم بسكها بنفسه عبر معاملة على شبكة اختبار Robinhood Chain.',
    settingsNote: 'الإعدادات محفوظة على هذا الجهاز وتُستخدم عند الاعتماد من هنا؛ المنح نفسه على السلسلة.',
  },
  en: {
    title: 'Invite a friend', desc: 'Invite friends to the platform: you earn points and they earn points after admin approval.',
    myCode: 'Your invite code', myLink: 'Invite link', copy: 'Copy', share: 'Share', copied: 'Copied',
    enter: 'Have an invite code? Paste it here', claim: 'Register referral', bound: 'Your referral is registered',
    pending: 'Waiting for admin approval', approved: 'Approved — points awarded',
    mine: 'My referrals', none: 'No referrals yet — share your link to start', count: 'Referrals', earned: 'Points earned from referrals',
    youGet: 'Your points as referrer', theyGet: 'Invitee points', limit: 'Note: the current points contract has no referral entrypoint, so registration is a Robinhood Chain Testnet transaction and approval/points are granted by the admin.',
    invalid: 'Invalid referral code', self: 'You cannot refer yourself', already: 'Referral already registered',
    adminTitle: 'Invite-a-friend referrals', total: 'Total referrals', pend: 'Pending approval', appr: 'Approved',
    pointsIssued: 'Referral points issued', approve: 'Approve & award points', referrer: 'Referrer', invitee: 'Invitee',
    refPts: 'Referrer points', invPts: 'Invitee points', savePts: 'Save points settings', refresh: 'Refresh',
    loadErr: 'Could not load referrals from chain', empty: 'No referrals registered yet',
    checkinBadgeTitle: 'Daily check-in NFT badges', checkinBadgeDesc: 'First Day badge + a badge every week for 12 weeks: check in every day — the live streak is the condition (7/14/…/84 days). Missing a day resets the streak.', checkinStreak: 'Your current streak', checkinDay: 'days', checkinFirstDay: 'first daily check-in', badgeTitle: 'Referral NFT badges', badgeDesc: 'At 10, 50, 100 and 500 approved referrals you mint an NFT badge (ERC1155) with collection artwork.',
    badgeProgress: 'approved referrals', badgeMint: 'Mint NFT badge', badgeOwned: 'Minted ✓',
    badgeWaitAdmin: 'Tier reached — waiting for admin approval to mint',
    badgeNotCreated: 'Badge not created by admin yet', badgePrice: 'Mint price',
    badgeFree: 'Free', badgeRemaining: 'remaining', badgeSoulbound: 'Soulbound: tied to your wallet, can never be transferred or sold', codeActivate: 'Activate your short code (one transaction)', codeActive: '✓ Your short code is active', codeActivating: 'Activating…', badgeAdminTitle: 'Referral badges (admin)',
    badgeCreate: 'Create badge', badgeWhitelist: 'Approve eligible to mint', badgeEligible: 'eligible',
    badgeNote: 'The deployed badges contract cannot count referrals, so badges are ManualWhitelist: admin creates them and approves eligible referrers; the user mints with a Robinhood Chain Testnet transaction.',
    settingsNote: 'Settings are saved on this device and used when approving from here; the award itself is on-chain.',
  },
} as const;

function useReferrals() {
  const app = useApp();
  const [records, setRecords] = useState<ReferralRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(async () => {
    if (app.demoMode) { setRecords([]); return; }
    setLoading(true); setErr(null);
    try { setRecords(await fetchReferrals()); }
    catch { setErr('load'); }
    finally { setLoading(false); }
  }, [app.demoMode]);
  useEffect(() => { void load(); }, [load, app.activity.length]);
  return { records, loading, err, load };
}

/** Invite-a-friend card. `showBadges` is only for the standalone invite
 *  page; on Rewards the referral badges live once in BadgesGallery, so
 *  the card must not repeat them there. */
export function ReferralCard({ showBadges = false }: { showBadges?: boolean }) {
  const app = useApp(); const { t } = app;
  const L = app.lang === 'ar' ? STR.ar : STR.en;
  const tx = useTxConfirm();
  const { records, loading, err, load } = useReferrals();
  const [input, setInput] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [codeActive, setCodeActive] = useState<boolean | null>(null);
  useEffect(() => {
    if (app.demoMode || !app.address) { setCodeActive(app.demoMode ? true : null); return; }
    fetchReferralRegistry()
      .then((reg) => setCodeActive(reg.includes((app.address ?? '').toLowerCase())))
      .catch(() => setCodeActive(null));
  }, [app.demoMode, app.address, app.activity.length]);
  const activateCode = () => {
    tx.confirm({
      title: L.codeActivate, rows: [[L.myCode, code]],
      platformFeeSoul: null,
      networkFee: app.demoMode ? '~0.0003 ETH' : t.gasPaidInEth,
      action: async () => {
        if (app.demoMode) { setCodeActive(true); return; }
        await app.doRegisterReferralCode();
      },
      after: () => setCodeActive(true),
    });
  };
  useEffect(() => {
    AsyncStorage.getItem(PENDING_REF_KEY).then((v) => { if (v) setInput(v); }).catch(() => undefined);
  }, []);
  const code = app.address ? referralCodeFor(app.address) : '';
  const link = app.address ? referralLinkFor(app.address) : '';
  const me = (app.address ?? '').toLowerCase();
  const mine = records.filter((r) => r.referrer === me);
  const myClaim = records.find((r) => r.invitee === me);
  const demoBound = app.demoMode ? app.demo?.rewards.referral.boundReferrer : '';
  const earned = mine.reduce((a, r) => a + r.referrerPoints, 0) + (myClaim?.inviteePoints ?? 0);
  const refPts = app.demoMode ? (app.demo?.rewards.referral.referrerPoints ?? 20) : app.platformSettings.referralReferrerPoints;
  const invPts = app.demoMode ? (app.demo?.rewards.referral.inviteePoints ?? 50) : app.platformSettings.referralInviteePoints;
  const copy = (v: string) => void Clipboard.setStringAsync(v).then(() => Alert.alert(L.copied));
  const claim = async () => {
    setMsg(null);
    const referrer = app.demoMode
      ? (referrerFromCode(input)
        ?? (normalizeShortReferralCode(input) === code && app.address ? app.address : null))
      : await resolveReferrerCode(input).catch(() => null);
    if (!referrer) { setMsg(L.invalid); return; }
    if (me && referrer.toLowerCase() === me) { setMsg(L.self); return; }
    if (myClaim || demoBound) { setMsg(L.already); return; }
    tx.confirm({
      title: L.title, to: referrer,
      rows: [[L.referrer, shortAddr(referrer)], [L.invPts, `+${invPts}`], [L.refPts, `+${refPts}`]],
      platformFeeSoul: null,
      networkFee: app.demoMode ? '~0.0003 ETH' : t.gasPaidInEth,
      action: async () => { await app.doClaimReferral(referrer); },
      after: () => { setInput(''); void AsyncStorage.removeItem(PENDING_REF_KEY); void load(); },
    });
  };
  return (
    <Card>
      <Title>★ {L.title}</Title>
      <Sub>{L.desc}</Sub>
      <Row><Text style={s.label}>{L.youGet}</Text><Text style={{ color: colors.gold, fontWeight: '900' }}>+{refPts}</Text></Row>
      <Row><Text style={s.label}>{L.theyGet}</Text><Text style={{ color: colors.gold, fontWeight: '900' }}>+{invPts}</Text></Row>
      <Text style={s.label}>{L.myCode}</Text>
      <Pressable disabled={!code} onPress={() => copy(code)}
        accessibilityRole="button" accessibilityLabel={`${L.copy} · ${L.myCode}`}
        style={({ pressed }) => ({
          flexDirection: 'row', alignItems: 'center', gap: 10,
          opacity: pressed ? 0.7 : 1, minHeight: 48,
        })}>
        <Text style={{ color: colors.gold, fontWeight: '900', fontSize: 28, letterSpacing: 2, writingDirection: 'ltr', textAlign: 'left', flexShrink: 1 }}>{code || '—'}</Text>
        {!!code && <Text style={{ color: colors.gold, fontSize: 24, fontWeight: '900' }}>⧉</Text>}
      </Pressable>
      {codeActive === true
        ? <Sub>{L.codeActive}</Sub>
        : codeActive === false && (
          <GoldButton label={L.codeActivate} disabled={!code || app.chainId === 1} onPress={activateCode} />)}
      <Text style={s.label}>{L.myLink}</Text>
      <Text selectable numberOfLines={2} style={{ color: colors.muted, fontSize: 12, writingDirection: 'ltr', textAlign: 'left' }}>{link || '—'}</Text>
      <Row>
        <GhostButton grow label={L.copy} disabled={!code} onPress={() => copy(link)} />
        <GhostButton grow label={L.share} disabled={!code}
          onPress={() => void Share.share({ message: `${L.title} — LuminaSouls DEX\n${link}\n${code}` })} />
      </Row>
      {myClaim || demoBound ? (
        <Sub>✓ {L.bound} · {myClaim?.status === 'approved' || app.demoMode ? L.approved : L.pending}</Sub>
      ) : (
        <>
          <Text style={s.label}>{L.enter}</Text>
          <Field value={input} onChangeText={(v) => { setInput(v.toUpperCase()); setMsg(null); }}
            placeholder="LS-XXXXXX" autoCapitalize="characters" autoCorrect={false} maxLength={80} />
          <ErrorText text={msg} />
          <GoldButton label={L.claim} disabled={!input.trim() || app.chainId === 1} onPress={() => void claim()} />
        </>
      )}
      <Title>{L.mine}</Title>
      {loading && <ActivityIndicator color={colors.gold} />}
      {err && <><ErrorText text={L.loadErr} /><GhostButton label={L.refresh} onPress={() => void load()} /></>}
      {!loading && !err && (
        <>
          <Row><Text style={s.label}>{L.count}</Text><Text style={s.value}>{mine.length}</Text></Row>
          <Row><Text style={s.label}>{L.earned}</Text><Text style={{ color: colors.gold, fontWeight: '900' }}>{earned}</Text></Row>
          {mine.length === 0 ? <Sub>{L.none}</Sub> : mine.slice(0, 20).map((r) => (
            <Row key={r.invitee}>
              <Text style={[s.value, { writingDirection: 'ltr' }]}>{shortAddr(r.invitee)}</Text>
              <Text style={{ color: r.status === 'approved' ? colors.success : colors.muted, fontWeight: '800' }}>
                {r.status === 'approved' ? `✓ +${r.referrerPoints}` : L.pending}
              </Text>
            </Row>
          ))}
        </>
      )}
      {showBadges && (
        <ReferralBadges approvedCount={mine.filter((r) => r.status === 'approved').length
        + (app.demoMode ? (app.demo?.rewards.referral.referrals.length ?? 0) : 0)} />
      )}
      <Sub>{L.limit}</Sub>
      {tx.element}
    </Card>
  );
}

export function ReferralAdmin() {
  const app = useApp(); const { t } = app;
  const L = app.lang === 'ar' ? STR.ar : STR.en;
  const tx = useTxConfirm();
  const { records, loading, err, load } = useReferrals();
  const [refPts, setRefPts] = useState(String(app.platformSettings.referralReferrerPoints));
  const [invPts, setInvPts] = useState(String(app.platformSettings.referralInviteePoints));
  useEffect(() => {
    setRefPts(String(app.platformSettings.referralReferrerPoints));
    setInvPts(String(app.platformSettings.referralInviteePoints));
  }, [app.platformSettings.referralReferrerPoints, app.platformSettings.referralInviteePoints]);
  const pending = records.filter((r) => r.status === 'pending');
  const approved = records.filter((r) => r.status === 'approved');
  const issued = records.reduce((a, r) => a + r.referrerPoints + r.inviteePoints, 0);
  const save = () => {
    const rp = Math.max(0, Math.min(100000, parseInt(refPts, 10) || 0));
    const ip = Math.max(0, Math.min(100000, parseInt(invPts, 10) || 0));
    void app.updatePlatformSettings({ referralReferrerPoints: rp, referralInviteePoints: ip })
      .then(() => Alert.alert(L.savePts));
  };
  const approve = (r: ReferralRecord) => {
    const rp = app.platformSettings.referralReferrerPoints;
    const ip = app.platformSettings.referralInviteePoints;
    tx.confirm({
      title: L.approve, to: r.invitee,
      rows: [[L.referrer, r.referrer], [L.invitee, r.invitee], [L.refPts, `+${rp}`], [L.invPts, `+${ip}`]],
      platformFeeSoul: null,
      networkFee: app.demoMode ? '~0.0003 ETH' : t.gasPaidInEth,
      action: async () => { await app.doApproveReferral(r); },
      after: () => void load(),
    });
  };
  return (
    <Card>
      <Title>★ {L.adminTitle}</Title>
      {loading && <ActivityIndicator color={colors.gold} />}
      {err && <ErrorText text={L.loadErr} />}
      <Row><Text style={s.label}>{L.total}</Text><Text style={s.value}>{records.length}</Text></Row>
      <Row><Text style={s.label}>{L.pend}</Text><Text style={s.value}>{pending.length}</Text></Row>
      <Row><Text style={s.label}>{L.appr}</Text><Text style={s.value}>{approved.length}</Text></Row>
      <Row><Text style={s.label}>{L.pointsIssued}</Text><Text style={{ color: colors.gold, fontWeight: '900' }}>{issued}</Text></Row>
      <Text style={s.label}>{L.refPts}</Text>
      <Field value={refPts} onChangeText={setRefPts} keyboardType="number-pad" />
      <Text style={s.label}>{L.invPts}</Text>
      <Field value={invPts} onChangeText={setInvPts} keyboardType="number-pad" />
      <GhostButton label={L.savePts} onPress={save} />
      <Sub>{L.settingsNote}</Sub>
      <GhostButton label={L.refresh} onPress={() => void load()} />
      {!loading && records.length === 0 && <Sub>{L.empty}</Sub>}
      {records.slice(0, 50).map((r) => (
        <View key={r.invitee} style={{ gap: 6, borderTopWidth: 1, borderTopColor: colors.borderSoft, paddingTop: 10 }}>
          <Row><Text style={s.label}>{L.referrer}</Text>
            <Text style={[s.value, { writingDirection: 'ltr' }]}>{shortAddr(r.referrer)}</Text></Row>
          <Row><Text style={s.label}>{L.invitee}</Text>
            <Text style={[s.value, { writingDirection: 'ltr' }]}>{shortAddr(r.invitee)}</Text></Row>
          <Row><Text style={s.label}>{r.status === 'approved' ? L.approved : L.pending}</Text>
            <Text style={s.value}>+{r.referrerPoints} / +{r.inviteePoints}</Text></Row>
          {r.status === 'pending' && (
            <GoldButton label={L.approve} disabled={app.chainId === 1} onPress={() => approve(r)} />
          )}
        </View>
      ))}
      <ReferralBadgeAdmin records={records} />
      {tx.element}
    </Card>
  );
}

function useChainBadges() {
  const app = useApp();
  const [badges, setBadges] = useState<BadgeView[]>([]);
  const load = useCallback(async () => {
    if (app.demoMode) {
      const demo = app.demo;
      setBadges(demo ? demo.badges.list.map((b) => demoBadgeView(
        b, demo.badges.owned.includes(b.id), demoBadgeEligible(demo, b, app.address))) : []);
      return;
    }
    if (!badgesDeployed) { setBadges([]); return; }
    try { setBadges(await fetchBadges(app.address)); } catch { setBadges([]); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app.demoMode, app.address, app.demo, app.activity.length]);
  useEffect(() => { void load(); }, [load]);
  return { badges, load };
}

const badgePriceText = (wei: bigint, free: string): string =>
  wei === 0n ? free : `${Number(wei) / 1e18} ETH`;

/** One badge tier row, laid out exactly like the website's `.list-item`
 *  (apps/web Referral.tsx): 144×144 square artwork, `contain` on #160b2e,
 *  radius 16, lock at the inline-start corner, text column beside it,
 *  small pill mint button. The image must never shrink (no flexShrink /
 *  percentage maxWidth): the artwork is portrait, so a squeezed width
 *  with a fixed height is what made it look tall and narrow. In RTL the
 *  row reverses so the artwork sits on the right, like the website. */
function TierBadgeCard(p: {
  artKey: string; title: string; progress: string; pct: number;
  reached: boolean; owned: boolean; rtl: boolean; width: number; isLast: boolean;
  soulbound: string; ownedLabel: string; lockedLabel: string;
  remainingLabel: string; mintLabel: string; mintable: boolean;
  waitLabel: string | null; onMint: () => void;
}) {
  const dim = !p.reached && !p.owned;
  return (
    <View style={{
      width: p.width, flexDirection: p.rtl ? 'row-reverse' : 'row', flexWrap: 'wrap',
      alignItems: 'flex-start', gap: 12, paddingVertical: 12,
      borderBottomWidth: p.isLast ? 0 : 1, borderBottomColor: colors.borderSoft,
    }}>
      <View style={{ flexShrink: 0 }}>
        <Image source={BADGE_ART[p.artKey]}
          style={{
            width: 144, height: 144, borderRadius: 16, backgroundColor: '#160b2e',
            opacity: dim ? 0.78 : 1,
          }}
          resizeMode="contain" accessibilityLabel={p.title} />
        {dim && (
          <Text style={{
            position: 'absolute', top: 6, fontSize: 26,
            ...(p.rtl ? { right: 6 } : { left: 6 }),
          }}>🔒</Text>)}
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
        <Text style={{ color: colors.text, fontWeight: '900', fontSize: 13, lineHeight: 20, textAlign: p.rtl ? 'right' : 'left' }}>
          {p.title} · NFT
        </Text>
        <Text style={[s.label, { textAlign: p.rtl ? 'right' : 'left' }]}>{p.progress}</Text>
        <View style={{ height: 8, borderRadius: 999, marginVertical: 2, backgroundColor: '#241543', overflow: 'hidden' }}>
          <View style={{ width: `${p.pct}%`, height: '100%', backgroundColor: colors.gold }} />
        </View>
        <Text style={{ color: colors.muted, fontSize: 12, lineHeight: 18, textAlign: p.rtl ? 'right' : 'left' }}>
          {p.soulbound}
        </Text>
        {p.owned ? (
          <Text style={{ color: colors.gold, fontWeight: '900', fontSize: 13, textAlign: p.rtl ? 'right' : 'left' }}>{p.ownedLabel}</Text>
        ) : !p.reached ? (
          <>
            <Text style={{ color: colors.text, fontWeight: '900', fontSize: 13, textAlign: p.rtl ? 'right' : 'left' }}>{p.lockedLabel}</Text>
            <Text style={{ color: colors.muted, fontSize: 12, textAlign: p.rtl ? 'right' : 'left' }}>{p.remainingLabel}</Text>
            <View style={{ alignSelf: p.rtl ? 'flex-end' : 'flex-start', marginTop: 4 }}>
              <GoldButton compact label={`🔒 ${p.mintLabel}`} disabled onPress={() => undefined} />
            </View>
          </>
        ) : p.mintable ? (
          <View style={{ alignSelf: p.rtl ? 'flex-end' : 'flex-start', marginTop: 4 }}>
            <GoldButton compact label={p.mintLabel} onPress={p.onMint} />
          </View>
        ) : (
          <Text style={{ color: colors.muted, fontSize: 12, textAlign: p.rtl ? 'right' : 'left' }}>{p.waitLabel}</Text>
        )}
      </View>
    </View>
  );
}

/** Referral NFT badges (10/50/100/500 approved referrals): progress +
 *  real mint (LuminaBadges.claim, ERC1155 soulbound) once the admin has
 *  created the badge and whitelisted the referrer. */
export function ReferralBadges({ approvedCount: given }: { approvedCount?: number }) {
  const { records } = useReferrals();
  const app = useApp(); const { t } = app;
  const L = app.lang === 'ar' ? STR.ar : STR.en;
  const tx = useTxConfirm();
  const { badges, load } = useChainBadges();
  const me = (app.address ?? '').toLowerCase();
  const approvedCount = given ?? records.filter(
    (r) => r.referrer === me && r.status === 'approved').length;
  const mint = (threshold: number, b: BadgeView) => {
    if (approvedCount < threshold) return; // locked until tier completed
    tx.confirm({
      title: `${L.badgeMint} — ${threshold}`,
      rows: [[L.badgeProgress, `${approvedCount} / ${threshold}`],
        [L.badgePrice, badgePriceText(b.claimPriceWei, L.badgeFree)]],
      platformFeeSoul: null,
      networkFee: app.demoMode ? '~0.0003 ETH' : t.gasPaidInEth,
      total: badgePriceText(b.claimPriceWei, L.badgeFree),
      action: async () => { await app.doClaimBadge(b.id, b.claimPriceWei); },
      after: () => void load(),
    });
  };
  // Website: `.grid.cols-2` (2 columns, 1 on phone) of `.list-item` rows.
  const grid = useGridLayout({ gap: 16, minItem: 272, maxCols: 2 });
  return (
    <View style={{ gap: 10 }}>
      <Title>⬟ {L.badgeTitle}</Title>
      <Sub>{L.badgeDesc}</Sub>
      <View onLayout={grid.onLayout} style={{
        flexDirection: app.rtl ? 'row-reverse' : 'row', flexWrap: 'wrap', gap: 16, alignItems: 'flex-start',
      }}>
        {REFERRAL_BADGE_TIERS.map((tier, i) => {
          const b = findReferralBadge(badges, tier.threshold);
          const reached = approvedCount >= tier.threshold;
          const pct = Math.min(100, (approvedCount / tier.threshold) * 100);
          const mintable = !!b && !b.owned && reached && b.active
            && (b.canClaim === true || b.eligible === true || b.whitelisted === true)
            && app.chainId !== 1;
          return (
            <TierBadgeCard key={tier.threshold} artKey={tier.key}
              title={referralBadgeName(tier.threshold)}
              progress={`${L.badgeProgress}: ${Math.min(approvedCount, tier.threshold)} / ${tier.threshold}`}
              pct={pct} reached={reached} owned={!!b?.owned} rtl={app.rtl}
              width={grid.itemWidth} isLast={grid.cols === 1 && i === REFERRAL_BADGE_TIERS.length - 1}
              soulbound={L.badgeSoulbound} ownedLabel={L.badgeOwned}
              lockedLabel={t.badgeLockedReferral}
              remainingLabel={`${L.badgeRemaining}: ${tier.threshold - approvedCount} · ${approvedCount} / ${tier.threshold}`}
              mintLabel={L.badgeMint} mintable={mintable}
              waitLabel={!b ? L.badgeNotCreated : L.badgeWaitAdmin}
              onMint={() => { if (b) mint(tier.threshold, b); }} />
          );
        })}
      </View>
      <Sub>{L.badgeNote}</Sub>
      {tx.element}
    </View>
  );
}

/** Admin: create the 4 referral badges (ManualWhitelist, NFT artwork,
 *  free mint) and whitelist referrers who reached each tier. */
export function ReferralBadgeAdmin({ records }: { records: ReferralRecord[] }) {
  const app = useApp(); const { t } = app;
  const L = app.lang === 'ar' ? STR.ar : STR.en;
  const tx = useTxConfirm();
  const { badges, load } = useChainBadges();
  const approvedBy = new Map<string, number>();
  for (const r of records) {
    if (r.status === 'approved') approvedBy.set(r.referrer, (approvedBy.get(r.referrer) ?? 0) + 1);
  }
  const create = (threshold: number, image: string) => {
    tx.confirm({
      title: `${L.badgeCreate} — ${threshold}`,
      rows: [[L.badgeProgress, String(threshold)], [L.badgePrice, L.badgeFree]],
      platformFeeSoul: null,
      networkFee: app.demoMode ? '~0.0003 ETH' : t.gasPaidInEth,
      action: async () => {
        await app.doCreateBadge({
          name: referralBadgeName(threshold), description: referralBadgeDescription(threshold),
          imageURI: image, conditionType: 6, threshold: BigInt(threshold),
          claimPriceWei: 0n, maxSupply: 0n, claimStart: 0n, claimEnd: 0n, active: true,
        });
      },
      after: () => void load(),
    });
  };
  const whitelist = (threshold: number, b: BadgeView, users: string[]) => {
    tx.confirm({
      title: `${L.badgeWhitelist} — ${threshold}`,
      rows: [[L.badgeEligible, String(users.length)]],
      platformFeeSoul: null,
      networkFee: app.demoMode ? '~0.0003 ETH' : t.gasPaidInEth,
      action: async () => { await app.doSetBadgeWhitelist(b.id, users as never, true); },
      after: () => void load(),
    });
  };
  return (
    <View style={{ gap: 10, borderTopWidth: 1, borderTopColor: colors.borderSoft, paddingTop: 12 }}>
      <Title>⬟ {L.badgeAdminTitle}</Title>
      <Sub>{L.badgeNote}</Sub>
      {REFERRAL_BADGE_TIERS.map((tier) => {
        const b = findReferralBadge(badges, tier.threshold);
        const eligible = [...approvedBy.entries()]
          .filter(([, n]) => n >= tier.threshold).map(([a]) => a);
        return (
          <Row key={tier.threshold}>
            <Text style={s.label}>{tier.threshold} · {L.badgeEligible}: {eligible.length}</Text>
            {!b ? (
              <GoldButton label={L.badgeCreate} disabled={app.chainId === 1}
                onPress={() => create(tier.threshold, BADGE_ART_DATA[tier.key] || tier.image)} />
            ) : (
              <GhostButton label={L.badgeWhitelist} disabled={!eligible.length || app.chainId === 1}
                onPress={() => whitelist(tier.threshold, b, eligible)} />
            )}
          </Row>
        );
      })}
      {tx.element}
    </View>
  );
}

/** Daily check-in NFT badges: First Day + Week 1..12 (streak 7..84).
 *  Contract checks the live streak natively — no admin approval needed.
 *  Locked (big artwork + lock + remaining) until the streak completes. */
export function CheckinBadges({ streak, totalCheckIns }: { streak: number; totalCheckIns: number }) {
  const app = useApp(); const { t } = app;
  const L = app.lang === 'ar' ? STR.ar : STR.en;
  const tx = useTxConfirm();
  const { badges, load } = useChainBadges();
  const progressOf = (week: number, threshold: number) =>
    week === 0 ? Math.min(totalCheckIns, 1) : Math.min(streak, threshold);
  const mint = (week: number, threshold: number, b: BadgeView) => {
    if (progressOf(week, threshold) < threshold) return; // locked
    tx.confirm({
      title: `${L.badgeMint} — ${checkinBadgeName(week)}`,
      rows: [[L.checkinStreak, `${streak} / ${threshold}`],
        [L.badgePrice, badgePriceText(b.claimPriceWei, L.badgeFree)]],
      platformFeeSoul: null,
      networkFee: app.demoMode ? '~0.0003 ETH' : t.gasPaidInEth,
      total: badgePriceText(b.claimPriceWei, L.badgeFree),
      action: async () => { await app.doClaimBadge(b.id, b.claimPriceWei); },
      after: () => void load(),
    });
  };
  // Website: `.grid.cols-2` (2 columns, 1 on phone) of `.list-item` rows.
  const grid = useGridLayout({ gap: 16, minItem: 272, maxCols: 2 });
  return (
    <View style={{ gap: 10 }}>
      <Title>⬟ {L.checkinBadgeTitle}</Title>
      <Sub>{L.checkinBadgeDesc}</Sub>
      <Row><Text style={s.label}>{L.checkinStreak}</Text>
        <Text style={{ color: colors.gold, fontWeight: '900' }}>{streak} {L.checkinDay}</Text></Row>
      <View onLayout={grid.onLayout} style={{
        flexDirection: app.rtl ? 'row-reverse' : 'row', flexWrap: 'wrap', gap: 16, alignItems: 'flex-start',
      }}>
        {CHECKIN_BADGE_TIERS.map((tier, i) => {
          const b = findCheckinBadge(badges, tier.week);
          const prog = progressOf(tier.week, tier.threshold);
          const reached = prog >= tier.threshold;
          const pct = Math.min(100, (prog / tier.threshold) * 100);
          const mintable = !!b && !b.owned && reached && b.active
            && b.canClaim !== false && app.chainId !== 1;
          return (
            <TierBadgeCard key={tier.week} artKey={tier.key}
              title={checkinBadgeName(tier.week)}
              progress={`${tier.week === 0 ? L.checkinFirstDay : `${tier.threshold} ${L.checkinDay}`}: ${prog} / ${tier.threshold}`}
              pct={pct} reached={reached} owned={!!b?.owned} rtl={app.rtl}
              width={grid.itemWidth} isLast={grid.cols === 1 && i === CHECKIN_BADGE_TIERS.length - 1}
              soulbound={L.badgeSoulbound} ownedLabel={L.badgeOwned}
              lockedLabel={t.badgeLockedCheckin}
              remainingLabel={`${L.badgeRemaining}: ${tier.threshold - prog} ${L.checkinDay}`}
              mintLabel={L.badgeMint} mintable={mintable}
              waitLabel={!b ? L.badgeNotCreated : L.badgeWaitAdmin}
              onMint={() => { if (b) mint(tier.week, tier.threshold, b); }} />
          );
        })}
      </View>
      {tx.element}
    </View>
  );
}
