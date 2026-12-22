import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Share, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useApp } from '../state/AppContext';
import { useTxConfirm } from './TxConfirm';
import { Card, ErrorText, Field, GhostButton, GoldButton, Row, Sub, Title, s } from './ui';
import { colors } from '../theme';
import { shortAddr } from '../utils/format';
import { referralCodeFor, referralLinkFor, referrerFromCode, type ReferralRecord } from '../chain/referral';
import { fetchReferrals } from '../chain/rewards';

export const PENDING_REF_KEY = 'lsaix.pendingReferral.v1';
const STR = {
  ar: {
    title: 'دعوة صديق', desc: 'ادعُ أصحابك للمنصة: أنت تاخد نقاط وهو ياخد نقاط بعد اعتماد الأدمن.',
    myCode: 'كود الدعوة بتاعك', myLink: 'رابط الدعوة', copy: 'نسخ', share: 'مشاركة', copied: 'تم النسخ',
    enter: 'عندك كود دعوة؟ الصقه هنا', claim: 'تسجيل الإحالة', bound: 'إحالتك مسجلة',
    pending: 'بانتظار اعتماد الأدمن', approved: 'معتمدة والنقاط اتمنحت',
    mine: 'إحالاتي', none: 'لسه مفيش إحالات — شارك رابطك وابدأ', count: 'عدد الإحالات', earned: 'نقاط كسبتها من الإحالات',
    youGet: 'نقاطك كمُحيل', theyGet: 'نقاط المدعو', limit: 'ملحوظة: عقد النقاط الحالي لا يدعم الإحالات تلقائيًا، فالتسجيل يتم بمعاملة على Sepolia والاعتماد ومنح النقاط من الأدمن.',
    invalid: 'كود إحالة غير صالح', self: 'لا يمكنك إحالة نفسك', already: 'سجّلت إحالة من قبل',
    adminTitle: 'إحالات دعوة صديق', total: 'إجمالي الإحالات', pend: 'بانتظار الاعتماد', appr: 'معتمدة',
    pointsIssued: 'نقاط إحالات مُنحت', approve: 'اعتماد ومنح النقاط', referrer: 'المُحيل', invitee: 'المدعو',
    refPts: 'نقاط المُحيل', invPts: 'نقاط المدعو', savePts: 'حفظ إعدادات النقاط', refresh: 'تحديث',
    loadErr: 'تعذر تحميل الإحالات من السلسلة', empty: 'لا توجد إحالات مسجلة بعد',
    settingsNote: 'الإعدادات محفوظة على هذا الجهاز وتُستخدم عند الاعتماد من هنا؛ المنح نفسه على السلسلة.',
  },
  en: {
    title: 'Invite a friend', desc: 'Invite friends to the platform: you earn points and they earn points after admin approval.',
    myCode: 'Your invite code', myLink: 'Invite link', copy: 'Copy', share: 'Share', copied: 'Copied',
    enter: 'Have an invite code? Paste it here', claim: 'Register referral', bound: 'Your referral is registered',
    pending: 'Waiting for admin approval', approved: 'Approved — points awarded',
    mine: 'My referrals', none: 'No referrals yet — share your link to start', count: 'Referrals', earned: 'Points earned from referrals',
    youGet: 'Your points as referrer', theyGet: 'Invitee points', limit: 'Note: the current points contract has no referral entrypoint, so registration is a Sepolia transaction and approval/points are granted by the admin.',
    invalid: 'Invalid referral code', self: 'You cannot refer yourself', already: 'Referral already registered',
    adminTitle: 'Invite-a-friend referrals', total: 'Total referrals', pend: 'Pending approval', appr: 'Approved',
    pointsIssued: 'Referral points issued', approve: 'Approve & award points', referrer: 'Referrer', invitee: 'Invitee',
    refPts: 'Referrer points', invPts: 'Invitee points', savePts: 'Save points settings', refresh: 'Refresh',
    loadErr: 'Could not load referrals from chain', empty: 'No referrals registered yet',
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

export function ReferralCard() {
  const app = useApp(); const { t } = app;
  const L = app.lang === 'ar' ? STR.ar : STR.en;
  const tx = useTxConfirm();
  const { records, loading, err, load } = useReferrals();
  const [input, setInput] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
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
  const refPts = app.demoMode ? (app.demo?.rewards.referral.referrerPoints ?? 100) : app.platformSettings.referralReferrerPoints;
  const invPts = app.demoMode ? (app.demo?.rewards.referral.inviteePoints ?? 50) : app.platformSettings.referralInviteePoints;
  const copy = (v: string) => void Clipboard.setStringAsync(v).then(() => Alert.alert(L.copied));
  const claim = () => {
    setMsg(null);
    const referrer = referrerFromCode(input);
    if (!referrer) { setMsg(L.invalid); return; }
    if (me && referrer.toLowerCase() === me) { setMsg(L.self); return; }
    if (myClaim || demoBound) { setMsg(L.already); return; }
    tx.confirm({
      title: L.title, to: referrer,
      rows: [[L.referrer, shortAddr(referrer)], [L.invPts, `+${invPts}`], [L.refPts, `+${refPts}`]],
      platformFeeSoul: null,
      networkFee: app.demoMode ? '~0.0003 Sepolia ETH' : t.gasPaidInEth,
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
      <Text selectable style={{ color: colors.text, fontWeight: '800', writingDirection: 'ltr', textAlign: 'left' }}>{code || '—'}</Text>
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
          <Field value={input} onChangeText={(v) => { setInput(v.toUpperCase()); setMsg(null); }}
            placeholder={L.enter} autoCapitalize="characters" autoCorrect={false} maxLength={80} />
          <ErrorText text={msg} />
          <GoldButton label={L.claim} disabled={!input.trim() || app.chainId === 1} onPress={claim} />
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
      networkFee: app.demoMode ? '~0.0003 Sepolia ETH' : t.gasPaidInEth,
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
      {tx.element}
    </Card>
  );
}
