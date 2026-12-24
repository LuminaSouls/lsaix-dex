import { useCallback, useEffect, useState } from 'react';
import type { Address } from 'viem';
import { useApp } from '../state/AppContext';
import { useTxConfirm } from './TxConfirm';
import { Empty, ErrorBox, Loading } from './ui';
import { shortAddr } from '../lib/format';
import {
  REFERRAL_BADGE_TIERS, findReferralBadge, referralBadgeDescription, referralBadgeName,
  CHECKIN_BADGE_TIERS, checkinBadgeName, findCheckinBadge, normalizeShortReferralCode, referralCodeFor, referralLinkFor, referrerFromCode, type ReferralRecord,
} from '../lib/referral';
import {
  claimBadgeOnchain, createBadgeOnchain, demoBadgeView, fetchBadges,
  setBadgeWhitelistOnchain, type BadgeView,
} from '../lib/badges';
import { badgesDeployed } from '../config';
import { BADGE_ART_DATA } from '../assets/badgeArtData';
import { BadgeArtImg } from './BadgeArtImg';
import { demoBadgeEligible, demoClaimBadge, demoCreateBadge, demoSetBadgeWhitelist } from '../lib/demo';
import { approveReferralOnchain, claimReferralOnchain, readReferralRegistry, readReferrals, registerReferralCodeOnchain, resolveReferrerCode } from '../lib/onchain';
import { demoClaimReferral, demoSetReferralPoints } from '../lib/demo';
import { loadSettings, saveSettings } from '../lib/settings';

export const PENDING_REF_KEY = 'lsaix.pendingReferral.v1';
const STR = {
  ar: {
    title: 'دعوة صديق', desc: 'ادعُ أصدقاءك إلى المنصة: تحصل على نقاط ويحصل المدعو على نقاط بعد اعتماد الإدارة.',
    myCode: 'رمز الدعوة الخاص بك', myLink: 'رابط الدعوة', copy: 'نسخ', share: 'مشاركة', copied: 'تم النسخ',
    enter: 'هل لديك رمز دعوة؟ أدخله هنا', claim: 'تسجيل الإحالة', bound: 'إحالتك مسجلة',
    pending: 'بانتظار اعتماد الإدارة', approved: 'معتمدة وقد مُنحت النقاط',
    mine: 'إحالاتي', none: 'لا توجد إحالات بعد. شارك رابطك للبدء.', count: 'عدد الإحالات', earned: 'نقاط كسبتها من الإحالات',
    youGet: 'نقاطك كمُحيل', theyGet: 'نقاط المدعو',
    limit: 'ملاحظة: عقد النقاط الحالي لا يدعم الإحالات تلقائيًا، لذلك يتم التسجيل بمعاملة على شبكة Robinhood Chain التجريبية، ويتم الاعتماد ومنح النقاط من الإدارة.',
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
    badgeNote: 'عقد الشارات الحالي لا يعرف عدد الإحالات، لذلك تعتمد الشارة على القائمة البيضاء اليدوية: تنشئها الإدارة وتعتمد المستحقين، ويقوم المستخدم بسكها بنفسه عبر معاملة على شبكة Robinhood Chain التجريبية.',
    settingsNote: 'الإعدادات محفوظة على هذا الجهاز وتُستخدم عند الاعتماد من هنا؛ المنح نفسه على السلسلة.',
    signIn: 'أنشئ محفظة أو استردها أولًا ليظهر رمز الدعوة الخاص بك',
  },
  en: {
    title: 'Invite a friend', desc: 'Invite friends to the platform: you earn points and they earn points after admin approval.',
    myCode: 'Your invite code', myLink: 'Invite link', copy: 'Copy', share: 'Share', copied: 'Copied',
    enter: 'Have an invite code? Paste it here', claim: 'Register referral', bound: 'Your referral is registered',
    pending: 'Waiting for admin approval', approved: 'Approved — points awarded',
    mine: 'My referrals', none: 'No referrals yet — share your link to start', count: 'Referrals', earned: 'Points earned from referrals',
    youGet: 'Your points as referrer', theyGet: 'Invitee points',
    limit: 'Note: the current points contract has no referral entrypoint, so registration is a Robinhood Chain transaction and approval/points are granted by the admin.',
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
    badgeNote: 'The deployed badges contract cannot count referrals, so badges are ManualWhitelist: admin creates them and approves eligible referrers; the user mints with a Robinhood Chain transaction.',
    settingsNote: 'Settings are saved on this device and used when approving from here; the award itself is on-chain.',
    signIn: 'Create or recover your wallet first to see your invite code',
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

/** Invite-a-friend card. `showBadges` is only for the standalone invite
 *  page; on Rewards the referral badges live once in BadgesGallery, so
 *  the card must not repeat them there. */
export function ReferralCard({ showBadges = false }: { showBadges?: boolean }) {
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
  const [codeActive, setCodeActive] = useState<boolean | null>(null);
  useEffect(() => {
    if (!deployed || !address) { setCodeActive(!deployed ? true : null); return; }
    readReferralRegistry()
      .then((reg) => setCodeActive(reg.includes(address.toLowerCase())))
      .catch(() => setCodeActive(null));
  }, [deployed, address]);
  const activateCode = () => {
    tx.confirm({
      title: L.codeActivate, rows: [[L.myCode, code]],
      platformFeeSoul: null,
      networkFee: deployed ? t('gasPaidInEth') : '~0.0003 ETH',
      action: async () => {
        if (!deployed) { setCodeActive(true); return; }
        const h = await registerReferralCodeOnchain();
        addTx(L.codeActivate, h); toast(t('txSent'), 'ok');
        return h;
      },
      after: () => setCodeActive(true),
    });
  };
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
  const claim = async () => {
    setMsg(null);
    const referrer = !deployed
      ? (referrerFromCode(input)
        ?? (normalizeShortReferralCode(input) === code && address ? address : null))
      : await resolveReferrerCode(input).catch(() => null);
    if (!referrer) { setMsg(L.invalid); return; }
    if (me && referrer.toLowerCase() === me) { setMsg(L.self); return; }
    if (myClaim || demoBound) { setMsg(L.already); return; }
    tx.confirm({
      title: L.title, to: referrer,
      rows: [[L.referrer, shortAddr(referrer)], [L.invPts, `+${invPts}`], [L.refPts, `+${refPts}`]],
      platformFeeSoul: null,
      networkFee: deployed ? t('gasPaidInEth') : '~0.0003 ETH',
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
        <span className="row wrap" style={{ alignItems: 'stretch' }}>
          <input className="input mono grow" dir="ltr" readOnly value={code || '—'}
            title={L.copy} aria-label={`${L.myCode} · ${L.copy}`}
            onFocus={(e) => e.target.select()}
            onClick={() => { if (code) copy(code); }}
            style={{ fontSize: 26, fontWeight: 900, letterSpacing: 2, color: 'var(--gold)', cursor: code ? 'pointer' : 'default' }} placeholder="LS-XXXXXX" />
          <button type="button" className="btn" disabled={!code} title={L.copy}
            aria-label={`${L.copy} · ${L.myCode}`}
            onClick={(e) => { e.preventDefault(); if (code) copy(code); }}
            style={{ fontSize: 20, minWidth: 54 }}>⧉</button>
        </span></label>
      {codeActive === true
        ? <div className="notice ok">{L.codeActive}</div>
        : codeActive === false && (
          <button className="btn primary" disabled={!code} onClick={activateCode}>{L.codeActivate}</button>)}
      <label className="field"><span>{L.myLink}</span>
        <input className="input mono" dir="ltr" readOnly value={link || '—'} onFocus={(e) => e.target.select()} placeholder="https://dex.luminasouls.xyz/#/referral?ref=LS-XXXXXX" /></label>
      <div className="row wrap">
        <button className="btn primary grow" disabled={!code} onClick={() => copy(link)}>{L.copy}</button>
        <button className="btn grow" disabled={!code} onClick={() => void share()}>{L.share}</button>
      </div>
      {myClaim || demoBound ? (
        <div className="notice ok">✓ {L.bound} · {myClaim?.status === 'approved' || !deployed ? L.approved : L.pending}</div>
      ) : (
        <>
          <div style={{ height: 12 }} />
          <label className="field"><span>{L.enter}</span>
            <span className="row wrap">
              <input className="input grow mono" dir="ltr" maxLength={80} placeholder="LS-XXXXXX"
                aria-label={L.enter}
                value={input} onChange={(e) => { setInput(e.target.value.toUpperCase()); setMsg(null); }} />
              <button type="button" className="btn primary" disabled={!input.trim()}
                onClick={(e) => { e.preventDefault(); void claim(); }}>{L.claim}</button>
            </span></label>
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
      {showBadges && (
        <ReferralBadges approvedCount={mine.filter((r) => r.status === 'approved').length
        + (!deployed ? demo.rewards.referral.referrals.length : 0)} />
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
      networkFee: deployed ? t('gasPaidInEth') : '~0.0003 ETH',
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
            onChange={(e) => setSettings({ ...settings, referralReferrerPoints: Number(e.target.value.replace(/\D/g, '')) || 0 })} placeholder="0" /></label>
        <label className="field"><span>{L.invPts}</span>
          <input className="input" dir="ltr" inputMode="numeric" value={settings.referralInviteePoints}
            onChange={(e) => setSettings({ ...settings, referralInviteePoints: Number(e.target.value.replace(/\D/g, '')) || 0 })} placeholder="0" /></label>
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
      <ReferralBadgeAdmin records={records} />
      {tx.element}
    </div>
  );
}

function useChainBadges() {
  const app = useApp();
  const { deployed, address, demo } = app;
  const [badges, setBadges] = useState<BadgeView[]>([]);
  const load = useCallback(async () => {
    if (!deployed) {
      setBadges(demo.badges.list.map((b) => demoBadgeView(
        b, demo.badges.owned.includes(b.id), demoBadgeEligible(demo, b, address))));
      return;
    }
    if (!badgesDeployed) { setBadges([]); return; }
    try { setBadges(await fetchBadges(address)); } catch { setBadges([]); }
  }, [deployed, address, demo]);
  useEffect(() => { void load(); }, [load]);
  return { badges, load };
}

const badgePriceText = (wei: bigint, free: string): string =>
  wei === 0n ? free : `${Number(wei) / 1e18} ETH`;

/** Referral NFT badges (10/50/100/500 approved referrals): progress +
 *  real mint (LuminaBadges.claim, ERC1155 soulbound) once the admin has
 *  created the badge and whitelisted the referrer. */
export function ReferralBadges({ approvedCount: given }: { approvedCount?: number }) {
  const { records } = useReferrals();
  const app = useApp();
  const { t, lang, deployed, demo, setDemo, toast, addTx } = app;
  const L = lang === 'ar' ? STR.ar : STR.en;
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
      networkFee: deployed ? t('gasPaidInEth') : '~0.0003 ETH',
      total: badgePriceText(b.claimPriceWei, L.badgeFree),
      action: async () => {
        if (!deployed) {
          setDemo(demoClaimBadge(demo, b.id, app.address));
          addTx(`${L.badgeMint}: ${threshold} (${t('demoBadge')})`);
          return;
        }
        const h = await claimBadgeOnchain(b.id, b.claimPriceWei);
        addTx(`${L.badgeMint}: ${threshold}`, h); toast(t('txSent'), 'ok');
        return h;
      },
      after: () => void load(),
    });
  };
  return (
    <div>
      <h3>⬟ {L.badgeTitle}</h3>
      <p className="small muted">{L.badgeDesc}</p>
      <div className="grid cols-2">
        {REFERRAL_BADGE_TIERS.map((tier) => {
          const b = findReferralBadge(badges, tier.threshold);
          const reached = approvedCount >= tier.threshold;
          const pct = Math.min(100, (approvedCount / tier.threshold) * 100);
          const mintable = !!b && !b.owned && reached && b.active
            && (b.canClaim === true || b.eligible === true || b.whitelisted === true);
          return (
            <div key={tier.threshold} className="list-item" style={{ alignItems: 'flex-start' }}>
              <span style={{ position: 'relative', display: 'inline-block' }}>
                <BadgeArtImg artKey={tier.key} fallbackSrc={b?.imageURI || ''} alt={referralBadgeName(tier.threshold)}
                  width={144} height={144}
                  style={{ borderRadius: 16, objectFit: 'contain', background: '#160b2e', maxWidth: '100%',
                    opacity: reached || b?.owned ? 1 : 0.78, filter: reached || b?.owned ? 'none' : 'grayscale(0.22)' }} />
                {!reached && !b?.owned && (
                  <span style={{ position: 'absolute', top: 6, insetInlineStart: 6, fontSize: 26 }}>🔒</span>)}
              </span>
              <span className="grow small">
                <b>{referralBadgeName(tier.threshold)} · NFT</b><br />
                {L.badgeProgress}: <span className="num">{Math.min(approvedCount, tier.threshold)} / {tier.threshold}</span>
                <span style={{ display: 'block', height: 8, borderRadius: 999, margin: '6px 0',
                  background: 'var(--card2, #241543)', overflow: 'hidden' }}>
                  <span style={{ display: 'block', width: `${pct}%`, height: '100%', background: 'var(--gold)' }} />
                </span>
                <span className="xs muted" style={{ display: 'block' }}>{L.badgeSoulbound}</span>
                {b?.owned ? <b style={{ color: 'var(--gold)' }}>{L.badgeOwned}</b>
                  : !reached ? (
                    <>
                      <b style={{ display: 'block' }}>{t('badgeLockedReferral')}</b>
                      <span className="xs muted" style={{ display: 'block' }}>
                        {L.badgeRemaining}: <span className="num">{tier.threshold - approvedCount}</span>
                        {' '}· <span className="num">{approvedCount} / {tier.threshold}</span>
                      </span>
                      <button className="btn sm primary" disabled>🔒 {L.badgeMint}</button>
                    </>
                  ) : mintable ? (
                    <button className="btn sm primary" onClick={() => mint(tier.threshold, b)}>{L.badgeMint}</button>
                  ) : (
                    <span className="xs muted">{!b ? L.badgeNotCreated : L.badgeWaitAdmin}</span>
                  )}
              </span>
            </div>
          );
        })}
      </div>
      <p className="xs muted">{L.badgeNote}</p>
      {tx.element}
    </div>
  );
}

/** Admin: create the 4 referral badges (ManualWhitelist, NFT artwork,
 *  free mint) and whitelist referrers who reached each tier. */
export function ReferralBadgeAdmin({ records }: { records: ReferralRecord[] }) {
  const app = useApp();
  const { t, lang, deployed, demo, setDemo, toast, addTx } = app;
  const L = lang === 'ar' ? STR.ar : STR.en;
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
      networkFee: deployed ? t('gasPaidInEth') : '~0.0003 ETH',
      action: async () => {
        const params = {
          name: referralBadgeName(threshold), description: referralBadgeDescription(threshold),
          imageURI: image, conditionType: 6, threshold: BigInt(threshold),
          claimPriceWei: 0n, maxSupply: 0n, claimStart: 0n, claimEnd: 0n, active: true,
        };
        if (!deployed) { setDemo(demoCreateBadge(demo, params)); addTx(`${L.badgeCreate}: ${threshold} (${t('demoBadge')})`); return; }
        const h = await createBadgeOnchain(params);
        addTx(`${L.badgeCreate}: ${threshold}`, h); toast(t('txSent'), 'ok');
        return h;
      },
      after: () => void load(),
    });
  };
  const whitelist = (threshold: number, b: BadgeView, users: string[]) => {
    tx.confirm({
      title: `${L.badgeWhitelist} — ${threshold}`,
      rows: [[L.badgeEligible, String(users.length)]],
      platformFeeSoul: null,
      networkFee: deployed ? t('gasPaidInEth') : '~0.0003 ETH',
      action: async () => {
        if (!deployed) { setDemo(demoSetBadgeWhitelist(demo, b.id, users, true)); addTx(`${L.badgeWhitelist}: ${threshold} (${t('demoBadge')})`); return; }
        const h = await setBadgeWhitelistOnchain(b.id, users as Address[], true);
        addTx(`${L.badgeWhitelist}: ${threshold}`, h); toast(t('txSent'), 'ok');
        return h;
      },
      after: () => void load(),
    });
  };
  return (
    <div>
      <h3>⬟ {L.badgeAdminTitle}</h3>
      <p className="xs muted">{L.badgeNote}</p>
      <div className="list">
        {REFERRAL_BADGE_TIERS.map((tier) => {
          const b = findReferralBadge(badges, tier.threshold);
          const eligible = [...approvedBy.entries()]
            .filter(([, n]) => n >= tier.threshold).map(([a]) => a);
          return (
            <div key={tier.threshold} className="list-item">
              <span className="grow small"><b className="num">{tier.threshold}</b> · {L.badgeEligible}: <span className="num">{eligible.length}</span></span>
              {!b ? (
                <button className="btn sm primary" onClick={() => create(tier.threshold, BADGE_ART_DATA[tier.key] || tier.image)}>{L.badgeCreate}</button>
              ) : (
                <button className="btn sm" disabled={!eligible.length}
                  onClick={() => whitelist(tier.threshold, b, eligible)}>{L.badgeWhitelist}</button>
              )}
            </div>
          );
        })}
      </div>
      {tx.element}
    </div>
  );
}

/** Daily check-in NFT badges: First Day + Week 1..12 (streak 7..84).
 *  Contract checks the live streak natively — no admin approval needed.
 *  Locked (big artwork + lock + remaining) until the streak completes. */
export function CheckinBadges({ streak, totalCheckIns }: { streak: number; totalCheckIns: number }) {
  const app = useApp();
  const { t, lang, deployed, demo, setDemo, toast, addTx } = app;
  const L = lang === 'ar' ? STR.ar : STR.en;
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
      networkFee: deployed ? t('gasPaidInEth') : '~0.0003 ETH',
      total: badgePriceText(b.claimPriceWei, L.badgeFree),
      action: async () => {
        if (!deployed) {
          setDemo(demoClaimBadge(demo, b.id, app.address));
          addTx(`${L.badgeMint}: ${checkinBadgeName(week)} (${t('demoBadge')})`);
          return;
        }
        const h = await claimBadgeOnchain(b.id, b.claimPriceWei);
        addTx(`${L.badgeMint}: ${checkinBadgeName(week)}`, h); toast(t('txSent'), 'ok');
        return h;
      },
      after: () => void load(),
    });
  };
  return (
    <div>
      <h3>⬟ {L.checkinBadgeTitle}</h3>
      <p className="small muted">{L.checkinBadgeDesc}</p>
      <div className="kv"><span className="k">{L.checkinStreak}</span>
        <span className="v num" style={{ color: 'var(--gold)' }}>{streak} {L.checkinDay}</span></div>
      <div className="grid cols-2">
        {CHECKIN_BADGE_TIERS.map((tier) => {
          const b = findCheckinBadge(badges, tier.week);
          const prog = progressOf(tier.week, tier.threshold);
          const reached = prog >= tier.threshold;
          const pct = Math.min(100, (prog / tier.threshold) * 100);
          const mintable = !!b && !b.owned && reached && b.active
            && b.canClaim !== false;
          return (
            <div key={tier.week} className="list-item" style={{ alignItems: 'flex-start' }}>
              <span style={{ position: 'relative', display: 'inline-block' }}>
                <BadgeArtImg artKey={tier.key} fallbackSrc={b?.imageURI || ''}
                  alt={checkinBadgeName(tier.week)}
                  width={144} height={144}
                  style={{ borderRadius: 16, objectFit: 'contain', background: '#160b2e', maxWidth: '100%',
                    opacity: reached || b?.owned ? 1 : 0.78,
                    filter: reached || b?.owned ? 'none' : 'grayscale(0.22)' }} />
                {!reached && !b?.owned && (
                  <span style={{ position: 'absolute', top: 6, insetInlineStart: 6, fontSize: 26 }}>🔒</span>)}
              </span>
              <span className="grow small">
                <b>{checkinBadgeName(tier.week)} · NFT</b><br />
                {tier.week === 0 ? L.checkinFirstDay : `${tier.threshold} ${L.checkinDay}`}:
                {' '}<span className="num">{prog} / {tier.threshold}</span>
                <span style={{ display: 'block', height: 8, borderRadius: 999, margin: '6px 0',
                  background: 'var(--card2, #241543)', overflow: 'hidden' }}>
                  <span style={{ display: 'block', width: `${pct}%`, height: '100%', background: 'var(--gold)' }} />
                </span>
                <span className="xs muted" style={{ display: 'block' }}>{L.badgeSoulbound}</span>
                {b?.owned ? <b style={{ color: 'var(--gold)' }}>{L.badgeOwned}</b>
                  : !reached ? (
                    <>
                      <b style={{ display: 'block' }}>{t('badgeLockedCheckin')}</b>
                      <span className="xs muted" style={{ display: 'block' }}>
                        {L.badgeRemaining}: <span className="num">{tier.threshold - prog}</span> {L.checkinDay}
                      </span>
                      <button className="btn sm primary" disabled>🔒 {L.badgeMint}</button>
                    </>
                  ) : mintable ? (
                    <button className="btn sm primary" onClick={() => mint(tier.week, tier.threshold, b)}>{L.badgeMint}</button>
                  ) : (
                    <span className="xs muted">{!b ? L.badgeNotCreated : L.badgeWaitAdmin}</span>
                  )}
              </span>
            </div>
          );
        })}
      </div>
      {tx.element}
    </div>
  );
}
