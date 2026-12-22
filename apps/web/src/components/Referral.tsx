import { useCallback, useEffect, useState } from 'react';
import type { Address } from 'viem';
import { useApp } from '../state/AppContext';
import { useTxConfirm } from './TxConfirm';
import { Empty, ErrorBox, Loading } from './ui';
import { shortAddr } from '../lib/format';
import { referralCodeFor, referralLinkFor, referrerFromCode, type ReferralRecord } from '../lib/referral';
import { approveReferralOnchain, claimReferralOnchain, readReferrals } from '../lib/onchain';
import { demoClaimReferral, demoSetReferralPoints } from '../lib/demo';
import { loadSettings, saveSettings } from '../lib/settings';

export const PENDING_REF_KEY = 'lsaix.pendingReferral.v1';
const STR = {
  ar: {
    title: 'دعوة صديق', desc: 'ادعُ أصحابك للمنصة: أنت تاخد نقاط وهو ياخد نقاط بعد اعتماد الأدمن.',
    myCode: 'كود الدعوة بتاعك', myLink: 'رابط الدعوة', copy: 'نسخ', share: 'مشاركة', copied: 'تم النسخ',
    enter: 'عندك كود دعوة؟ الصقه هنا', claim: 'تسجيل الإحالة', bound: 'إحالتك مسجلة',
    pending: 'بانتظار اعتماد الأدمن', approved: 'معتمدة والنقاط اتمنحت',
    mine: 'إحالاتي', none: 'لسه مفيش إحالات — شارك رابطك وابدأ', count: 'عدد الإحالات', earned: 'نقاط كسبتها من الإحالات',
    youGet: 'نقاطك كمُحيل', theyGet: 'نقاط المدعو',
    limit: 'ملحوظة: عقد النقاط الحالي لا يدعم الإحالات تلقائيًا، فالتسجيل يتم بمعاملة على Sepolia والاعتماد ومنح النقاط من الأدمن.',
    invalid: 'كود إحالة غير صالح', self: 'لا يمكنك إحالة نفسك', already: 'سجّلت إحالة من قبل',
    adminTitle: 'إحالات دعوة صديق', total: 'إجمالي الإحالات', pend: 'بانتظار الاعتماد', appr: 'معتمدة',
    pointsIssued: 'نقاط إحالات مُنحت', approve: 'اعتماد ومنح النقاط', referrer: 'المُحيل', invitee: 'المدعو',
    refPts: 'نقاط المُحيل', invPts: 'نقاط المدعو', savePts: 'حفظ إعدادات النقاط', refresh: 'تحديث',
    loadErr: 'تعذر تحميل الإحالات من السلسلة', empty: 'لا توجد إحالات مسجلة بعد',
    settingsNote: 'الإعدادات محفوظة على هذا الجهاز وتُستخدم عند الاعتماد من هنا؛ المنح نفسه على السلسلة.',
    signIn: 'سجّل الدخول بجوجل الأول عشان يظهر كود الدعوة بتاعك',
  },
  en: {
    title: 'Invite a friend', desc: 'Invite friends to the platform: you earn points and they earn points after admin approval.',
    myCode: 'Your invite code', myLink: 'Invite link', copy: 'Copy', share: 'Share', copied: 'Copied',
    enter: 'Have an invite code? Paste it here', claim: 'Register referral', bound: 'Your referral is registered',
    pending: 'Waiting for admin approval', approved: 'Approved — points awarded',
    mine: 'My referrals', none: 'No referrals yet — share your link to start', count: 'Referrals', earned: 'Points earned from referrals',
    youGet: 'Your points as referrer', theyGet: 'Invitee points',
    limit: 'Note: the current points contract has no referral entrypoint, so registration is a Sepolia transaction and approval/points are granted by the admin.',
    invalid: 'Invalid referral code', self: 'You cannot refer yourself', already: 'Referral already registered',
    adminTitle: 'Invite-a-friend referrals', total: 'Total referrals', pend: 'Pending approval', appr: 'Approved',
    pointsIssued: 'Referral points issued', approve: 'Approve & award points', referrer: 'Referrer', invitee: 'Invitee',
    refPts: 'Referrer points', invPts: 'Invitee points', savePts: 'Save points settings', refresh: 'Refresh',
    loadErr: 'Could not load referrals from chain', empty: 'No referrals registered yet',
    settingsNote: 'Settings are saved on this device and used when approving from here; the award itself is on-chain.',
    signIn: 'Sign in with Google first to see your invite code',
  },
} as const;

function useReferrals() {
  const { deployed } = useApp();
  const [records, setRecords] = useState<ReferralRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState(false);
  const load = useCallback(async () => {
    if (!deployed) { setRecords([]); return; }
    setLoading(true); setErr(false);
    try { setRecords(await readReferrals()); }
    catch { setErr(true); }
    finally { setLoading(false); }
  }, [deployed]);
  useEffect(() => { void load(); }, [load]);
  return { records, loading, err, load };
}

export function ReferralCard() {
  const app = useApp();
  const { t, lang, deployed, address, demo, setDemo, toast, addTx, refreshOnchain } = app;
  const L = lang === 'ar' ? STR.ar : STR.en;
  const tx = useTxConfirm();
  const { records, loading, err, load } = useReferrals();
  const [input, setInput] = useState(() => {
    try {
      const q = new URLSearchParams(window.location.hash.split('?')[1] ?? '');
      return q.get('ref') ?? localStorage.getItem(PENDING_REF_KEY) ?? '';
    } catch { return ''; }
  });
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    const q = new URLSearchParams(window.location.hash.split('?')[1] ?? '');
    const ref = q.get('ref');
    if (ref) {
      setInput(ref);
      try { localStorage.setItem(PENDING_REF_KEY, ref); } catch { /* ignore */ }
    }
  }, []);
  const settings = loadSettings();
  const refPts = deployed ? settings.referralReferrerPoints : demo.rewards.referral.referrerPoints;
  const invPts = deployed ? settings.referralInviteePoints : demo.rewards.referral.inviteePoints;
  const code = address ? referralCodeFor(address) : '';
  const link = address ? referralLinkFor(address) : '';
  const me = (address ?? '').toLowerCase();
  const mine = records.filter((r) => r.referrer === me);
  const myClaim = records.find((r) => r.invitee === me);
  const demoBound = !deployed ? demo.rewards.referral.boundReferrer : '';
  const earned = mine.reduce((a, r) => a + r.referrerPoints, 0) + (myClaim?.inviteePoints ?? 0);
  const copy = (v: string) => void navigator.clipboard?.writeText(v).then(() => toast(L.copied, 'ok'));
  const share = async () => {
    const text = `${L.title} — LuminaSouls DEX\n${link}\n${code}`;
    if (navigator.share) { try { await navigator.share({ title: 'LuminaSouls DEX', text, url: link }); return; } catch { /* fall through */ } }
    copy(text);
  };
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
      networkFee: deployed ? t('gasPaidInEth') : '~0.0003 Sepolia ETH',
      action: async () => {
        if (deployed) {
          if (!address) throw new Error('NO_WALLET');
          const h = await claimReferralOnchain(referrer as Address);
          addTx(L.title, h); toast(t('txSent'), 'ok'); void refreshOnchain();
          return h;
        }
        const res = demoClaimReferral(demo, address ?? '', referrer);
        setDemo(res.state); addTx(`${L.title}: +${res.points} (${t('demoBadge')})`);
        toast(`+${res.points}`, 'ok');
      },
      after: () => {
        setInput('');
        try { localStorage.removeItem(PENDING_REF_KEY); } catch { /* ignore */ }
        void load();
      },
    });
  };
  return (
    <div className="card glow" id="sec-referral">
      <h2>★ {L.title}</h2>
      <p className="small muted">{L.desc}</p>
      <div className="kv"><span className="k">{L.youGet}</span><span className="v num" style={{ color: 'var(--gold)' }}>+{refPts}</span></div>
      <div className="kv"><span className="k">{L.theyGet}</span><span className="v num" style={{ color: 'var(--gold)' }}>+{invPts}</span></div>
      {!address && <div className="notice info">{L.signIn}</div>}
      <label className="field"><span>{L.myCode}</span>
        <input className="input mono" dir="ltr" readOnly value={code || '—'} onFocus={(e) => e.target.select()} /></label>
      <label className="field"><span>{L.myLink}</span>
        <input className="input mono" dir="ltr" readOnly value={link || '—'} onFocus={(e) => e.target.select()} /></label>
      <div className="row wrap">
        <button className="btn primary grow" disabled={!code} onClick={() => copy(link)}>{L.copy}</button>
        <button className="btn grow" disabled={!code} onClick={() => void share()}>{L.share}</button>
      </div>
      {myClaim || demoBound ? (
        <div className="notice ok">✓ {L.bound} · {myClaim?.status === 'approved' || !deployed ? L.approved : L.pending}</div>
      ) : (
        <>
          <div style={{ height: 12 }} />
          <div className="row wrap">
            <input className="input grow mono" dir="ltr" maxLength={80} placeholder={L.enter}
              value={input} onChange={(e) => { setInput(e.target.value.toUpperCase()); setMsg(null); }} />
            <button className="btn primary" disabled={!input.trim()} onClick={claim}>{L.claim}</button>
          </div>
          {msg && <div className="notice danger">{msg}</div>}
        </>
      )}
      <h3>{L.mine}</h3>
      {loading && <Loading />}
      {err && <><ErrorBox text={L.loadErr} /><button className="btn sm" onClick={() => void load()}>{L.refresh}</button></>}
      {!loading && !err && (
        <>
          <div className="kv"><span className="k">{L.count}</span><span className="v num">{mine.length}</span></div>
          <div className="kv"><span className="k">{L.earned}</span><span className="v num" style={{ color: 'var(--gold)' }}>{earned}</span></div>
          {mine.length === 0 ? <Empty text={L.none} /> : (
            <div className="list">
              {mine.slice(0, 20).map((r) => (
                <div key={r.invitee} className="list-item">
                  <span className="grow mono" dir="ltr">{shortAddr(r.invitee)}</span>
                  <b className="num">{r.status === 'approved' ? `✓ +${r.referrerPoints}` : L.pending}</b>
                </div>
              ))}
            </div>
          )}
        </>
      )}
      <p className="xs muted">{L.limit}</p>
      {tx.element}
    </div>
  );
}

export function ReferralAdmin() {
  const app = useApp();
  const { t, lang, deployed, demo, setDemo, toast, addTx } = app;
  const L = lang === 'ar' ? STR.ar : STR.en;
  const tx = useTxConfirm();
  const { records, loading, err, load } = useReferrals();
  const [settings, setSettings] = useState(loadSettings);
  const pending = records.filter((r) => r.status === 'pending');
  const approved = records.filter((r) => r.status === 'approved');
  const issued = records.reduce((a, r) => a + r.referrerPoints + r.inviteePoints, 0);
  const save = () => {
    const next = {
      ...settings,
      referralReferrerPoints: Math.max(0, Math.min(100000, Math.floor(settings.referralReferrerPoints) || 0)),
      referralInviteePoints: Math.max(0, Math.min(100000, Math.floor(settings.referralInviteePoints) || 0)),
    };
    setSettings(next); saveSettings(next);
    if (!deployed) setDemo(demoSetReferralPoints(demo, next.referralReferrerPoints, next.referralInviteePoints));
    toast(L.savePts, 'ok');
  };
  const approve = (r: ReferralRecord) => {
    tx.confirm({
      title: L.approve, to: r.invitee,
      rows: [[L.referrer, r.referrer], [L.invitee, r.invitee],
        [L.refPts, `+${settings.referralReferrerPoints}`], [L.invPts, `+${settings.referralInviteePoints}`]],
      platformFeeSoul: null,
      networkFee: deployed ? t('gasPaidInEth') : '~0.0003 Sepolia ETH',
      action: async () => {
        const h = await approveReferralOnchain(r, settings.referralReferrerPoints, settings.referralInviteePoints);
        addTx(L.approve, h); toast(t('txSent'), 'ok');
        return h;
      },
      after: () => void load(),
    });
  };
  return (
    <div className="card glow">
      <h2>★ {L.adminTitle}</h2>
      {loading && <Loading />}
      {err && <ErrorBox text={L.loadErr} />}
      <div className="grid cols-4 stats">
        <div className="stat"><span className="k">{L.total}</span><span className="v num">{records.length}</span></div>
        <div className="stat"><span className="k">{L.pend}</span><span className="v num">{pending.length}</span></div>
        <div className="stat"><span className="k">{L.appr}</span><span className="v num">{approved.length}</span></div>
        <div className="stat"><span className="k">{L.pointsIssued}</span><span className="v num">{issued}</span></div>
      </div>
      <div className="grid cols-2">
        <label className="field"><span>{L.refPts}</span>
          <input className="input" dir="ltr" inputMode="numeric" value={settings.referralReferrerPoints}
            onChange={(e) => setSettings({ ...settings, referralReferrerPoints: Number(e.target.value.replace(/\D/g, '')) || 0 })} /></label>
        <label className="field"><span>{L.invPts}</span>
          <input className="input" dir="ltr" inputMode="numeric" value={settings.referralInviteePoints}
            onChange={(e) => setSettings({ ...settings, referralInviteePoints: Number(e.target.value.replace(/\D/g, '')) || 0 })} /></label>
      </div>
      <div className="row wrap">
        <button className="btn primary grow" onClick={save}>{L.savePts}</button>
        <button className="btn grow" onClick={() => void load()}>{L.refresh}</button>
      </div>
      <p className="xs muted">{L.settingsNote}</p>
      {!loading && records.length === 0 && <Empty text={L.empty} />}
      <div className="list">
        {records.slice(0, 50).map((r) => (
          <div key={r.invitee} className="list-item" style={{ flexWrap: 'wrap' }}>
            <span className="grow small">
              {L.referrer}: <span className="mono" dir="ltr">{shortAddr(r.referrer)}</span><br />
              {L.invitee}: <span className="mono" dir="ltr">{shortAddr(r.invitee)}</span><br />
              <span className="xs muted">{r.status === 'approved' ? L.approved : L.pending} · +{r.referrerPoints} / +{r.inviteePoints}</span>
            </span>
            {r.status === 'pending' && (
              <button className="btn sm primary" onClick={() => approve(r)}>{L.approve}</button>
            )}
          </div>
        ))}
      </div>
      {tx.element}
    </div>
  );
}
