import { useCallback, useEffect, useState } from 'react';
import { CHECKIN_SCHEDULE, OFFICIAL_LINKS, POINTS_PER_THRESHOLD, VOLUME_THRESHOLD_TUSDC, cycleDayOfStreak, pointsForCycleDay, utcDay } from '../config';
import { useApp } from '../state/AppContext';
import { useTxConfirm } from '../components/TxConfirm';
import { Empty, Progress, Stat, TestnetBadge, TokenIcon } from '../components/ui';
import {
  isPlausibleDiscordId, isPlausibleHandle, isPlausiblePromoCode, normalizePromoCode, safeHttpsUrl,
  sanitizeSymbol, sanitizeText,
} from '../lib/security';
import {
  rankEntries, isEligible, tierForRank, LB_CONFIG_KEY, DEFAULT_LB_CONFIG,
  type LeaderboardConfig,
} from '../lib/leaderboard';
import { readLeaderboard, tryRedeemCodeOnchain } from '../lib/onchain';
import { fmtCompact, fmtDate, fmtNum, fmtRaw, parseAmount, shortAddr } from '../lib/format';
import {
  cancelPresaleOnchain, checkInOnchain, claimPresaleOnchain, contributeOnchain, createPresaleOnchain, createTokenOnchain,
  finalizePresaleOnchain, readCheckin, readCreatedTokens, readCreationFee, readPoints, readPresales,
  refundPresaleOnchain, submitDiscordOnchain, submitSocialOnchain, waitForTx,
  type CreatedTokenRecord, type PresaleStatus, type PresaleView,
} from '../lib/onchain';
import type { Address } from 'viem';
import { BadgesGallery } from '../components/Badges';
import {
  FUTURES_VOLUME_POINTS_THRESHOLD_USDT, futuresVolumeProgress,
} from '../lib/futures';
import { fetchFuturesAccount } from '../lib/futuresOnchain';
import { ReferralCard } from '../components/Referral';

const statusKey = (s: PresaleStatus) =>
  s === 'live' ? 'statusLive' : s === 'upcoming' ? 'statusUpcoming' : s === 'finalized' ? 'statusFinalized'
    : s === 'cancelled' ? 'statusCancelled' : s === 'ended-ok' ? 'statusEnded' : 'statusFailed';

function PresaleCard({ p, onDone }: { p: PresaleView; onDone: () => void }) {
  const { t, address, connect, toast, errText, addTx, lang, refreshOnchain } = useApp();
  const [amt, setAmt] = useState('0.1');
  const [busy, setBusy] = useState(false);
  const st = p.status;
  const pct = p.hardCap > 0n ? Number(p.raised * 10000n / p.hardCap) / 100 : 0;
  const tx = useTxConfirm();
  const netFee = t('gasPaidInEth');
  const run = (title: string, rows: [string, string][], fn: () => Promise<void> | void) => {
    tx.confirm({ title, rows, platformFeeSoul: null, networkFee: netFee,
      action: async () => { setBusy(true); try { await fn(); } finally { setBusy(false); } } });
  };
  const contribute = () => run(`${t('contribute')}: ${p.symbol}`, [[t('contributeEth'), `${amt} ETH`]], async () => {
    const v = parseAmount(amt, 'ETH');
    if (!address) { await connect(); return; }
    const h = await contributeOnchain(p.id, v); addTx(`${t('contribute')}: ${p.symbol}`, h); toast(t('txSent'), 'ok'); void refreshOnchain(); onDone();
  });
  return (
    <div className="card">
      <div className="row">
        {safeHttpsUrl(p.logoUrl) ? <img onError={(e) => { e.currentTarget.style.display = 'none'; }} src={safeHttpsUrl(p.logoUrl)} alt="" width={40} height={40}
            style={{ borderRadius: '50%' }} referrerPolicy="no-referrer" loading="lazy" />
          : <TokenIcon sym={p.symbol} size={40} />}
        <span className="grow"><b>{p.name}</b> <span className="muted">({p.symbol})</span><br />
          <span className="xs muted">{p.description}</span></span>
        <span className={`badge ${st === 'live' ? 'live' : st === 'finalized' ? 'testnet' : st === 'ended-fail' || st === 'cancelled' ? 'locked' : 'warn'}`}>
          {t(statusKey(st))}
        </span>
      </div>
      <div style={{ height: 10 }} />
      <Progress pct={pct} />
      <div className="kv"><span className="k">{t('raised')}</span>
        <span className="v num">{fmtRaw(p.raised.toString(), 'ETH', 3)} / {fmtRaw(p.hardCap.toString(), 'ETH', 1)} ETH ({pct.toFixed(1)}%)</span></div>
      <div className="kv"><span className="k">{t('softCap')}</span><span className="v num">{fmtRaw(p.softCap.toString(), 'ETH', 1)} ETH</span></div>
      <div className="kv"><span className="k">{t('tokensPerEth')}</span><span className="v num">{fmtRaw(p.tokensPerEth.toString(), 'SOUL', 0)} {p.symbol}</span></div>
      <div className="kv"><span className="k">{t('txTo')}</span><span className="v mono">{shortAddr(p.token)}</span></div>
      <div className="kv"><span className="k">{st === 'upcoming' ? t('startsAt') : t('endsAt')}</span>
        <span className="v">{fmtDate(st === 'upcoming' ? p.startTime : p.endTime, lang)}</span></div>
      {p.myContribution > 0n && (
        <div className="kv"><span className="k">{t('myContribution')}</span>
          <span className="v num">{fmtRaw(p.myContribution.toString(), 'ETH', 4)} ETH</span></div>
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
          <button className="btn violet" disabled={busy} onClick={() => run(`${t('finalize')}: ${p.symbol}`, [[t('raised'), `${fmtRaw(p.raised.toString(), 'ETH', 4)} ETH`]], async () => {
            const h = await finalizePresaleOnchain(p.id); addTx(`${t('finalize')}: ${p.symbol}`, h); toast(t('txSent'), 'ok'); onDone();
          })}>{t('finalize')}</button>
        )}
        {st === 'finalized' && p.myContribution > 0n && (
          <button className="btn primary" disabled={busy} onClick={() => run(`${t('claim')}: ${p.symbol}`, [[t('myContribution'), `${fmtRaw(p.myContribution.toString(), 'ETH', 4)} ETH`]], async () => {
            const h = await claimPresaleOnchain(p.id); addTx(`${t('claim')}: ${p.symbol}`, h); toast(t('txSent'), 'ok'); void refreshOnchain(); onDone();
          })}>{t('claim')}</button>
        )}
        {(st === 'ended-fail' || st === 'cancelled') && p.myContribution > 0n && (
          <button className="btn danger" disabled={busy} onClick={() => run(`${t('refund')}: ${p.symbol}`, [[t('refund'), `${fmtRaw(p.myContribution.toString(), 'ETH', 4)} ETH`]], async () => {
            const h = await refundPresaleOnchain(p.id); addTx(`${t('refund')}: ${p.symbol}`, h); toast(t('txSent'), 'ok'); void refreshOnchain(); onDone();
          })}>{t('refund')}</button>
        )}
        {p.mine && st !== 'finalized' && st !== 'cancelled' && (
          <button className="btn sm danger" disabled={busy} onClick={() => run(`${t('cancelPresale')}: ${p.symbol}`, [[t('raised'), `${fmtRaw(p.raised.toString(), 'ETH', 4)} ETH`]], async () => {
            const h = await cancelPresaleOnchain(p.id); addTx(`${t('cancelPresale')}: ${p.symbol}`, h); toast(t('txSent'), 'ok'); onDone();
          })}>{t('cancelPresale')}</button>
        )}
      </div>
      {tx.element}
    </div>
  );
}

export function LaunchPage() {
  const { t, address, connect, toast, errText, addTx, refreshOnchain } = useApp();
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
  const [allPresales, setAllPresales] = useState<PresaleView[] | null>(null);
  const [createdTokens, setCreatedTokens] = useState<CreatedTokenRecord[] | null>(null);
  const [latestCreated, setLatestCreated] = useState<CreatedTokenRecord | null>(null);
  const [creationFee, setCreationFee] = useState<bigint | null>(null);
  const loadPresales = useCallback(() => {
    readPresales(address).then(setAllPresales).catch(() => setAllPresales([]));
  }, [address]);
  useEffect(() => { loadPresales(); }, [loadPresales]);
  const loadCreatedTokens = useCallback(() => {
    if (!address) { setCreatedTokens([]); setLatestCreated(null); return; }
    readCreatedTokens(address).then(setCreatedTokens).catch(() => setCreatedTokens([]));
  }, [address]);
  useEffect(() => { setLatestCreated(null); loadCreatedTokens(); }, [loadCreatedTokens]);
  useEffect(() => { readCreationFee().then(setCreationFee).catch(() => undefined); }, []);
  const presales = (allPresales ?? []).filter((p) => filter === 'all' || p.status === filter);
  const launchTokens = [...new Map((allPresales ?? []).map((p) => [p.token.toLowerCase(), p])).values()];
  const tx = useTxConfirm();
  const netFee = t('gasPaidInEth');
  const run = (title: string, rows: [string, string][], fn: () => Promise<void> | void) => {
    tx.confirm({ title, rows, platformFeeSoul: null, networkFee: netFee,
      action: async () => { setBusy(true); try { await fn(); } finally { setBusy(false); } } });
  };
  const createToken = () => run(`${t('createToken')}: ${tok.symbol}`, [[t('createToken'), tok.name], [t('creationFee'), `${creationFee !== null ? fmtRaw(creationFee.toString(), 'ETH', 3) : '…'} ETH`]], async () => {
    const supply = parseAmount(tok.supply, 'SOUL');
    const name = sanitizeText(tok.name, 64);
    const symbol = sanitizeSymbol(tok.symbol).toUpperCase();
    const desc = sanitizeText(tok.desc, 280);
    if (!name || !/^[A-Z0-9]{2,12}$/.test(symbol) || supply <= 0n) throw new Error('NO_TOKEN');
    if (tok.logo && !safeHttpsUrl(tok.logo)) throw new Error('INVALID_LOGO_URL');
    const logo = safeHttpsUrl(tok.logo);
    const metadataURI = `data:application/json;base64,${btoa(unescape(encodeURIComponent(
      JSON.stringify({ name, symbol, logoUrl: logo, description: desc }))))}`;
    if (!address) { await connect(); return; }
    const { hash: h, created } = await createTokenOnchain(name, symbol, supply, metadataURI);
    addTx(`${t('createToken')}: ${created.symbol}`, h); toast(t('txSent'), 'ok');
    setLatestCreated(created);
    setCreatedTokens((prev) => [created, ...(prev ?? []).filter((x) => x.token.toLowerCase() !== created.token.toLowerCase())]);
    void refreshOnchain();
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
    toast(t('txSent'), 'ok'); setTab('presales'); loadPresales();
  });
  const copyText = (v: string) => void navigator.clipboard?.writeText(v).then(() => toast(t('copied'), 'ok'));
  const useCreatedForPresale = (x: CreatedTokenRecord) => {
    setPre((prev) => ({ ...prev, symbol: x.token }));
    setTab('presale');
  };
  const createdTokenRow = (x: CreatedTokenRecord, latest = false) => (
    <div key={x.token} className="list-item" style={{ alignItems: 'flex-start' }}>
      <TokenIcon sym={x.symbol} />
      <span className="grow" style={{ minWidth: 0 }}>
        <b>{x.name}</b> <span className="muted">({x.symbol})</span>
        {latest && <span className="badge live" style={{ marginInlineStart: 8 }}>{t('createdTokenContract')}</span>}
        <br />
        <span className="xs muted mono" dir="ltr" style={{ overflowWrap: 'anywhere' }}>{x.token}</span>
        <br />
        <span className="xs muted num">{t('totalSupply')}: {fmtRaw(x.totalSupply.toString(), 'SOUL', 0)} {x.symbol}</span>
        <span className="row wrap" style={{ marginTop: 8 }}>
          <button className="btn sm" onClick={() => copyText(x.name)}>{t('copyName')}</button>
          <button className="btn sm" onClick={() => copyText(x.token)}>{t('copyContract')}</button>
          <button className="btn sm violet" onClick={() => useCreatedForPresale(x)}>{t('useForPresale')}</button>
        </span>
      </span>
    </div>
  );
  const field = (label: string, value: string, onChange: (v: string) => void, type = 'text') => (
    <label className="field"><span>{label}</span>
      <input className="input" type={type} dir={type === 'text' ? undefined : 'ltr'} value={value}
        onChange={(e) => onChange(e.target.value)} placeholder={label} /></label>
  );
  return (
    <>
      <div className="page-head">
        <div className="row wrap"><h1 style={{ margin: 0 }}>{t('launch')}</h1><TestnetBadge /></div>
        <p>{t('creationFee')}: <span className="num">{creationFee !== null ? fmtRaw(creationFee.toString(), 'ETH', 3) : '…'} ETH</span></p>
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
          {presales.length === 0 ? <Empty text={allPresales === null ? t('loading') : t('empty')} /> : (
            <div className="grid cols-2">{presales.map((p) => <PresaleCard key={p.id} p={p} onDone={loadPresales} />)}</div>
          )}
          <div style={{ height: 16 }} />
          <div className="card">
            <h2>{t('browseTokens')}</h2>
            <div className="list">
              {launchTokens.length === 0 ? <Empty text={allPresales === null ? t('loading') : t('empty')} />
                : launchTokens.map((x) => (
                <div key={x.token} className="list-item">
                  <TokenIcon sym={x.symbol} />
                  <span className="grow"><b>{x.name}</b> <span className="muted">({x.symbol})</span><br />
                    <span className="xs muted mono">{shortAddr(x.token)}</span></span>
                  <span className="num small">{t(statusKey(x.status))}</span>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
      {tab === 'token' && (
        <>
        <div className="card glow" style={{ maxWidth: 640, marginInline: 'auto' }}>
          <h2>{t('createToken')}</h2>
          <div className="grid cols-2">
            {field(t('tokenName'), tok.name, (v) => setTok({ ...tok, name: v }))}
            {field(t('tokenSymbol'), tok.symbol, (v) => setTok({ ...tok, symbol: v.toUpperCase().slice(0, 10) }))}
            {field(t('totalSupply'), tok.supply, (v) => setTok({ ...tok, supply: v.replace(/[^0-9.]/g, '') }))}
            {field(t('logoUrl'), tok.logo, (v) => setTok({ ...tok, logo: v }))}
          </div>
          {field(t('description'), tok.desc, (v) => setTok({ ...tok, desc: v }))}
          <p className="small muted">{t('creationFee')}: <span className="num">{creationFee !== null ? fmtRaw(creationFee.toString(), 'ETH', 3) : '…'} ETH</span></p>
          <button className="btn primary big block" disabled={busy} onClick={createToken}>{t('createToken')}</button>
          {latestCreated && (
            <>
              <div style={{ height: 16 }} />
              <h3>{t('createdTokenContract')}</h3>
              <div className="list">{createdTokenRow(latestCreated, true)}</div>
            </>
          )}
        </div>
        <div style={{ height: 16 }} />
        <div className="card" style={{ maxWidth: 640, marginInline: 'auto' }}>
          <h2>{t('creationHistory')}</h2>
          <div className="list">
            {createdTokens === null ? <Empty text={t('loading')} />
              : createdTokens.length === 0 ? <Empty text={t('noCreatedTokens')} />
                : createdTokens.map((x) => createdTokenRow(x))}
          </div>
        </div>
        </>
      )}
      {tab === 'presale' && (
        <div className="card glow" style={{ maxWidth: 760, marginInline: 'auto' }}>
          <h2>{t('createPresale')}</h2>
          <label className="field"><span>{t('tokenSymbol')} (0x…)</span>
            <input className="input mono" dir="ltr" placeholder="0x…" value={pre.symbol}
              onChange={(e) => setPre({ ...pre, symbol: e.target.value.trim() })} /></label>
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
        </div>
      )}
      <span hidden>{String(refreshOnchain)}</span>
      {tx.element}
    </>
  );
}

export function RewardsPage() {
  const app = useApp();
  const { t, address, connect, toast, errText, addTx, lang, onchainPoints, onchainBalances, refreshOnchain, go } = app;
  const tx = useTxConfirm();
  const [handle, setHandle] = useState('');
  const [discordId, setDiscordId] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [chainStreak, setChainStreak] = useState<{ streak: bigint; can: boolean } | null>(null);
  const [justCheckedDay, setJustCheckedDay] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  const [chainVolume, setChainVolume] = useState<bigint | null>(null);
  const points = Number(onchainPoints ?? 0n);
  const volume = chainVolume !== null ? Number(chainVolume) / 1e6 : 0;
  // Futures volume points come from the LuminaFutures contract and
  // are shown separately from the DEX points above.
  const [futuresAcct, setFuturesAcct] = useState<{ cumulativeVolume: number; volumePoints: number } | null>(null);
  useEffect(() => {
    if (!address) { setFuturesAcct(null); return; }
    fetchFuturesAccount(address).then(setFuturesAcct).catch(() => undefined);
  }, [address]);
  const futuresVol = futuresVolumeProgress(
    futuresAcct?.cumulativeVolume ?? 0, futuresAcct?.volumePoints ?? 0);
  const progress = ((volume % VOLUME_THRESHOLD_TUSDC) / VOLUME_THRESHOLD_TUSDC) * 100;
  const streak = chainStreak ? Number(chainStreak.streak) : 0;
  const today = utcDay(now);
  const checkedToday = justCheckedDay === today
    || (chainStreak ? !chainStreak.can : false);
  const cycleDay = cycleDayOfStreak(streak);
  const nextCheckinMs = Math.max(0, (today + 1) * 86400000 - now);
  const nextCheckinText = `${String(Math.floor(nextCheckinMs / 3600000)).padStart(2, '0')}:${String(Math.floor(nextCheckinMs / 60000) % 60).padStart(2, '0')}:${String(Math.floor(nextCheckinMs / 1000) % 60).padStart(2, '0')}`;
  const refreshCheckin = useCallback(async () => {
    if (!address) return;
    const v = await readCheckin(address).catch(() => null);
    if (v) setChainStreak({ streak: v.streak, can: v.canCheckInToday });
  }, [address]);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => { setJustCheckedDay(null); }, [address]);
  useEffect(() => {
    if (address) {
      void refreshCheckin();
      readPoints(address).then((v) => setChainVolume(v.volume)).catch(() => undefined);
    }
  }, [address, refreshCheckin]);
  const netFee = t('gasPaidInEth');
  const balancesLoaded = onchainBalances !== null;
  const ethConfirmedZero = !!address && balancesLoaded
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
    readLeaderboard(address).then(setChainLb).catch(() => undefined);
  }, [address]);
  const leaderboard = rankEntries(chainLb.map((x) => ({ ...x, checkIns: 1 })));
  const myLb = address
    ? (leaderboard.find((x) => x.address.toLowerCase() === address.toLowerCase())
      ?? (() => {
        const rank = leaderboard.filter((x) => x.points > points
          || (x.points === points && x.address.toLowerCase() < address.toLowerCase())).length + 1;
        return { address, points, checkIns: 1, rank, tier: tierForRank(rank) };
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
        <div className="row wrap"><h1 style={{ margin: 0 }}>{t('rewards')}</h1><TestnetBadge /></div>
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
                <span>{d}</span><b className="num">+{pointsForCycleDay(d, CHECKIN_SCHEDULE)}</b>
              </div>
            ))}
          </div>
          <div style={{ height: 12 }} />
          {!address ? (
            <button className="btn primary big block" onClick={() => go('settings')}>
              {t('connectWallet')}
            </button>
          ) : (
            <button className="btn primary big block" disabled={busy || checkedToday || !balancesLoaded || ethConfirmedZero} onClick={() => tx.confirm({
            title: t('dailyCheckin'), rows: [[t('points'), `+${pointsForCycleDay(cycleDayOfStreak(streak + 1), CHECKIN_SCHEDULE)}`]],
            platformFeeSoul: null, networkFee: t('gasPaidInEth'),
            closeOnSuccess: true,
            after: () => { setJustCheckedDay(utcDay()); void refreshCheckin(); },
            action: async () => {
            if (!address) { await connect(); throw new Error('NO_WALLET'); }
            const h = await checkInOnchain();
            await waitForTx(h);
            addTx(t('dailyCheckin'), h); toast(t('txSent'), 'ok'); void refreshOnchain(); return h;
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
          </div>
          <div className="card">
            <h3>{t('socialClaim')}</h3>
            <p className="small muted">{t('followFirst')}{' '}
              <a href={OFFICIAL_LINKS.x} target="_blank" rel="noreferrer">@LuminaSoulsNFT</a></p>
            <div className="row wrap">
              <input className="input grow" dir="ltr" placeholder="@handle" value={handle}
                onChange={(e) => setHandle(e.target.value)} aria-label={t('xHandle')} />
              <button className="btn violet" disabled={busy || !handle.trim()} onClick={() => run(t('socialClaim'), [[t('xHandle'), handle.trim()]], async () => {
                if (!isPlausibleHandle(handle)) throw new Error('INVALID_HANDLE');
                const clean = handle.trim().replace(/^@/, '');
                if (!address) { await connect(); return; }
                const h = await submitSocialOnchain(clean); addTx(t('submitClaim'), h); toast(t('txSent'), 'ok');
              })}>{t('submitClaim')}</button>
            </div>
          </div>
          <div className="card">
            <h3>{t('discordClaim')}</h3>
            <p className="small muted">{t('discordJoinFirst')}{' '}
              <a href={OFFICIAL_LINKS.discord} target="_blank" rel="noreferrer">{t('joinDiscord')} ↗</a></p>
            <div className="row wrap">
              <input className="input grow" dir="ltr" placeholder="username / ID" value={discordId}
                onChange={(e) => setDiscordId(e.target.value)} aria-label={t('discordId')} />
              <button className="btn violet" disabled={busy || !discordId.trim()} onClick={() => run(t('discordClaim'), [[t('discordId'), discordId.trim()]], async () => {
                if (!isPlausibleDiscordId(discordId)) throw new Error('INVALID_HANDLE');
                const clean = discordId.trim().replace(/^@/, '');
                if (!address) { await connect(); return; }
                const h = await submitDiscordOnchain(clean); addTx(t('submitDiscordClaim'), h); toast(t('txSent'), 'ok');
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
                if (!address) { await connect(); return; }
                const { hash, ok } = await tryRedeemCodeOnchain(clean);
                addTx(`${t('promoCode')}: ${clean}`, hash);
                void refreshOnchain(); void app.refreshModeration();
                if (!ok) throw new Error('CODE_INVALID_ATTEMPT');
                toast(t('txSent'), 'ok'); setCode('');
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
        totalCheckIns: streak > 0 || checkedToday ? 1 : 0,
        volumeRaw: chainVolume ?? 0n,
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
              void readLeaderboard(address).then(setChainLb).catch(() => undefined);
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
                  <td className="mono">{shortAddr(row.address)}</td>
                  <td className="num" title={fmtNum(row.points, 0)}>{row.points >= 100000 ? fmtCompact(row.points) : fmtNum(row.points, 0)}</td>
                  <td>{tierBadge(row.tier)}</td>
                </tr>
              ))}
            </tbody></table></div>
          {lbShown < Math.min(150, leaderboard.length) && (
            <button className="btn sm" onClick={() => setLbShown(Math.min(150, lbShown + 50))}>{t('lbShowMore')}</button>
          )}
        </div>
        <div className="card">
          <h2>{t('pointsHistory')}</h2>
          <Empty text={t('noHistory')} />
        </div>
      </div>
      {tx.element}
    </>
  );
}
