import { useCallback, useEffect, useState } from 'react';
import { formatUnits, parseUnits, type Address } from 'viem';
import { useApp } from '../state/AppContext';
import { useTxConfirm } from './TxConfirm';
import { DemoBadge, Empty, GoogleG, Progress, TestnetBadge } from './ui';
import { badgesDeployed } from '../config';
import { fmtDate } from '../lib/format';
import { boundedInt, isAddressLike, sanitizeText } from '../lib/security';
import {
  claimBadgeOnchain, createBadgeOnchain, demoBadgeView, fetchBadges,
  safeBadgeImageUri, setBadgeActiveOnchain, setBadgeWhitelistOnchain,
  thresholdDecimals, updateBadgeOnchain, MAX_BADGE_DATA_URI,
  type BadgeParams, type BadgeView,
} from '../lib/badges';
import {
  demoBadgeEligible, demoBadgeProgress, demoClaimBadge, demoCreateBadge,
  demoSetBadgeActive, demoSetBadgeWhitelist, demoUpdateBadge,
} from '../lib/demo';
import { publicClient } from '../lib/wallet';
import type { MsgKey } from '../i18n';
import { CheckinBadges, ReferralBadges } from './Referral';
import { badgeArtKey, badgeDisplayDescription, badgeDisplayName, hasOwnBadgeSection } from '../lib/referral';
import { BadgeArtImg } from './BadgeArtImg';

export interface BadgeStats {
  points: bigint; streak: number; totalCheckIns: number; volumeRaw: bigint;
}

const COND_KEYS: MsgKey[] = [
  'condPoints', 'condStreak', 'condVolume', 'condStake',
  'condPresale', 'condLeaderboard', 'condManual', 'condFirstCheckin',
];
const HINT_KEYS: MsgKey[] = [
  'badgeThresholdHintPoints', 'badgeThresholdHintDays', 'badgeThresholdHintVolume',
  'badgeThresholdHintStake', 'badgeThresholdHintPresale', 'badgeThresholdHintRank',
  'badgeThresholdHintNone', 'badgeThresholdHintNone',
];
type T = (k: MsgKey) => string;
const unitOf = (t: T, cond: number): string =>
  cond === 0 ? t('points') : cond === 1 ? t('day') : cond === 2 ? 'tUSDC' : cond === 3 ? 'SOUL' : '';
const fmtAmt = (v: bigint, dec: number, maxFrac = 6): string => {
  const s = formatUnits(v, dec);
  const [a, b = ''] = s.split('.');
  const frac = b.slice(0, maxFrac).replace(/0+$/, '');
  return frac ? `${a}.${frac}` : (a ?? '0');
};
function conditionText(t: T, b: BadgeView): string {
  const label = t(COND_KEYS[b.conditionType]!);
  if (b.conditionType === 6 || b.conditionType === 7) return label;
  if (b.conditionType === 5) return b.threshold > 0n ? `${label} · ≤ ${b.threshold.toString()}` : label;
  const target = b.conditionType === 4 && b.threshold === 0n ? 1n : b.threshold;
  return `${label}: ${fmtAmt(target, thresholdDecimals(b.conditionType), 4)} ${unitOf(t, b.conditionType)}`.trim();
}
const priceText = (t: T, b: BadgeView): string =>
  b.claimPriceWei === 0n ? t('badgeFree') : `${fmtAmt(b.claimPriceWei, 18)} Sepolia ETH`;
function windowText(t: T, b: BadgeView, lang: string): string {
  const start = Number(b.claimStart); const end = Number(b.claimEnd);
  if (!start && !end) return t('badgeWindowOpen');
  const parts: string[] = [];
  if (start) parts.push(`${t('badgeStarts')}: ${fmtDate(start * 1000, lang)}`);
  parts.push(end ? `${t('badgeEnds')}: ${fmtDate(end * 1000, lang)}` : t('badgeNoEnd'));
  return parts.join(' · ');
}
function badgeErrorText(t: T, msg: string): string {
  if (msg.includes('BADGE_ALREADY') || /already.*claim/i.test(msg)) return t('badgeAlreadyClaimed');
  if (msg.includes('BADGE_NOT_ELIGIBLE') || /not eligible/i.test(msg)) return t('badgeNotEligible');
  if (msg.includes('BADGE_SOLD_OUT') || /sold out|max supply/i.test(msg)) return t('badgeSoldOut');
  if (msg.includes('BADGE_INACTIVE') || /not active|inactive|paused/i.test(msg)) return t('badgeInactive');
  if (msg.includes('BADGE_NOT_STARTED') || /not started/i.test(msg)) return t('badgeNotStarted');
  if (msg.includes('BADGE_ENDED') || /ended|expired/i.test(msg)) return t('badgeEnded');
  if (msg.includes('BANNED') || /banned/i.test(msg)) return t('bannedTitle');
  if (msg.includes('INSUFFICIENT')) return t('insufficient');
  if (msg.includes('BADGES_NOT_DEPLOYED')) return t('badgeNotDeployed');
  if (msg.includes('ADMIN_ONLY')) return t('adminOnly');
  if (msg.includes('NO_WALLET') || msg.includes('NO_ACCOUNT')) return t('badgeConnectFirst');
  return msg.length > 180 ? `${t('badgeClaimFailed')}: ${msg.slice(0, 180)}…` : msg;
}

function BadgeImage({ b }: { b: BadgeView }) {
  const { lang } = useApp();
  const artKey = badgeArtKey(b);
  const uri = safeBadgeImageUri(b.imageURI);
  const style: React.CSSProperties = {
    width: '100%', aspectRatio: '1', maxHeight: 320, objectFit: 'contain', borderRadius: 14, display: 'block',
    border: `${b.owned ? 2 : 1}px solid ${b.owned ? 'var(--gold)' : 'var(--border-soft)'}`,
    background: 'var(--bg-2)',
  };
  if (artKey || uri) return <BadgeArtImg artKey={artKey} fallbackSrc={uri} alt={badgeDisplayName(b.name, lang)} style={style} />;
  return (
    <div style={{ ...style, display: 'grid', placeItems: 'center', textAlign: 'center' }} aria-hidden>
      <div><div style={{ color: 'var(--gold)', fontSize: 56, fontWeight: 900 }}>⬟</div>
        <div className="small muted">LuminaSouls</div></div>
    </div>
  );
}

/** Badges gallery (Rewards section; drawer deep-links to #sec-badges).
 * Demo mode reads the labeled local simulator; on-chain reads LuminaBadges. */
export function BadgesGallery({ stats }: { stats: BadgeStats }) {
  const app = useApp();
  const { t, demo, setDemo, deployed, address, connect, toast, addTx, lang, modRecord, chainId } = app;
  const [chain, setChain] = useState<BadgeView[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [confirmBadge, setConfirmBadge] = useState<BadgeView | null>(null);
  const onChain = deployed && badgesDeployed;
  const load = useCallback(async () => {
    if (!onChain) return;
    setLoading(true);
    try { setChain(await fetchBadges(address)); setErr(null); }
    catch (e) { setErr(badgeErrorText(t, e instanceof Error ? e.message : String(e))); }
    finally { setLoading(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onChain, address]);
  useEffect(() => { void load(); }, [load]);

  const badges: BadgeView[] = !deployed
    ? demo.badges.list.map((b) => demoBadgeView(
      b, demo.badges.owned.includes(b.id), demoBadgeEligible(demo, b, address)))
    : (chain ?? []);
  const progressOf = (b: BadgeView): { current: bigint; target: bigint } | null => {
    if (!deployed) {
      const db = demo.badges.list.find((x) => x.id === b.id);
      return db ? demoBadgeProgress(demo, db) : null;
    }
    switch (b.conditionType) {
      case 0: return { current: stats.points, target: b.threshold };
      case 1: return { current: BigInt(stats.streak), target: b.threshold };
      case 2: return { current: stats.volumeRaw, target: b.threshold };
      case 7: return { current: BigInt(stats.totalCheckIns), target: 1n };
      default: return null;
    }
  };
  // Referral + daily check-in tiers render once in their own sections
  // below; the Achievement grid shows only the remaining badges.
  const achievementBadges = badges.filter((b) => !hasOwnBadgeSection(b));
  const banned = modRecord?.status === 2;
  const wrongChain = deployed && !!address && chainId !== null && chainId !== 11155111;
  const nowSec = Math.floor(Date.now() / 1000);

  const doClaim = async (b: BadgeView) => {
    setBusyId(b.id); setErr(null);
    try {
      if (banned) throw new Error('BANNED');
      if (!deployed) {
        setDemo(demoClaimBadge(demo, b.id, address));
        addTx(`${t('badgeClaim')}: ${badgeDisplayName(b.name, lang)} (${t('demoBadge')})`);
        toast(`${t('badgeClaimSuccess')} · ${t('demoBadge')}`, 'ok');
      } else {
        const hash = await claimBadgeOnchain(b.id, b.claimPriceWei);
        addTx(`${t('badgeClaim')}: ${badgeDisplayName(b.name, lang)}`, hash);
        toast(t('txSent'), 'ok');
        await publicClient.waitForTransactionReceipt({ hash }).catch(() => undefined);
        toast(t('badgeClaimSuccess'), 'ok');
        await load();
      }
    } catch (e) {
      const text = badgeErrorText(t, e instanceof Error ? e.message : String(e));
      setErr(text); toast(text, 'err');
    } finally { setBusyId(null); setConfirmBadge(null); }
  };

  return (
    <div className="card glow" id="sec-badges">
      <div className="row wrap between">
        <h2 style={{ margin: 0 }}>⬟ {t('badgesTitle')}</h2>
        <span className="row wrap"><TestnetBadge /><DemoBadge />
          {onChain && <button className="btn sm" onClick={() => void load()}>{t('retry')}</button>}</span>
      </div>
      <p className="small muted">{t('badgesSub')}</p>
      {!deployed && <div className="notice info">✦ {t('badgeDemoNote')}</div>}
      {deployed && !badgesDeployed && <div className="notice">{t('badgeNotDeployed')}</div>}
      {err && <div className="notice danger">{err}</div>}
      {loading && <p className="small muted">{t('loading')}</p>}
      {badges.length === 0 && !loading ? <Empty text={t('badgeNoBadges')} /> : achievementBadges.length === 0 ? null : (
        <div style={{
          display: 'grid', gap: 16,
          gridTemplateColumns: 'repeat(auto-fill, minmax(min(300px, 100%), 1fr))',
        }}>
          {achievementBadges.map((b) => {
            const soldOut = b.maxSupply > 0n && b.minted >= b.maxSupply;
            const notStarted = b.claimStart > 0n && BigInt(nowSec) < b.claimStart;
            const ended = b.claimEnd > 0n && BigInt(nowSec) > b.claimEnd;
            const eligible = b.eligible === true;
            const claimable = !b.owned && b.active && !soldOut && !notStarted && !ended
              && eligible && b.canClaim !== false && !banned && !wrongChain;
            const stateLabel = b.owned ? t('badgeOwned')
              : !b.active ? t('badgeInactive')
                : soldOut ? t('badgeSoldOut')
                  : notStarted ? t('badgeNotStarted')
                    : ended ? t('badgeEnded')
                      : eligible ? t('badgeEligible') : t('badgeLocked');
            const prog = progressOf(b);
            const pct = prog && prog.target > 0n
              ? Math.min(100, Number((prog.current * 10000n) / prog.target) / 100) : null;
            const dec = thresholdDecimals(b.conditionType);
            return (
              <div key={b.id} className="card" style={b.owned
                ? { borderColor: 'var(--gold)', borderWidth: 2, boxShadow: 'var(--glow-gold)' } : undefined}>
                <BadgeImage b={b} />
                <div className="row between wrap" style={{ marginTop: 10 }}>
                  <b style={{ fontSize: 17 }}>{badgeDisplayName(b.name, lang)}</b>
                  <span className={`badge ${b.owned || eligible ? 'testnet' : 'demo'}`}>{stateLabel}</span>
                </div>
                {badgeDisplayDescription(b.description, lang) && <p className="small muted">{badgeDisplayDescription(b.description, lang)}</p>}
                {b.demo && <p className="xs muted">✦ {t('demoBadge')}{b.id > 1 ? ` · ${t('badgeDemoExample')}` : ''}</p>}
                <div className="kv"><span className="k">{t('badgeCondition')}</span>
                  <span className="v">{conditionText(t, b)}</span></div>
                {prog && pct !== null && !b.owned && (
                  <>
                    <p className="small" style={{ margin: '8px 0 4px' }}>{t('badgeProgress')}:{' '}
                      <b className="num">{fmtAmt(prog.current, dec, 2)} / {fmtAmt(prog.target, dec, 2)} {unitOf(t, b.conditionType)}</b></p>
                    <Progress pct={pct} />
                  </>
                )}
                <div className="kv"><span className="k">{t('badgePrice')}</span>
                  <span className="v" style={{ color: 'var(--gold)' }}>{priceText(t, b)}</span></div>
                <div className="kv"><span className="k">{t('badgeSupply')}</span>
                  <span className="v num">{t('badgeMinted')}: {b.minted.toString()} / {b.maxSupply === 0n ? `∞ ${t('badgeUnlimited')}` : b.maxSupply.toString()}{b.maxSupply > 0n ? ` · ${t('badgeRemaining')}: ${(b.maxSupply > b.minted ? b.maxSupply - b.minted : 0n).toString()}` : ''}</span></div>
                <div className="kv"><span className="k">{t('badgeWindow')}</span>
                  <span className="v">{windowText(t, b, lang)}</span></div>
                <p className="xs muted">⬟ {t('badgeSoulbound')}</p>
                {!b.owned && (deployed && !address ? (
                  <button className="btn primary block" onClick={() => void connect()}><GoogleG /> {t('googleSignIn')}</button>
                ) : (
                  <button className="btn primary block" disabled={!claimable || busyId === b.id}
                    onClick={() => setConfirmBadge(b)}>
                    {busyId === b.id ? t('loading')
                      : banned ? t('badgeClaimFailed')
                        : wrongChain ? t('mainnetLocked')
                          : `${t('badgeClaim')} · ${priceText(t, b)}`}
                  </button>
                ))}
              </div>
            );
          })}
        </div>
      )}
      {confirmBadge && (
        <div className="modal-back" onClick={() => setConfirmBadge(null)} role="dialog" aria-modal="true"
          aria-label={t('badgeClaimConfirmTitle')}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3 style={{ marginTop: 0 }}>{t('badgeClaimConfirmTitle')} — {badgeDisplayName(confirmBadge.name, lang)}</h3>
            {confirmBadge.claimPriceWei > 0n && (
              <p><b className="num">{t('badgePrice')}: {priceText(t, confirmBadge)}</b></p>
            )}
            <div className="kv"><span className="k">{t('txFrom')}</span>
              <span className="v mono">{address ?? '—'}</span></div>
            <div className="kv"><span className="k">{t('faucetEstFee')}</span>
              <span className="v num">{deployed ? t('gasPaidInEth') : '~0.0003 Sepolia ETH'}</span></div>
            <div className="kv"><span className="k"><b>{t('txTotal')}</b></span>
              <span className="v num" style={{ color: 'var(--gold)' }}><b>{priceText(t, confirmBadge)}</b></span></div>
            <p className="small muted">
              {confirmBadge.claimPriceWei === 0n ? t('badgeClaimConfirmFree') : t('badgeClaimConfirmBody')}
              {!deployed && <> · {t('badgeDemoNote')}</>}
            </p>
            <div className="confirm-actions">
              <button className="btn ghost" onClick={() => setConfirmBadge(null)}>{t('reject')}</button>
              <button className="btn primary" disabled={busyId === confirmBadge.id}
                onClick={() => void doClaim(confirmBadge)}>
                {busyId === confirmBadge.id ? t('loading') : `${t('badgeClaim')} · ${priceText(t, confirmBadge)}`}
              </button>
            </div>
          </div>
        </div>
      )}
      <CheckinBadges streak={stats.streak} totalCheckIns={stats.totalCheckIns} />
      <ReferralBadges />
    </div>
  );
}

const dateToSec = (v: string, endOfDay: boolean): bigint | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v.trim());
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const ms = Date.UTC(y, mo - 1, d);
  const dt = new Date(ms);
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return BigInt(Math.floor(ms / 1000) + (endOfDay ? 86399 : 0));
};
const secToDate = (sec: bigint): string =>
  sec === 0n ? '' : new Date(Number(sec) * 1000).toISOString().slice(0, 10);
const amountPattern = /^\d+(\.\d+)?$|^\.\d+$/;
const parseDecimal = (v: string, dec: number): bigint => {
  const s = v.trim();
  if (!amountPattern.test(s)) return -1n;
  const frac = s.split('.')[1] ?? '';
  if (frac.length > dec) return -1n;
  try { return parseUnits(s as `${number}`, dec); } catch { return -1n; }
};

/** Admin badge manager. Rendered only inside the gated Admin page; on-chain
 * writes additionally require the owner wallet (contract enforces it too). */
export function BadgeAdminManager() {
  const app = useApp();
  const tx = useTxConfirm();
  const { t, demo, setDemo, deployed, address, isOwner, toast, addTx, lang } = app;
  const [chain, setChain] = useState<BadgeView[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [name, setName] = useState(''); const [desc, setDesc] = useState('');
  const [imageUrl, setImageUrl] = useState(''); const [keptImage, setKeptImage] = useState('');
  const [cond, setCond] = useState(7); const [threshold, setThreshold] = useState('0');
  const [price, setPrice] = useState('0.001'); const [maxSupply, setMaxSupply] = useState('0');
  const [startDate, setStartDate] = useState(''); const [endDate, setEndDate] = useState('');
  const [active, setActive] = useState(true);
  const [wlBadgeId, setWlBadgeId] = useState<number | null>(null);
  const [wlText, setWlText] = useState('');
  const [confirmParams, setConfirmParams] = useState<BadgeParams | null>(null);
  const onChain = deployed && badgesDeployed;

  const load = useCallback(async () => {
    if (!onChain) return;
    try { setChain(await fetchBadges(address)); }
    catch (e) { setErr(badgeErrorText(t, e instanceof Error ? e.message : String(e))); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onChain, address]);
  useEffect(() => { void load(); }, [load]);

  const badges: BadgeView[] = !deployed
    ? demo.badges.list.map((b) => demoBadgeView(b, demo.badges.owned.includes(b.id), false))
    : (chain ?? []);

  const run = (fn: () => Promise<void>, okMsg: string, after?: () => void) => {
    tx.confirm({ title: t('badgesTitle'), rows: [[t('badgesTitle'), okMsg]],
      platformFeeSoul: null,
      networkFee: deployed ? t('gasPaidInEth') : '~0.0003 Sepolia ETH',
      action: async () => {
        setBusy(true); setErr(null);
        try {
          if (deployed && !isOwner) throw new Error('ADMIN_ONLY');
          await fn();
          toast(`${okMsg}${!deployed ? ` · ${t('demoBadge')}` : ''}`, 'ok');
          after?.(); await load();
        } catch (e) {
          const text = badgeErrorText(t, e instanceof Error ? e.message : String(e));
          setErr(text); throw new Error(text);
        } finally { setBusy(false); }
      } });
  };
  const chainWrite = async (label: string, fn: () => Promise<`0x${string}`>) => {
    const hash = await fn();
    addTx(label, hash); toast(t('txSent'), 'ok');
    await publicClient.waitForTransactionReceipt({ hash }).catch(() => undefined);
  };
  const resetForm = () => {
    setEditingId(null); setName(''); setDesc(''); setImageUrl(''); setKeptImage('');
    setCond(7); setThreshold('0'); setPrice('0.001'); setMaxSupply('0');
    setStartDate(''); setEndDate(''); setActive(true);
  };
  const startEdit = (b: BadgeView) => {
    setEditingId(b.id); setName(b.name); setDesc(b.description);
    if (b.imageURI.startsWith('data:')) { setKeptImage(b.imageURI); setImageUrl(''); }
    else { setKeptImage(''); setImageUrl(b.imageURI); }
    setCond(b.conditionType);
    setThreshold(fmtAmt(b.threshold, thresholdDecimals(b.conditionType), 18));
    setPrice(fmtAmt(b.claimPriceWei, 18, 18)); setMaxSupply(b.maxSupply.toString());
    setStartDate(secToDate(b.claimStart)); setEndDate(secToDate(b.claimEnd));
    setActive(b.active); setErr(null);
  };
  const buildParams = (): BadgeParams | null => {
    const cleanName = sanitizeText(name, 80);
    const imageURI = imageUrl.trim() ? safeBadgeImageUri(imageUrl.trim()) : keptImage;
    const thrRaw = cond === 6 || cond === 7 ? 0n : parseDecimal(threshold, thresholdDecimals(cond));
    const priceRaw = parseDecimal(price, 18);
    const maxRaw = maxSupply.trim() === '' ? 0 : boundedInt(maxSupply, 0, 1_000_000);
    const start = startDate.trim() ? dateToSec(startDate, false) : 0n;
    const end = endDate.trim() ? dateToSec(endDate, true) : 0n;
    if (!cleanName || (imageUrl.trim() && !imageURI) || thrRaw < 0n || priceRaw < 0n
      || priceRaw > 10n ** 19n || Number.isNaN(maxRaw) || start === null || end === null
      || (end !== 0n && start !== 0n && end <= start)
      || (cond <= 3 && thrRaw === 0n)) return null;
    return {
      name: cleanName, description: sanitizeText(desc, 280), imageURI,
      conditionType: cond, threshold: thrRaw, claimPriceWei: priceRaw,
      maxSupply: BigInt(maxRaw), claimStart: start, claimEnd: end, active,
    };
  };
  const submit = () => {
    const p = buildParams();
    if (!p) { setErr(t('badgeInvalidForm')); return; }
    setConfirmParams(p);
  };
  const doSubmit = async () => {
    const p = confirmParams;
    if (!p) return;
    setConfirmParams(null);
    run(async () => {
      if (!deployed) {
        setDemo(editingId ? demoUpdateBadge(demo, editingId, p) : demoCreateBadge(demo, p));
        addTx(`${editingId ? t('badgeSave') : t('badgeCreate')}: ${p.name} (${t('demoBadge')})`);
      } else if (editingId) {
        await chainWrite(`${t('badgeSave')}: ${p.name}`, () => updateBadgeOnchain(editingId, p));
      } else {
        await chainWrite(`${t('badgeCreate')}: ${p.name}`, () => createBadgeOnchain(p));
      }
    }, editingId ? t('badgeUpdated') : t('badgeCreated'), resetForm);
  };
  const onUpload = (file: File | undefined) => {
    if (!file) return;
    if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) { setErr(t('badgeInvalidForm')); return; }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl || dataUrl.length > MAX_BADGE_DATA_URI) {
        // Honest limit: we cannot host the image; a big data URI on-chain is
        // impractical, so require a hosted https URL instead.
        setKeptImage(''); setErr(t('badgeImageTooLarge'));
        return;
      }
      setKeptImage(dataUrl); setImageUrl(''); setErr(null);
      toast(t('badgeImageUploadNote'), 'info');
    };
    reader.onerror = () => setErr(t('badgeInvalidForm'));
    reader.readAsDataURL(file);
  };
  const whitelist = (allowed: boolean) => {
    if (wlBadgeId === null) return;
    const tokens = wlText.split(/[\s,]+/).filter(Boolean);
    if (!tokens.length || tokens.some((x) => !isAddressLike(x))) { setErr(t('badgeInvalidAddresses')); return; }
    void run(async () => {
      if (!deployed) {
        setDemo(demoSetBadgeWhitelist(demo, wlBadgeId, tokens, allowed));
        addTx(`${t('badgeWhitelist')} #${wlBadgeId} (${t('demoBadge')})`);
      } else {
        await chainWrite(`${t('badgeWhitelist')} #${wlBadgeId}`,
          () => setBadgeWhitelistOnchain(wlBadgeId, tokens as Address[], allowed));
      }
    }, t('badgeWhitelistDone'), () => setWlText(''));
  };
  const previewUri = safeBadgeImageUri(imageUrl.trim()) || keptImage;

  return (
    <div className="card glow" style={{ marginTop: 16 }}>
      <div className="row wrap between">
        <h2 style={{ margin: 0 }}>⬟ {t('badgeAdminTitle')}</h2>
        <span className="row wrap"><DemoBadge />
          {onChain && <button className="btn sm" onClick={() => void load()}>{t('retry')}</button>}</span>
      </div>
      {!deployed && <div className="notice info">✦ {t('badgeDemoNote')}</div>}
      {deployed && !badgesDeployed && <div className="notice">{t('badgeNotDeployed')}</div>}
      {err && <div className="notice danger">{err}</div>}

      <h3>{editingId ? `${t('badgeEditing')} #${editingId}` : t('badgeCreate')}</h3>
      <div className="grid cols-2">
        <label className="field"><span>{t('badgeName')}</span>
          <input className="input" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder={t('badgeName')} /></label>
        <label className="field"><span>{t('badgeConditionType')}</span>
          <select className="input" value={cond} onChange={(e) => setCond(Number(e.target.value))}>
            {COND_KEYS.map((k, i) => <option key={k} value={i}>{i}. {t(k)}</option>)}
          </select></label>
      </div>
      <label className="field"><span>{t('badgeDesc')}</span>
        <textarea className="input" value={desc} maxLength={280} rows={2}
          onChange={(e) => setDesc(e.target.value)} placeholder={t('description')} /></label>
      <div className="grid cols-2">
        <label className="field"><span>{t('badgeImageUrl')}</span>
          <input className="input" dir="ltr" placeholder="https://…" maxLength={1024}
            value={imageUrl} onChange={(e) => setImageUrl(e.target.value)} /></label>
        <label className="field"><span>{t('badgeImageUpload')}</span>
          <span className="btn" style={{ display: 'inline-block', cursor: 'pointer' }}>{t('chooseImage')}</span>
          <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" style={{ display: 'none' }}
            onChange={(e) => onUpload(e.target.files?.[0])} /></label>
      </div>
      <p className="small muted">{t('badgeImageNote')} {t('badgeImageUploadNote')}</p>
      {previewUri && (
        <img onError={(e) => { e.currentTarget.style.display = 'none'; }} src={previewUri} alt={name || t('badges')} referrerPolicy="no-referrer"
          style={{
            width: '100%', maxWidth: 320, aspectRatio: '1', maxHeight: 320, objectFit: 'contain', borderRadius: 14,
            border: '1px solid var(--gold-dark)', display: 'block', marginBottom: 12,
          }} />
      )}
      <div className="grid cols-3">
        <label className="field"><span>{t('badgeThreshold')} ({t(HINT_KEYS[cond]!)})</span>
          <input className="input" dir="ltr" inputMode="decimal" value={threshold}
            disabled={cond === 6 || cond === 7}
            onChange={(e) => setThreshold(e.target.value)} placeholder="0.0" /></label>
        <label className="field"><span>{t('badgePriceEth')}</span>
          <input className="input" dir="ltr" inputMode="decimal" value={price}
            onChange={(e) => setPrice(e.target.value)} placeholder="0.0" /></label>
        <label className="field"><span>{t('badgeMaxSupply')}</span>
          <input className="input" dir="ltr" inputMode="numeric" value={maxSupply}
            onChange={(e) => setMaxSupply(e.target.value.replace(/\D/g, ''))} placeholder="0" /></label>
      </div>
      <div className="grid cols-3">
        <label className="field"><span>{t('badgeClaimStart')}</span>
          <input className="input" dir="ltr" type="date" value={startDate}
            onChange={(e) => setStartDate(e.target.value)} placeholder="YYYY-MM-DD" /></label>
        <label className="field"><span>{t('badgeClaimEnd')}</span>
          <input className="input" dir="ltr" type="date" value={endDate}
            onChange={(e) => setEndDate(e.target.value)} placeholder="YYYY-MM-DD" /></label>
        <label className="row" style={{ cursor: 'pointer', minHeight: 44, alignSelf: 'end' }}>
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)}
            style={{ width: 22, height: 22 }} />
          <span>{t('badgeActiveToggle')}: {active ? t('active') : t('badgeInactive')}</span>
        </label>
      </div>
      <div className="row wrap">
        <button className="btn primary" disabled={busy || (deployed && !badgesDeployed)} onClick={submit}>
          {busy ? t('loading') : editingId ? t('badgeSave') : t('badgeCreate')}
        </button>
        {editingId !== null && <button className="btn" onClick={resetForm}>{t('badgeCancelEdit')}</button>}
      </div>

      <h3 style={{ marginTop: 20 }}>{t('badgesTitle')}</h3>
      {badges.length === 0 ? <Empty text={t('badgeNoBadges')} /> : (
        <div className="list">
          {badges.map((b) => (
            <div key={b.id} className="list-item" style={{ flexWrap: 'wrap' }}>
              <span className="grow small">
                <b>#{b.id} {badgeDisplayName(b.name, lang)}</b>{b.demo ? ` · ${t('demoBadge')}` : ''}<br />
                <span className="xs muted">{conditionText(t, b)} · {t('badgePrice')}: {priceText(t, b)}
                  {' · '}{t('badgeMinted')}: <span className="num">{b.minted.toString()}/{b.maxSupply === 0n ? '∞' : b.maxSupply.toString()}</span>
                  {' · '}{windowText(t, b, lang)}</span>
              </span>
              <span className={`badge ${b.active ? 'live' : 'locked'}`}>
                {b.active ? t('active') : t('badgeInactive')}
              </span>
              <button className="btn sm" disabled={busy} onClick={() => startEdit(b)}>{t('badgeEdit')}</button>
              <button className="btn sm" disabled={busy} onClick={() => void run(async () => {
                if (!deployed) {
                  setDemo(demoSetBadgeActive(demo, b.id, !b.active));
                  addTx(`${b.active ? t('badgePause') : t('badgeActivate')} #${b.id} (${t('demoBadge')})`);
                } else {
                  await chainWrite(`${b.active ? t('badgePause') : t('badgeActivate')} #${b.id}`,
                    () => setBadgeActiveOnchain(b.id, !b.active));
                }
              }, t('badgeUpdated'))}>{b.active ? t('badgePause') : t('badgeActivate')}</button>
              {[4, 5, 6].includes(b.conditionType) && (
                <button className="btn sm" disabled={busy}
                  onClick={() => setWlBadgeId(wlBadgeId === b.id ? null : b.id)}>{t('badgeWhitelist')}</button>
              )}
              {wlBadgeId === b.id && (
                <div style={{ flexBasis: '100%' }}>
                  <p className="small muted">{t('badgeWhitelistHint')}</p>
                  <textarea className="input" dir="ltr" rows={3} value={wlText}
                    placeholder={t('badgeAddressesPlaceholder')}
                    onChange={(e) => setWlText(e.target.value)} />
                  <div className="row wrap" style={{ marginTop: 8 }}>
                    <button className="btn sm primary" disabled={busy || !wlText.trim()}
                      onClick={() => whitelist(true)}>{t('badgeWhitelistAdd')}</button>
                    <button className="btn sm danger" disabled={busy || !wlText.trim()}
                      onClick={() => whitelist(false)}>{t('badgeWhitelistRemove')}</button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      {confirmParams && (
        <div className="modal-back" onClick={() => setConfirmParams(null)} role="dialog" aria-modal="true"
          aria-label={editingId ? t('badgeConfirmEdit') : t('badgeConfirmCreate')}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3 style={{ marginTop: 0 }}>{editingId ? t('badgeConfirmEdit') : t('badgeConfirmCreate')}</h3>
            <div className="kv"><span className="k">{t('badgeName')}</span><span className="v">{confirmParams.name}</span></div>
            <div className="kv"><span className="k">{t('badgeCondition')}</span>
              <span className="v">{t(COND_KEYS[confirmParams.conditionType]!)}</span></div>
            <div className="kv"><span className="k">{t('badgePrice')}</span>
              <span className="v num">{confirmParams.claimPriceWei === 0n
                ? t('badgeFree') : `${fmtAmt(confirmParams.claimPriceWei, 18)} Sepolia ETH`}</span></div>
            <div className="kv"><span className="k">{t('badgeSupply')}</span>
              <span className="v num">{confirmParams.maxSupply === 0n
                ? t('badgeUnlimited') : confirmParams.maxSupply.toString()}</span></div>
            <p className="small muted">{t('badgeImageNote')}{!deployed && <> · {t('badgeDemoNote')}</>}</p>
            <div className="confirm-actions">
              <button className="btn ghost" onClick={() => setConfirmParams(null)}>{t('cancel')}</button>
              <button className="btn primary" disabled={busy} onClick={() => void doSubmit()}>
                {busy ? t('loading') : t('confirm')}
              </button>
            </div>
          </div>
        </div>
      )}
      {tx.element}
    </div>
  );
}
