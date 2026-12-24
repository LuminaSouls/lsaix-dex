import { useCallback, useEffect, useState } from 'react';
import { OFFICIAL_LINKS } from '../config';
import { useApp } from '../state/AppContext';
import { useTxConfirm } from '../components/TxConfirm';
import { DemoBadge, Empty, Progress, Stat, TestnetBadge, TokenIcon } from '../components/ui';
import {
  POINTS_PER_THRESHOLD, VOLUME_THRESHOLD_TUSDC, cycleDayOfStreak,
  demoCancelPresale, demoCheckIn, demoClaimPresale, demoContribute, demoCreatePresale,
  demoCreateToken, demoFinalizePresale, demoRedeemCode, demoRecordInvalidCode,
  demoRefundPresale, demoSubmitDiscord, demoSubmitSocial,
  pointsForCycleDay, presaleStatus, utcDay, type DemoPresale, type PresaleStatus,
} from '../lib/demo';
import {
  isPlausibleDiscordId, isPlausibleHandle, isPlausiblePromoCode, normalizePromoCode, safeHttpsUrl,
  sanitizeSymbol, sanitizeText,
} from '../lib/security';
import {
  demoLeaderboard, rankEntries, isEligible, tierForRank, LB_CONFIG_KEY, DEFAULT_LB_CONFIG,
  type LeaderboardConfig,
} from '../lib/leaderboard';
import { readLeaderboard, tryRedeemCodeOnchain } from '../lib/onchain';
import { fmtCompact, fmtDate, fmtNum, fmtRaw, parseAmount, shortAddr, timeAgo } from '../lib/format';
import {
  checkInOnchain, claimPresaleOnchain, contributeOnchain, createPresaleOnchain, createTokenOnchain,
  finalizePresaleOnchain, readCheckin, readPoints, redeemCodeOnchain,
  refundPresaleOnchain, submitDiscordOnchain, submitSocialOnchain, waitForTx,
} from '../lib/onchain';
import type { Address } from 'viem';
import { BadgesGallery } from '../components/Badges';
import {
  FUTURES_VOLUME_POINTS_THRESHOLD_USDT, futuresVolumeProgress, loadFuturesState,
} from '../lib/futures';
import { ReferralCard } from '../components/Referral';

const statusKey = (s: PresaleStatus) =>
  s === 'live' ? 'statusLive' : s === 'upcoming' ? 'statusUpcoming' : s === 'finalized' ? 'statusFinalized'
    : s === 'cancelled' ? 'statusCancelled' : s === 'ended-ok' ? 'statusEnded' : 'statusFailed';

function PresaleCard({ p }: { p: DemoPresale }) {
  const { t, demo, setDemo, deployed, address, connect, toast, errText, addTx, lang, refreshOnchain } = useApp();
  const [amt, setAmt] = useState('0.1');
  const [busy, setBusy] = useState(false);
  const st = presaleStatus(p);
  const pct = BigInt(p.hardCap) > 0n ? Number(BigInt(p.raised) * 10000n / BigInt(p.hardCap)) / 100 : 0;
  const tx = useTxConfirm();
  const netFee = deployed ? t('gasPaidInEth') : '~0.0003 ETH';
  const run = (title: string, rows: [string, string][], fn: () => Promise<void> | void) => {
    tx.confirm({ title, rows, platformFeeSoul: null, networkFee: netFee,
      action: async () => { setBusy(true); try { await fn(); } finally { setBusy(false); } } });
  };
  const contribute = () => run(`${t('contribute')}: ${p.symbol}`, [[t('contributeEth'), `${amt} ETH`]], async () => {
    const v = parseAmount(amt, 'ETH');
    if (deployed) {
      if (!address) { await connect(); return; }
      const h = await contributeOnchain(p.id, v); addTx(`${t('contribute')}: ${p.symbol}`, h); toast(t('txSent'), 'ok'); void refreshOnchain();
    } else {
      setDemo(demoContribute(demo, p.id, v));
      addTx(`${t('contribute')}: ${amt} ETH → ${p.symbol} (${t('demoBadge')})`);
      toast(t('success'), 'ok');
    }
  });
  return (
    <div className="card">
      <div className="row">
        {safeHttpsUrl(p.logoUrl) ? <img onError={(e) => { e.currentTarget.style.display = 'none'; }} src={safeHttpsUrl(p.logoUrl)} alt="" width={40} height={40}
            style={{ borderRadius: '50%' }} referrerPolicy="no-referrer" loading="lazy" />
          : <TokenIcon sym={p.symbol} size={40} />}
        <span className="grow"><b>{p.name}</b> <span className="muted">({p.symbol})</span><br />
          <span className="xs muted">{p.description}</span></span>
        <span className={`badge ${st === 'live' ? 'live' : st === 'finalized' ? 'testnet' : st === 'ended-fail' || st === 'cancelled' ? 'locked' : 'demo'}`}>
          {t(statusKey(st))}
        </span>
      </div>
      <div style={{ height: 10 }} />
      <Progress pct={pct} />
      <div className="kv"><span className="k">{t('raised')}</span>
        <span className="v num">{fmtRaw(p.raised, 'ETH', 3)} / {fmtRaw(p.hardCap, 'ETH', 1)} ETH ({pct.toFixed(1)}%)</span></div>
      <div className="kv"><span className="k">{t('softCap')}</span><span className="v num">{fmtRaw(p.softCap, 'ETH', 1)} ETH</span></div>
      <div className="kv"><span className="k">{t('tokensPerEth')}</span><span className="v num">{fmtRaw(p.tokensPerEth, 'SOUL', 0)} {p.symbol}</span></div>
      <div className="kv"><span className="k">{t('participants')}</span>
        <span className="v num">{p.participantsBase + (BigInt(p.myContribution) > 0n ? 1 : 0)}</span></div>
      <div className="kv"><span className="k">{st === 'upcoming' ? t('startsAt') : t('endsAt')}</span>
        <span className="v">{fmtDate(st === 'upcoming' ? p.startTime : p.endTime, lang)}</span></div>
      {BigInt(p.myContribution) > 0n && (
        <div className="kv"><span className="k">{t('myContribution')}</span>
          <span className="v num">{fmtRaw(p.myContribution, 'ETH', 4)} ETH</span></div>
      )}
      <div style={{ height: 10 }} />
      {st === 'live' && (
        <div className="row wrap">
          <input className="input grow" dir="ltr" inputMode="decimal" value={amt} style={{ maxWidth: 160 }}
            onChange={(e) => setAmt(e.target.value.replace(/[^0-9.]/g, ''))} aria-label={t('contributeEth')} placeholder="0.0" />
          <button className="btn primary" disabled={busy} onClick={contribute}>{t('contributeEth')}</button>
        </div>
      )}
      <div className="row wrap">
        {st === 'ended-ok' && (
          <button className="btn violet" disabled={busy} onClick={() => run(`${t('finalize')}: ${p.symbol}`, [[t('raised'), `${fmtRaw(p.raised, 'ETH', 4)} ETH`]], async () => {
            if (deployed) { const h = await finalizePresaleOnchain(p.id); addTx(`${t('finalize')}: ${p.symbol}`, h); toast(t('txSent'), 'ok'); }
            else { setDemo(demoFinalizePresale(demo, p.id)); addTx(`${t('finalize')}: ${p.symbol} (${t('demoBadge')})`); toast(t('success'), 'ok'); }
          })}>{t('finalize')}</button>
        )}
        {st === 'finalized' && BigInt(p.myContribution) > 0n && !p.claimed && (
          <button className="btn primary" disabled={busy} onClick={() => run(`${t('claim')}: ${p.symbol}`, [[t('myContribution'), `${fmtRaw(p.myContribution, 'ETH', 4)} ETH`]], async () => {
            if (deployed) { const h = await claimPresaleOnchain(p.id); addTx(`${t('claim')}: ${p.symbol}`, h); toast(t('txSent'), 'ok'); void refreshOnchain(); }
            else { const r = demoClaimPresale(demo, p.id); setDemo(r.state); toast(`${t('success')}: ${fmtRaw(r.tokens, 'SOUL', 2)} ${p.symbol}`, 'ok'); }
          })}>{t('claim')}</button>
        )}
        {(st === 'ended-fail' || st === 'cancelled') && BigInt(p.myContribution) > 0n && !p.refunded && (
          <button className="btn danger" disabled={busy} onClick={() => run(`${t('refund')}: ${p.symbol}`, [[t('refund'), `${fmtRaw(p.myContribution, 'ETH', 4)} ETH`]], async () => {
            if (deployed) { const h = await refundPresaleOnchain(p.id); addTx(`${t('refund')}: ${p.symbol}`, h); toast(t('txSent'), 'ok'); void refreshOnchain(); }
            else { const r = demoRefundPresale(demo, p.id); setDemo(r.state); toast(`${t('success')}: ${fmtRaw(r.amount, 'ETH', 4)} ETH`, 'ok'); }
          })}>{t('refund')}</button>
        )}
        {p.mine && st !== 'finalized' && st !== 'cancelled' && !deployed && (
          <button className="btn sm danger" disabled={busy} onClick={() => run(`${t('cancelPresale')}: ${p.symbol}`, [[t('raised'), `${fmtRaw(p.raised, 'ETH', 4)} ETH`]], () => {
            setDemo(demoCancelPresale(demo, p.id)); toast(t('success'), 'ok');
          })}>{t('cancelPresale')}</button>
        )}
      </div>
      {tx.element}
    </div>
  );
}

export function LaunchPage() {
  const { t, demo, setDemo, deployed, address, connect, toast, errText, addTx, refreshOnchain } = useApp();
  const [tab, setTab] = useState<'presales' | 'token' | 'presale'>('presales');
  const [filter, setFilter] = useState<'all' | PresaleStatus>('all');
  const [busy, setBusy] = useState(false);
  const [tok, setTok] = useState({ name: '', symbol: '', supply: '10000000', desc: '', logo: '' });
  const now = new Date();
  const inDays = (d: number) => new Date(now.getTime() + d * 86400000).toISOString().slice(0, 16);
  const [pre, setPre] = useState({
    symbol: '', perEth: '100000', listing: '80000', soft: '5', hard: '20',
    min: '0.01', max: '2', start: inDays(0), end: inDays(7), liq: '70', lock: '180', desc: '',
  });
  const presales = demo.launch.presales.filter((p) => filter === 'all' || presaleStatus(p) === filter);
  const tx = useTxConfirm();
  const netFee = deployed ? t('gasPaidInEth') : '~0.0003 ETH';
  const run = (title: string, rows: [string, string][], fn: () => Promise<void> | void) => {
    tx.confirm({ title, rows, platformFeeSoul: null, networkFee: netFee,
      action: async () => { setBusy(true); try { await fn(); } finally { setBusy(false); } } });
  };
  const createToken = () => run(`${t('createToken')}: ${tok.symbol}`, [[t('createToken'), tok.name], [t('creationFee'), `${fmtRaw(demo.launch.creationFeeEth, 'ETH', 3)} ETH`]], async () => {
    const supply = parseAmount(tok.supply, 'SOUL');
    const name = sanitizeText(tok.name, 64);
    const symbol = sanitizeSymbol(tok.symbol).toUpperCase();
    const desc = sanitizeText(tok.desc, 280);
    if (!name || !/^[A-Z0-9]{2,12}$/.test(symbol) || supply <= 0n) throw new Error('NO_TOKEN');
    if (tok.logo && !safeHttpsUrl(tok.logo)) throw new Error('INVALID_LOGO_URL');
    const logo = safeHttpsUrl(tok.logo);
    const metadataURI = `data:application/json;base64,${btoa(unescape(encodeURIComponent(
      JSON.stringify({ name, symbol, logoUrl: logo, description: desc }))))}`;
    if (deployed) {
      if (!address) { await connect(); return; }
      const h = await createTokenOnchain(name, symbol, supply, metadataURI);
      addTx(`${t('createToken')}: ${tok.symbol}`, h); toast(t('txSent'), 'ok');
    } else {
      setDemo(demoCreateToken(demo, name, symbol, supply, desc, logo));
      addTx(`${t('createToken')}: ${tok.symbol.toUpperCase()} (${t('demoBadge')})`);
      toast(t('success'), 'ok'); setTab('presale');
      setPre((s) => ({ ...s, symbol: tok.symbol.trim().toUpperCase() }));
    }
  });
  const createPresale = () => run(t('createPresale'), [[t('softCap'), `${pre.soft} ETH`], [t('hardCap'), `${pre.hard} ETH`]], async () => {
    const liqPct = Number(pre.liq); const lockDays = Number(pre.lock);
    if (!Number.isFinite(liqPct) || liqPct < 0 || liqPct > 100
      || !Number.isInteger(lockDays) || lockDays < 0 || lockDays > 3650
      || !(new Date(pre.end).getTime() > new Date(pre.start).getTime())
      || parseAmount(pre.soft, 'ETH') > parseAmount(pre.hard, 'ETH')
      || parseAmount(pre.min, 'ETH') > parseAmount(pre.max, 'ETH')
      || parseAmount(pre.hard, 'ETH') <= 0n) throw new Error('INVALID_PRESALE');
    pre.desc = sanitizeText(pre.desc, 280);
    if (deployed) {
      if (!address) { await connect(); return; }
      const tokenAddr = pre.symbol.trim();
      if (!/^0x[0-9a-fA-F]{40}$/.test(tokenAddr)) throw new Error('NO_TOKEN');
      const perEth = parseAmount(pre.perEth, 'SOUL'), listing = parseAmount(pre.listing, 'SOUL');
      const hard = parseAmount(pre.hard, 'ETH');
      const liqBps = Math.round(Number(pre.liq) * 100);
      const escrow = (hard * perEth) / 10n ** 18n + ((hard * BigInt(liqBps) / 10000n) * listing) / 10n ** 18n;
      const h = await createPresaleOnchain([
        tokenAddr as Address, perEth, listing, parseAmount(pre.soft, 'ETH'), hard,
        parseAmount(pre.min, 'ETH'), parseAmount(pre.max, 'ETH'),
        BigInt(Math.floor(new Date(pre.start).getTime() / 1000)),
        BigInt(Math.floor(new Date(pre.end).getTime() / 1000)),
        BigInt(liqBps), BigInt((Number(pre.lock) || 0) * 86400), pre.desc,
      ], tokenAddr as Address, escrow);
      addTx(`${t('createPresale')}: ${shortAddr(tokenAddr)}`, h);
      toast(t('txSent'), 'ok'); setTab('presales');
      return;
    }
    setDemo(demoCreatePresale(demo, {
      symbol: pre.symbol || demo.launch.tokens[0]?.symbol || '',
      tokensPerEth: parseAmount(pre.perEth, 'SOUL'), listingTokensPerEth: parseAmount(pre.listing, 'SOUL'),
      softCap: parseAmount(pre.soft, 'ETH'), hardCap: parseAmount(pre.hard, 'ETH'),
      minContribution: parseAmount(pre.min, 'ETH'), maxContribution: parseAmount(pre.max, 'ETH'),
      startTime: new Date(pre.start).getTime(), endTime: new Date(pre.end).getTime(),
      liquidityBps: Math.round(Number(pre.liq) * 100), lockDays: Number(pre.lock) || 0, description: pre.desc,
    }));
    addTx(`${t('createPresale')}: ${pre.symbol} (${t('demoBadge')})`);
    toast(t('success'), 'ok'); setTab('presales');
  });
  const field = (label: string, value: string, onChange: (v: string) => void, type = 'text') => (
    <label className="field"><span>{label}</span>
      <input className="input" type={type} dir={type === 'text' ? undefined : 'ltr'} value={value}
        onChange={(e) => onChange(e.target.value)} placeholder={label} /></label>
  );
  return (
    <>
      <div className="page-head">
        <div className="row wrap"><h1 style={{ margin: 0 }}>{t('launch')}</h1><TestnetBadge /><DemoBadge /></div>
        <p>{t('creationFee')}: <span className="num">{fmtRaw(demo.launch.creationFeeEth, 'ETH', 3)} ETH</span> · {t('demoDataNote')}</p>
      </div>
      <div className="row wrap" style={{ marginBottom: 16 }}>
        {(['presales', 'token', 'presale'] as const).map((x) => (
          <button key={x} className={`chip${tab === x ? ' active' : ''}`} onClick={() => setTab(x)}>
            {x === 'presales' ? t('presales') : x === 'token' ? t('createToken') : t('createPresale')}
          </button>
        ))}
      </div>
      {tab === 'presales' && (
        <>
          <div className="row wrap" style={{ marginBottom: 16 }}>
            {(['all', 'live', 'upcoming', 'finalized', 'ended-fail'] as const).map((f) => (
              <button key={f} className={`chip${filter === f ? ' active' : ''}`} onClick={() => setFilter(f)}>
                {f === 'all' ? t('filterAll') : t(statusKey(f))}
              </button>
            ))}
          </div>
          {presales.length === 0 ? <Empty text={t('empty')} /> : (
            <div className="grid cols-2">{presales.map((p) => <PresaleCard key={p.id} p={p} />)}</div>
          )}
          <div style={{ height: 16 }} />
          <div className="card">
            <h2>{t('browseTokens')}</h2>
            <div className="list">
              {demo.launch.tokens.map((x) => (
                <div key={x.symbol} className="list-item">
                  <TokenIcon sym={x.symbol} />
                  <span className="grow"><b>{x.name}</b> <span className="muted">({x.symbol})</span><br />
                    <span className="xs muted">{x.description}</span></span>
                  <span className="num small">{fmtRaw(x.totalSupply, 'SOUL', 0)}</span>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
      {tab === 'token' && (
        <div className="card glow" style={{ maxWidth: 640, marginInline: 'auto' }}>
          <h2>{t('createToken')}</h2>
          <div className="grid cols-2">
            {field(t('tokenName'), tok.name, (v) => setTok({ ...tok, name: v }))}
            {field(t('tokenSymbol'), tok.symbol, (v) => setTok({ ...tok, symbol: v.toUpperCase().slice(0, 10) }))}
            {field(t('totalSupply'), tok.supply, (v) => setTok({ ...tok, supply: v.replace(/[^0-9.]/g, '') }))}
            {field(t('logoUrl'), tok.logo, (v) => setTok({ ...tok, logo: v }))}
          </div>
          {field(t('description'), tok.desc, (v) => setTok({ ...tok, desc: v }))}
          <p className="small muted">{t('creationFee')}: <span className="num">{fmtRaw(demo.launch.creationFeeEth, 'ETH', 3)} ETH</span></p>
          <button className="btn primary big block" disabled={busy} onClick={createToken}>{t('createToken')}</button>
        </div>
      )}
      {tab === 'presale' && (
        <div className="card glow" style={{ maxWidth: 760, marginInline: 'auto' }}>
          <h2>{t('createPresale')}</h2>
          {deployed ? (
            <label className="field"><span>{t('tokenSymbol')} (0x…)</span>
              <input className="input mono" dir="ltr" placeholder="0x…" value={pre.symbol}
                onChange={(e) => setPre({ ...pre, symbol: e.target.value.trim() })} /></label>
          ) : (
            <label className="field"><span>{t('tokenSymbol')}</span>
              <select className="input" value={pre.symbol} onChange={(e) => setPre({ ...pre, symbol: e.target.value })}>
                <option value="">—</option>
                {demo.launch.tokens.map((x) => <option key={x.symbol} value={x.symbol}>{x.symbol} — {x.name}</option>)}
              </select></label>
          )}
          <div className="grid cols-2">
            {field(t('tokensPerEth'), pre.perEth, (v) => setPre({ ...pre, perEth: v }))}
            {field(t('listingRate'), pre.listing, (v) => setPre({ ...pre, listing: v }))}
            {field(`${t('softCap')} (ETH)`, pre.soft, (v) => setPre({ ...pre, soft: v }))}
            {field(`${t('hardCap')} (ETH)`, pre.hard, (v) => setPre({ ...pre, hard: v }))}
            {field(`${t('minContribution')} (ETH)`, pre.min, (v) => setPre({ ...pre, min: v }))}
            {field(`${t('maxContribution')} (ETH)`, pre.max, (v) => setPre({ ...pre, max: v }))}
            {field(t('startsAt'), pre.start, (v) => setPre({ ...pre, start: v }), 'datetime-local')}
            {field(t('endsAt'), pre.end, (v) => setPre({ ...pre, end: v }), 'datetime-local')}
            {field(t('liquidityPct'), pre.liq, (v) => setPre({ ...pre, liq: v }))}
            {field(t('lockDays'), pre.lock, (v) => setPre({ ...pre, lock: v }))}
          </div>
          {field(t('description'), pre.desc, (v) => setPre({ ...pre, desc: v }))}
          <button className="btn primary big block" disabled={busy} onClick={createPresale}>{t('createPresale')}</button>
          <p className="xs muted" style={{ marginTop: 8 }}>{t('demoDataNote')}</p>
        </div>
      )}
      <span hidden>{String(refreshOnchain)}</span>
      {tx.element}
    </>
  );
}

export function RewardsPage() {
  const app = useApp();
  const { t, demo, setDemo, deployed, address, connect, toast, errText, addTx, lang, onchainPoints, onchainBalances, refreshOnchain, go } = app;
  const tx = useTxConfirm();
  const [handle, setHandle] = useState('');
  const [discordId, setDiscordId] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [chainStreak, setChainStreak] = useState<{ streak: bigint; can: boolean } | null>(null);
  const [justCheckedDay, setJustCheckedDay] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  const [chainVolume, setChainVolume] = useState<bigint | null>(null);
  const r = demo.rewards;
  const points = deployed ? Number(onchainPoints ?? 0n) : r.points;
  const volume = deployed
    ? (chainVolume !== null ? Number(chainVolume) / 1e6 : 0)
    : Number(BigInt(r.volumeTusdc)) / 1e6;
  // Futures volume points are local to this wallet/device and are
  // shown separately — never added to the on-chain points above.
  const futuresVol = futuresVolumeProgress(loadFuturesState(address));
  const progress = ((volume % VOLUME_THRESHOLD_TUSDC) / VOLUME_THRESHOLD_TUSDC) * 100;
  const streak = deployed
    ? (chainStreak ? Number(chainStreak.streak) : 0) : r.checkin.streak;
  const today = utcDay(now);
  const checkedToday = justCheckedDay === today
    || (deployed ? (chainStreak ? !chainStreak.can : false)
      : r.checkin.lastDay === today);
  const cycleDay = cycleDayOfStreak(streak);
  const nextCheckinMs = Math.max(0, (today + 1) * 86400000 - now);
  const nextCheckinText = `${String(Math.floor(nextCheckinMs / 3600000)).padStart(2, '0')}:${String(Math.floor(nextCheckinMs / 60000) % 60).padStart(2, '0')}:${String(Math.floor(nextCheckinMs / 1000) % 60).padStart(2, '0')}`;
  const refreshCheckin = useCallback(async () => {
    if (!deployed || !address) return;
    const v = await readCheckin(address).catch(() => null);
    if (v) setChainStreak({ streak: v.streak, can: v.canCheckInToday });
  }, [deployed, address]);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => { setJustCheckedDay(null); }, [address]);
  useEffect(() => {
    if (deployed && address) {
      void refreshCheckin();
      readPoints(address).then((v) => setChainVolume(v.volume)).catch(() => undefined);
    }
  }, [deployed, address, refreshCheckin]);
  const netFee = deployed ? t('gasPaidInEth') : '~0.0003 ETH';
  const balancesLoaded = !deployed || onchainBalances !== null;
  const ethConfirmedZero = deployed && !!address && balancesLoaded
    && (onchainBalances?.ETH ?? 0n) === 0n;
  const run = (title: string, rows: [string, string][], fn: () => Promise<void> | void) => {
    tx.confirm({ title, rows, platformFeeSoul: null, networkFee: netFee,
      action: async () => { setBusy(true); try { await fn(); } finally { setBusy(false); } } });
  };
  const [lbCfg] = useState<LeaderboardConfig>(() => {
    try {
      return { ...DEFAULT_LB_CONFIG, ...(JSON.parse(localStorage.getItem(LB_CONFIG_KEY) ?? '{}') as LeaderboardConfig) };
    } catch { return DEFAULT_LB_CONFIG; }
  });
  const [lbSearch, setLbSearch] = useState(''); const [lbShown, setLbShown] = useState(50);
  const [chainLb, setChainLb] = useState<{ address: string; points: number }[]>([]);
  useEffect(() => {
    if (deployed) readLeaderboard(address).then(setChainLb).catch(() => undefined);
  }, [deployed, address]);
  const leaderboard = rankEntries(deployed
    ? chainLb.map((x) => ({ ...x, checkIns: 1 }))
    : demoLeaderboard(address, points, r.checkin.total));
  const myLb = address
    ? (leaderboard.find((x) => x.address.toLowerCase() === address.toLowerCase())
      ?? (() => {
        const rank = leaderboard.filter((x) => x.points > points
          || (x.points === points && x.address.toLowerCase() < address.toLowerCase())).length + 1;
        return { address, points, checkIns: r.checkin.total, rank, tier: tierForRank(rank) };
      })())
    : undefined;
  const nextTierAt = myLb ? (myLb.rank > 500 ? 500 : myLb.rank > 250 ? 250 : myLb.rank > 100 ? 100 : 0) : 0;
  const pointsToNext = myLb && nextTierAt
    ? Math.max(0, (leaderboard[nextTierAt - 1]?.points ?? 0) - myLb.points + 1) : 0;
  const tierBadge = (tier: string | null) =>
    tier === 'OG' ? '👑 OG' : tier === 'WL' ? '✦ WL' : tier === 'FCFS' ? '⚡ FCFS' : '';
  const lbVisible = leaderboard.filter((x) => x.rank <= 150)
    .filter((x) => !lbSearch || x.address.toLowerCase().includes(lbSearch.trim().toLowerCase()))
    .slice(0, lbShown);
  return (
    <>
      <div className="page-head">
        <div className="row wrap"><h1 style={{ margin: 0 }}>{t('rewards')}</h1><TestnetBadge /><DemoBadge /></div>
        <p>{t('every10k')} · {t('socialClaim')} · {t('discordClaim')}</p>
      </div>
      <div className="grid cols-3 stats" style={{ marginBottom: 16 }}>
        <Stat k={t('myPoints')} v={points >= 100000 ? fmtCompact(points) : fmtNum(points, 0)} />
        <Stat k={t('statsVolume')} v={`${volume >= 100000 ? fmtCompact(volume) : fmtNum(volume, 0)} tUSDC`} />
        <Stat k={t('currentStreak')} v={`${streak} ${t('day')}`} />
      </div>
      <div className="grid cols-2">
        <div className="card glow" id="sec-checkin">
          <h2>{t('dailyCheckin')}</h2>
          <p className="small muted">{t('checkinNote')}</p>
          <div className="checkin-grid">
            {Array.from({ length: 30 }, (_, i) => i + 1).map((d) => (
              <div key={d} className={`checkin-day${d <= cycleDay && streak > 0 ? ' done' : ''}${d === 7 || d === 15 || d === 30 ? ' milestone' : ''}`}>
                <span>{d}</span><b className="num">+{pointsForCycleDay(d, r.schedule)}</b>
              </div>
            ))}
          </div>
          <div style={{ height: 12 }} />
          {deployed && !address ? (
            <button className="btn primary big block" onClick={() => go('settings')}>
              {t('connectWallet')}
            </button>
          ) : (
            <button className="btn primary big block" disabled={busy || checkedToday || !balancesLoaded || ethConfirmedZero} onClick={() => tx.confirm({
            title: t('dailyCheckin'), rows: [[t('points'), `+${pointsForCycleDay(cycleDayOfStreak(streak + 1), r.schedule)}`]],
            platformFeeSoul: null, networkFee: deployed ? t('gasPaidInEth') : '~0.0003 ETH',
            closeOnSuccess: true,
            after: () => { setJustCheckedDay(utcDay()); void refreshCheckin(); },
            action: async () => {
            if (deployed) {
              if (!address) { await connect(); throw new Error('NO_WALLET'); }
              const h = await checkInOnchain();
              await waitForTx(h);
              addTx(t('dailyCheckin'), h); toast(t('txSent'), 'ok'); void refreshOnchain(); return h;
            }
            const res = demoCheckIn(demo); setDemo(res.state);
            addTx(`${t('dailyCheckin')}: +${res.points} (${t('demoBadge')})`);
            toast(`+${res.points} ${t('points')} · ${t('currentStreak')}: ${res.streak}`, 'ok');
          } })}>{checkedToday
            ? <>✓ {t('checkedInToday')} · {t('nextCheckinIn')} <span className="num" dir="ltr">{nextCheckinText}</span></>
            : !balancesLoaded ? t('loading')
              : ethConfirmedZero ? t('getGasEth')
                : t('checkInNow')}</button>
          )}
        </div>
        <div className="grid" style={{ gap: 16 }}>
          <div className="card">
            <h3>{t('volumePoints')}</h3>
            <p className="small muted">{t('every10k')} (+{POINTS_PER_THRESHOLD})</p>
            <Progress pct={progress} />
            <p className="small" style={{ marginTop: 8 }}>{t('volumeProgress')}:{' '}
              <b className="num">{fmtNum(volume % VOLUME_THRESHOLD_TUSDC, 0)} / {fmtNum(VOLUME_THRESHOLD_TUSDC, 0)} tUSDC</b></p>
          </div>
          <div className="card">
            <h3>{t('futuresVolumePoints')}</h3>
            <p className="small muted">{t('futuresVolumeNote')}</p>
            <Progress pct={address ? futuresVol.pct : 0} />
            <p className="small" style={{ marginTop: 8 }}>{t('futuresVolumeToNext')}:{' '}
              <b className="num">{address
                ? `${fmtNum(futuresVol.intoThresholdUsdt, 0)} / ${fmtNum(FUTURES_VOLUME_POINTS_THRESHOLD_USDT, 0)} USDT`
                : '—'}</b></p>
            <div className="kv"><span className="k">{t('futuresCumulativeVolume')}</span>
              <span className="v num">{address ? `${fmtNum(futuresVol.cumulativeVolumeUsdt, 0)} USDT` : '—'}</span></div>
            <div className="kv"><span className="k">{t('futuresVolumePointsEarned')}</span>
              <span className="v num">{address ? `+${fmtNum(futuresVol.volumePoints, 0)} ${t('points')}` : '—'}</span></div>
            <p className="xs muted">{t('futuresVolumeLocalNote')}</p>
          </div>
          <div className="card">
            <h3>{t('socialClaim')}</h3>
            <p className="small muted">{t('followFirst')}{' '}
              <a href={OFFICIAL_LINKS.x} target="_blank" rel="noreferrer">@LuminaSoulsNFT</a></p>
            {!deployed && r.social.state === 1 && <div className="notice info">{t('claimPending')}: {r.social.handle}</div>}
            {!deployed && r.social.state === 2 && <div className="notice ok">✓ {t('claimApproved')}</div>}
            {!deployed && r.social.state === 3 && <div className="notice danger">{t('claimRejected')}</div>}
            <div className="row wrap">
              <input className="input grow" dir="ltr" placeholder="@handle" value={handle}
                onChange={(e) => setHandle(e.target.value)} aria-label={t('xHandle')} />
              <button className="btn violet" disabled={busy || !handle.trim()} onClick={() => run(t('socialClaim'), [[t('xHandle'), handle.trim()]], async () => {
                if (!isPlausibleHandle(handle)) throw new Error('INVALID_HANDLE');
                const clean = handle.trim().replace(/^@/, '');
                if (deployed) {
                  if (!address) { await connect(); return; }
                  const h = await submitSocialOnchain(clean); addTx(t('submitClaim'), h); toast(t('txSent'), 'ok');
                } else {
                  setDemo(demoSubmitSocial(demo, clean)); toast(t('claimPending'), 'ok');
                }
              })}>{t('submitClaim')}</button>
            </div>
          </div>
          <div className="card">
            <h3>{t('discordClaim')}</h3>
            <p className="small muted">{t('discordJoinFirst')}{' '}
              <a href={OFFICIAL_LINKS.discord} target="_blank" rel="noreferrer">{t('joinDiscord')} ↗</a></p>
            {!deployed && r.discord?.state === 1 && <div className="notice info">{t('claimPending')}: {r.discord.handle}</div>}
            {!deployed && r.discord?.state === 2 && <div className="notice ok">✓ {t('discordClaimApproved')}</div>}
            {!deployed && r.discord?.state === 3 && <div className="notice danger">{t('claimRejected')}</div>}
            <div className="row wrap">
              <input className="input grow" dir="ltr" placeholder="username / ID" value={discordId}
                onChange={(e) => setDiscordId(e.target.value)} aria-label={t('discordId')} />
              <button className="btn violet" disabled={busy || !discordId.trim()} onClick={() => run(t('discordClaim'), [[t('discordId'), discordId.trim()]], async () => {
                if (!isPlausibleDiscordId(discordId)) throw new Error('INVALID_HANDLE');
                const clean = discordId.trim().replace(/^@/, '');
                if (deployed) {
                  if (!address) { await connect(); return; }
                  const h = await submitDiscordOnchain(clean); addTx(t('submitDiscordClaim'), h); toast(t('txSent'), 'ok');
                } else {
                  setDemo(demoSubmitDiscord(demo, clean)); toast(t('claimPending'), 'ok');
                }
              })}>{t('submitDiscordClaim')}</button>
            </div>
          </div>
          <div className="card" id="sec-promo">
            <h3>{t('promoCode')}</h3>
            <div className="row wrap">
              <input className="input grow" dir="ltr" placeholder="LS-XXXX-XXXX-XXXX" maxLength={64} value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())} aria-label={t('enterCode')} />
              <button className="btn primary" disabled={busy || !code.trim()} onClick={() => run(t('promoCode'), [[t('promoCode'), code.trim()]], async () => {
                if (!isPlausiblePromoCode(code)) throw new Error('CODE_INVALID_ATTEMPT');
                const clean = normalizePromoCode(code);
                if (deployed) {
                  if (!address) { await connect(); return; }
                  const { hash, ok } = await tryRedeemCodeOnchain(clean);
                  addTx(`${t('promoCode')}: ${clean}`, hash);
                  void refreshOnchain(); void app.refreshModeration();
                  if (!ok) throw new Error('CODE_INVALID_ATTEMPT');
                  toast(t('txSent'), 'ok'); setCode('');
                } else {
                  try {
                    const res = demoRedeemCode(demo, clean); setDemo(res.state);
                    addTx(`${t('promoCode')}: +${res.points} (${t('demoBadge')})`);
                    toast(`+${res.points} ${t('points')}`, 'ok'); setCode('');
                  } catch {
                    setDemo(demoRecordInvalidCode(demo));
                    throw new Error('CODE_INVALID_ATTEMPT');
                  }
                }
              })}>{t('redeem')}</button>
            </div>
          </div>
        </div>
      </div>
      <div style={{ height: 16 }} />
      <ReferralCard />
      <div style={{ height: 16 }} />
      <BadgesGallery stats={{
        points: BigInt(Math.max(0, Math.floor(points))),
        streak,
        totalCheckIns: deployed ? (streak > 0 || checkedToday ? 1 : 0) : r.checkin.total,
        volumeRaw: deployed ? (chainVolume ?? 0n) : BigInt(r.volumeTusdc || '0'),
      }} />
      <div style={{ height: 16 }} />
      <div className="grid cols-2">
        <div className="card" id="sec-leaderboard">
          <h2>🏆 {t('lbTitle')}</h2>
          <p className="small muted">{t('lbTiersNote')}</p>
          <div className="kv"><span className="k">{t('lbSnapshot')}</span>
            <span className="v">{lbCfg.snapshotDate || t('lbSnapshotTba')}</span></div>
          {myLb && (
            <div className="notice info">
              {t('lbMyRank')}: <b className="num">#{myLb.rank}</b> {tierBadge(myLb.tier)}
              {' · '}{fmtNum(myLb.points, 0)} {t('points')}
              {' · '}{isEligible(myLb, lbCfg) ? `✓ ${t('lbEligible')}` : t('lbNotEligible')}
              {pointsToNext > 0 && <> · +{fmtNum(pointsToNext, 0)} {t('lbToNextTier')}</>}
            </div>
          )}
          {app.invalidCodeAttempts > 0 && (
            <p className="small muted">{t('codeAttempts')}: {app.invalidCodeAttempts}</p>
          )}
          <div className="row wrap" style={{ margin: '10px 0' }}>
            <input className="input grow mono" dir="ltr" maxLength={42} placeholder={t('lbSearch')}
              value={lbSearch} onChange={(e) => setLbSearch(e.target.value)} />
            <button className="btn sm" onClick={() => {
              if (deployed) void readLeaderboard(address).then(setChainLb).catch(() => undefined);
              void refreshOnchain();
            }}>{t('retry')}</button>
          </div>
          <div className="table-wrap lb-wrap"><table className="tbl lb-table">
            <thead><tr><th>{t('rank')}</th><th>{t('user')}</th><th>{t('points')}</th><th /></tr></thead>
            <tbody>
              {lbVisible.map((row) => (
                <tr key={row.address}
                  style={address && row.address.toLowerCase() === address.toLowerCase()
                    ? { color: 'var(--gold)', fontWeight: 800 } : undefined}>
                  <td className="num">{row.rank}</td>
                  <td className="mono">{shortAddr(row.address)}{row.demo ? ` · ${t('demoBadge')}` : ''}</td>
                  <td className="num" title={fmtNum(row.points, 0)}>{row.points >= 100000 ? fmtCompact(row.points) : fmtNum(row.points, 0)}</td>
                  <td>{tierBadge(row.tier)}</td>
                </tr>
              ))}
            </tbody></table></div>
          {lbShown < Math.min(150, leaderboard.length) && (
            <button className="btn sm" onClick={() => setLbShown(Math.min(150, lbShown + 50))}>{t('lbShowMore')}</button>
          )}
          {!deployed && <p className="xs muted">{t('demoDataNote')}</p>}
        </div>
        <div className="card">
          <h2>{t('pointsHistory')}</h2>
          {deployed || r.pointsLog.length === 0 ? <Empty text={t('noHistory')} /> : (
            <div className="list">
              {r.pointsLog.slice(0, 12).map((e) => (
                <div key={e.id} className="list-item">
                  <span className="grow small">{e.reason}<br /><span className="xs muted">{timeAgo(e.at, lang)}</span></span>
                  <b className="num success">+{e.amount}</b>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
      {tx.element}
    </>
  );
}
