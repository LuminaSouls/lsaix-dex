import { useEffect, useMemo, useRef, useState } from 'react';
import { POOL_PAIRS, type TokenSymbol } from '../config';
import { useApp } from '../state/AppContext';
import { DemoBadge, Empty, GoogleG, Progress, Stat, TestnetBadge, TokenIcon, TokenPicker, useBalance } from '../components/ui';
import {
  DEMO_REWARDS_POOL_SOUL, STAKE_TIERS, demoAddLiquidity, demoClaimRewards, demoClaimStakingPoints,
  demoPendingPoints, demoPendingRewards, demoRemoveLiquidity, demoStake, demoTotalStaked,
  demoUnstake, demoValueTusdc,
} from '../lib/demo';
import { fmtDate, fmtNum, fmtRaw, fmtUsdCompact, parseAmount } from '../lib/format';
import { useTxConfirm } from '../components/TxConfirm';
import { addLiquidityOnchain, claimStakingPointsOnchain, claimStakingRewardsOnchain, readLpBalance, readPool, removeLiquidityOnchain, stakeOnchain, unstakeOnchain } from '../lib/onchain';

export function PoolsPage() {
  const { t, demo, setDemo, deployed, address, connect, toast, errText, addTx, refreshOnchain, onchainPools, onchainBalances, go } = useApp();
  const tx = useTxConfirm();
  const netFee = deployed ? t('gasPaidInEth') : '~0.0003 Sepolia ETH';
  const [a, setA] = useState<TokenSymbol>('SOUL');
  const [b, setB] = useState<TokenSymbol>('tUSDC');
  const [amtA, setAmtA] = useState('1');
  const [amtB, setAmtB] = useState('3000');
  const [picker, setPicker] = useState<'a' | 'b' | null>(null);
  const [busy, setBusy] = useState(false);
  const [removePct, setRemovePct] = useState<Record<string, number>>({});
  const balA = useBalance(a), balB = useBalance(b);
  const ethBal = useBalance('ETH');
  const balancesLoaded = !deployed || onchainBalances !== null;
  const amtARaw = parseAmount(amtA, a), amtBRaw = parseAmount(amtB, b);
  const liquidityInsufficient = deployed && balancesLoaded && (
    amtARaw > balA || amtBRaw > balB || ethBal === 0n
    || (a === 'ETH' && amtARaw >= balA) || (b === 'ETH' && amtBRaw >= balB));
  // Live mode must render chain pools/LP, never the demo simulator state
  // (demo lpMine stays 0, which hid real liquidity positions).
  const pools = deployed
    ? (onchainPools ?? []).map((p) => ({
        a: p.a, b: p.b, reserveA: p.reserveA.toString(), reserveB: p.reserveB.toString(),
        lpTotal: p.lpTotal.toString(), lpMine: p.lpMine.toString(), feesUsd: 0, volumeUsd24h: 0,
      }))
    : demo.pools;
  const pool = pools.find((p) => (p.a === a && p.b === b) || (p.a === b && p.b === a));

  const formRef = useRef<HTMLDivElement>(null);
  const amtARef = useRef<HTMLInputElement>(null);
  const quoteOther = (fromA: boolean, v: string, pa: TokenSymbol, pb: TokenSymbol,
    reserveA: string, reserveB: string) => {
    const rA = BigInt(reserveA), rB = BigInt(reserveB);
    if (rA <= 0n || rB <= 0n) return;
    if (fromA) {
      const inA = parseAmount(v, pa);
      if (inA > 0n) setAmtB(fmtRaw((inA * rB) / rA, pb, 8).replace(/,/g, ''));
    } else {
      const inB = parseAmount(v, pb);
      if (inB > 0n) setAmtA(fmtRaw((inB * rA) / rB, pa, 8).replace(/,/g, ''));
    }
  };
  const onAmtA = (v: string) => {
    setAmtA(v);
    if (pool) {
      const fwd = pool.a === a;
      quoteOther(true, v, a, b, fwd ? pool.reserveA : pool.reserveB, fwd ? pool.reserveB : pool.reserveA);
    }
  };
  const onAmtB = (v: string) => {
    setAmtB(v);
    if (pool) {
      const fwd = pool.a === a;
      quoteOther(false, v, a, b, fwd ? pool.reserveA : pool.reserveB, fwd ? pool.reserveB : pool.reserveA);
    }
  };
  // Card "Add liquidity": select that pair, prefill the proportional
  // second amount, and scroll the add form into view + focus it.
  const selectPool = (p: { a: TokenSymbol; b: TokenSymbol; reserveA: string; reserveB: string }) => {
    setA(p.a); setB(p.b);
    quoteOther(true, amtA, p.a, p.b, p.reserveA, p.reserveB);
    requestAnimationFrame(() => {
      formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      amtARef.current?.focus({ preventScroll: true });
    });
  };
  const add = async () => {
    setBusy(true);
    try {
      const x = parseAmount(amtA, a), y = parseAmount(amtB, b);
      if (x <= 0n || y <= 0n) throw new Error('INSUFFICIENT');
      if (deployed) {
        if (!address) { await connect(); return; }
        const hash = await addLiquidityOnchain(a, b, x, y);
        addTx(`${t('addLiquidity')}: ${a}/${b}`, hash); toast(t('txSent'), 'ok'); void refreshOnchain(); return hash;
      } else {
        setDemo(demoAddLiquidity(demo, a, b, x, y));
        addTx(`${t('addLiquidity')}: ${amtA} ${a} + ${amtB} ${b} (${t('demoBadge')})`);
        toast(t('success'), 'ok');
      }
    } finally { setBusy(false); }
  };
  const remove = async (pa: TokenSymbol, pb: TokenSymbol) => {
    const pct = removePct[`${pa}/${pb}`] ?? 50;
    setBusy(true);
    try {
      if (deployed) {
        if (!address) { await connect(); return; }
        const info = await readPool(pa, pb);
        if (!info) throw new Error('NO_LP');
        const lp = await readLpBalance(info.pair, address);
        const burn = (lp * BigInt(Math.round(pct * 100))) / 10000n;
        if (burn <= 0n) throw new Error('NO_LP');
        const hash = await removeLiquidityOnchain(pa, pb, burn);
        addTx(`${t('removeLiquidity')}: ${pa}/${pb} ${pct}%`, hash);
        toast(t('txSent'), 'ok'); void refreshOnchain();
        return hash;
      }
      const res = demoRemoveLiquidity(demo, pa, pb, pct);
      setDemo(res.state);
      addTx(`${t('removeLiquidity')}: ${pa}/${pb} ${pct}% (${t('demoBadge')})`);
      toast(`${t('success')}: ${fmtRaw(res.outA, pa, 6)} ${pa} + ${fmtRaw(res.outB, pb, 6)} ${pb}`, 'ok');
    } finally { setBusy(false); }
  };
  const myPools = pools.filter((p) => BigInt(p.lpMine) > 0n);
  const sorted = [...pools].sort((x, y) => y.volumeUsd24h - x.volumeUsd24h);
  return (
    <>
      <div className="page-head">
        <div className="row wrap"><h1 style={{ margin: 0 }}>{t('pools')}</h1><TestnetBadge /><DemoBadge /></div>
        <p>{t('demoDataNote')}</p>
      </div>
      <div className="trade-layout">
        <div className="card">
          {deployed && sorted.length === 0 && (
            <Empty text={onchainPools === null ? t('loading') : t('noPositions')} />
          )}
          <div className="grid cols-2 pool-grid">
            {sorted.map((p) => {
              const tvl = Number(demoValueTusdc(demo, p.a, BigInt(p.reserveA)) + demoValueTusdc(demo, p.b, BigInt(p.reserveB))) / 1e6;
              const share = BigInt(p.lpTotal) > 0n ? Number(BigInt(p.lpMine) * 10000n / BigInt(p.lpTotal)) / 100 : 0;
              const apr = tvl > 0 ? (p.feesUsd * 365 / tvl) * 100 : 0;
              return (
                <div key={`${p.a}/${p.b}`} className="pool-card">
                  <div className="row between">
                    <span className="row" style={{ gap: 0 }}>
                      <TokenIcon sym={p.a} size={36} />
                      <span style={{ marginInlineStart: -12 }}><TokenIcon sym={p.b} size={36} /></span>
                      <b style={{ marginInlineStart: 10, fontSize: 17 }}>{p.a}/{p.b}</b>
                    </span>
                    <span className="badge testnet">Sepolia</span>
                  </div>
                  <div className="pool-stats">
                    <div><span className="k">TVL</span><b className="num">{deployed ? '—' : fmtUsdCompact(tvl)}</b></div>
                    <div><span className="k">{t('apr')}</span><b className="num">{deployed ? '—' : `${apr.toFixed(1)}%`}</b></div>
                    <div><span className="k">{t('statsVolume')} 24h</span><b className="num">{deployed ? '—' : fmtUsdCompact(p.volumeUsd24h)}</b></div>
                  </div>
                  <div className="kv"><span className="k">{t('reserves')}</span>
                    <span className="v num">{fmtRaw(p.reserveA, p.a, 4)} {p.a} / {fmtRaw(p.reserveB, p.b, 4)} {p.b}</span></div>
                  <div className="kv"><span className="k">{t('yourShare')}</span>
                    <span className="v num">{BigInt(p.lpMine) > 0n ? `${share.toFixed(4)}% · ${fmtRaw(p.lpMine, 'SOUL', 8)} LP` : '—'}</span></div>
                  <button className="btn primary block" onClick={() => selectPool(p)}>
                    {t('addLiquidity')}
                  </button>
                </div>
              );
            })}
          </div>
          <div style={{ height: 16 }} />
          <h3>{t('myPositions')}</h3>
          {myPools.length === 0 ? <Empty text={deployed && onchainPools === null ? t('loading') : t('noPositions')} /> : (
            <div className="list">
              {myPools.map((p) => {
                const key = `${p.a}/${p.b}`, pct = removePct[key] ?? 50;
                const share = Number(BigInt(p.lpMine) * 10000n / BigInt(p.lpTotal)) / 100;
                return (
                  <div key={key} className="list-item" style={{ flexWrap: 'wrap' }}>
                    <TokenIcon sym={p.a} size={26} /><TokenIcon sym={p.b} size={26} />
                    <span className="grow"><b>{key}</b><br />
                      <span className="xs muted">{t('yourShare')}: <span className="num">{share.toFixed(4)}%</span> · {t('lpTokens')}: <span className="num">{fmtRaw(p.lpMine, 'SOUL', 8)}</span></span></span>
                    <span className="row wrap">
                      {[25, 50, 75, 100].map((v) => (
                        <button key={v} className={`chip${pct === v ? ' active' : ''}`}
                          onClick={() => setRemovePct((s) => ({ ...s, [key]: v }))}>{v}%</button>
                      ))}
                      <button className="btn sm danger" disabled={busy} onClick={() => tx.confirm({ title: `${t('removeLiquidity')}: ${p.a}/${p.b}`, rows: [[t('removePct'), `${pct}%`]], platformFeeSoul: null, networkFee: netFee, action: () => remove(p.a, p.b) })}>{t('removeLiquidity')}</button>
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
        <div className="card glow" ref={formRef} id="add-liquidity-form" style={{ scrollMarginTop: 90 }}>
          <h2>{pool ? `${t('addLiquidity')}: ${a}/${b}` : t('createPool')}</h2>
          <label className="field"><span>{t('amountA')} · {t('balance')}: <span className="num">{fmtRaw(balA, a, 6)}</span></span>
            <div className="row">
              <input ref={amtARef} className="input grow" dir="ltr" inputMode="decimal" value={amtA} placeholder="0.0" aria-label={t('amountA')}
                onChange={(e) => onAmtA(e.target.value.replace(/[^0-9.]/g, ''))} />
              <button className="token-btn" onClick={() => setPicker('a')}><TokenIcon sym={a} size={26} />{a} ▾</button>
            </div></label>
          <label className="field"><span>{t('amountB')} · {t('balance')}: <span className="num">{fmtRaw(balB, b, 6)}</span></span>
            <div className="row">
              <input className="input grow" dir="ltr" inputMode="decimal" value={amtB} placeholder="0.0" aria-label={t('amountB')}
                onChange={(e) => onAmtB(e.target.value.replace(/[^0-9.]/g, ''))} />
              <button className="token-btn" onClick={() => setPicker('b')}><TokenIcon sym={b} size={26} />{b} ▾</button>
            </div></label>
          {pool && (
            <div>
              <div className="kv"><span className="k">{t('reserves')}</span>
                <span className="v num">{fmtRaw(pool.reserveA, pool.a, 4)} {pool.a} / {fmtRaw(pool.reserveB, pool.b, 4)} {pool.b}</span></div>
              <div className="kv"><span className="k">{t('yourShare')}</span>
                <span className="v num">{BigInt(pool.lpTotal) > 0n ? (Number(BigInt(pool.lpMine) * 10000n / BigInt(pool.lpTotal)) / 100).toFixed(2) : '0'}%</span></div>
            </div>
          )}
          <div className="row wrap" style={{ margin: '12px 0' }}>
            {POOL_PAIRS.slice(0, 4).map(([x, y]) => (
              <button key={`${x}/${y}`} className="chip" onClick={() => { setA(x); setB(y); }}>{x}/{y}</button>
            ))}
          </div>
          {deployed && !address ? (
            <button className="btn primary big block" onClick={() => go('settings')}>
              <GoogleG /> {t('googleSignIn')}
            </button>
          ) : (
            <button className="btn primary big block"
              disabled={busy || !balancesLoaded || amtARaw <= 0n || amtBRaw <= 0n || liquidityInsufficient}
              onClick={() => tx.confirm({ title: `${t('addLiquidity')}: ${a}/${b}`, rows: [[a, amtA], [b, amtB]], platformFeeSoul: null, networkFee: netFee, total: `${amtA} ${a} + ${amtB} ${b}`, action: add })}>
              {!balancesLoaded ? t('loading')
                : amtARaw <= 0n || amtBRaw <= 0n ? t('enterAmount')
                  : liquidityInsufficient ? t('insufficient')
                    : pool ? t('addLiquidity') : t('createPool')}
            </button>
          )}
        </div>
      </div>
      <TokenPicker open={picker !== null} exclude={picker === 'a' ? b : a} onClose={() => setPicker(null)}
        onPick={(s) => { if (picker === 'a') setA(s); else setB(s); }} />
      {tx.element}
    </>
  );
}

export function StakePage() {
  const { t, demo, setDemo, deployed, address, connect, toast, errText, addTx, lang, refreshOnchain, onchainStaking } = useApp();
  const tx = useTxConfirm();
  const netFee = deployed ? t('gasPaidInEth') : '~0.0003 Sepolia ETH';
  const [tier, setTier] = useState(2);
  const [amount, setAmount] = useState('10');
  const [busy, setBusy] = useState(false);
  const soulBal = useBalance('SOUL');
  // Live mode: positions come from LuminaStaking.getPosition, not demo state.
  const active = deployed
    ? (onchainStaking?.positions ?? []).filter((p) => p.active).map((p) => ({
        id: p.id, amount: p.amount.toString(), tier: p.tier, aprBps: p.aprBps,
        startTime: p.startTime, unlockTime: p.unlockTime, active: true,
        pendingRewards: p.pendingRewards, pendingPoints: p.pendingPoints,
      }))
    : demo.rewards.positions.filter((p) => p.active).map((p) => ({
        ...p, pendingRewards: demoPendingRewards(p), pendingPoints: BigInt(demoPendingPoints(p)),
      }));
  const demoTotal = useMemo(() => demoTotalStaked(demo), [demo]);
  const totalStaked = deployed ? (onchainStaking?.totalStaked ?? 0n) : demoTotal;
  const [, setTick] = useState(0);
  useEffect(() => { const iv = setInterval(() => setTick((x) => x + 1), 30000); return () => clearInterval(iv); }, []);
  const myStaked = active.reduce((a, x) => a + BigInt(x.amount), 0n);
  const myPending = active.reduce((a, x) => a + x.pendingRewards, 0n);
  const myPendingPts = active.reduce((a, x) => a + x.pendingPoints, 0n);
  const tiers = deployed && onchainStaking?.tiers.length
    ? onchainStaking.tiers
    : STAKE_TIERS.map((x) => ({ ...x, aprBps: demo.rewards.tierAprBps[x.tier] ?? x.aprBps }));
  const bestTier = tiers.reduce((b, x) => (x.aprBps > b.aprBps ? x : b), tiers[0]!);
  const selTier = tiers.find((x) => x.tier === tier) ?? tiers[0]!;
  const amtWei = parseAmount(amount, 'SOUL');
  const estYearly = amtWei * BigInt(selTier.aprBps) / 10000n;
  const setPct = (pct: number) => setAmount(fmtRaw(soulBal * BigInt(pct) / 100n, 'SOUL', 18).replace(/,/g, ''));
  const countdown = (ms: number) => { const d = Math.floor(ms / 86400000), h = Math.floor(ms % 86400000 / 3600000), m = Math.floor(ms % 3600000 / 60000); return d > 0 ? `${d}d ${h}h` : h > 0 ? `${h}h ${m}m` : `${m}m`; };
  const run = async <T,>(fn: () => Promise<T> | T): Promise<T> => {
    setBusy(true);
    try { return await fn(); } finally { setBusy(false); }
  };
  const doStake = () => tx.confirm({
    title: t('stakeNow'),
    rows: [[t('stakeAmount'), `${amount} SOUL`]],
    platformFeeSoul: null, networkFee: netFee, total: `${amount} SOUL`,
    action: () => run(async () => {
    const amt = parseAmount(amount, 'SOUL');
    if (amt <= 0n) throw new Error('INSUFFICIENT');
    if (deployed) {
      if (!address) { await connect(); return; }
      const hash = await stakeOnchain(amt, tier);
      addTx(`${t('stake')}: ${amount} SOUL`, hash); toast(t('txSent'), 'ok'); return hash;
    } else {
      setDemo(demoStake(demo, amt, tier));
      addTx(`${t('stake')}: ${amount} SOUL (${t('demoBadge')})`);
      toast(t('success'), 'ok');
    }
  }) });
  return (
    <>
      <div className="page-head">
        <div className="row wrap"><h1 style={{ margin: 0 }}>♛ {t('stake')}</h1><TestnetBadge /><DemoBadge /></div>
        <p>{t('earlyPenalty')}</p>
      </div>
      <div className="card stake-hero" style={{ marginBottom: 16 }}>
        <div className="row between wrap">
          <div>
            <span className="muted small">{t('myStakedTotal')}</span>
            <div className="stake-hero-total num">{`${fmtRaw(myStaked, 'SOUL', 6)} SOUL`}</div>
          </div>
          <span className="badge testnet">{active.length} {t('myStakes')}</span>
        </div>
        <div className="stake-tiles">
          <div className="stake-tile"><span className="k">{t('pendingRewards')}</span><span className="v num">{`${fmtRaw(myPending, 'SOUL', 8)} SOUL`}</span></div>
          <div className="stake-tile"><span className="k">{t('pendingPoints')}</span><span className="v num">{`${myPendingPts.toString()} ${t('points')}`}</span></div>
          <div className="stake-tile"><span className="k">{t('totalStaked')}</span><span className="v num">{`${fmtRaw(totalStaked, 'SOUL', 4)} SOUL`}</span></div>
          <div className="stake-tile"><span className="k">{t('rewardsPool')}</span><span className="v num">{deployed ? `${fmtRaw(onchainStaking?.rewardsPool ?? 0n, 'SOUL', 2)} SOUL` : `${fmtNum(DEMO_REWARDS_POOL_SOUL, 0)} SOUL`}</span></div>
        </div>
      </div>
      <h2>{t('choosePlan')}</h2>
      <div className="stake-plans">
        {tiers.map((x) => (
          <button key={x.tier} className={`card stake-plan${tier === x.tier ? ' selected' : ''}`}
            style={{ color: 'inherit' }} onClick={() => setTier(x.tier)} aria-pressed={tier === x.tier}>
            {x.tier === bestTier.tier && <span className="stake-best">{t('bestPlan')}</span>}
            <div className="plan-name">{x.days === 0 ? `🔓 ${t('flexible')}` : `🔒 ${x.days} ${t('days')}`}</div>
            <div className="apr num">{(x.aprBps / 100).toFixed(0)}%</div>
            <div className="small muted">{t('apr')}</div>
            <span className="stake-mult">{t('pointsMultiplier')} <b className="num">×{(x.multiplierBps / 10000).toFixed(1)}</b></span>
            {tier === x.tier && <div style={{ color: 'var(--success)', fontWeight: 900, marginTop: 6 }}>✓</div>}
          </button>
        ))}
      </div>
      <div className="card glow" style={{ marginBottom: 16 }}>
        <label className="field"><span>{t('stakeAmount')} (SOUL) · {t('availableBalance')}: <span className="num">{fmtRaw(soulBal, 'SOUL', 4)} SOUL</span></span>
          <input className="input" dir="ltr" inputMode="decimal" value={amount} placeholder="0.0" aria-label={t('stakeAmount')}
            onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ''))} /></label>
        <div className="row wrap" style={{ marginBottom: 12 }}>
          {[25, 50, 75].map((pct) => <button key={pct} className="chip" onClick={() => setPct(pct)}>{pct}%</button>)}
          <button className="chip" onClick={() => setPct(100)}>{t('max')}</button>
        </div>
        <div className="kv"><span className="k">{t('lockPeriod')}</span>
          <span className="v num">{selTier.days === 0 ? t('flexible') : `${selTier.days} ${t('days')}`} · {(selTier.aprBps / 100).toFixed(0)}% APR · ×{(selTier.multiplierBps / 10000).toFixed(1)}</span></div>
        <div className="kv"><span className="k">{t('estYearlyRewards')}</span>
          <span className="v num" style={{ color: 'var(--gold)' }}>≈ {fmtRaw(estYearly, 'SOUL', 4)} SOUL</span></div>
        <div style={{ height: 10 }} />
        <button className="btn primary big block" disabled={busy || amtWei <= 0n || amtWei > soulBal} onClick={doStake}>{t('stakeNow')}</button>
      </div>
      <div className="card">
        <h2>{t('myStakes')}</h2>
        {active.length === 0 ? <Empty text={deployed && onchainStaking === null ? t('loading') : t('noStakes')} /> : (
          <div className="grid cols-2">
            {active.map((p) => {
              const meta = STAKE_TIERS[p.tier]!;
              const unlocked = Date.now() >= p.unlockTime;
              const pct = meta.days === 0 ? 100 : Math.min(100, ((Date.now() - p.startTime) / (meta.days * 86400000)) * 100);
              return (
                <div key={p.id} className="card stake-pos">
                  <div className="row between wrap">
                    <span className="stake-pos-amt num">{fmtRaw(p.amount, 'SOUL', 4)} SOUL</span>
                    <span className={`badge ${unlocked ? 'live' : 'demo'}`}>
                      {meta.days === 0 ? t('flexible') : `${meta.days} ${t('days')}`} · {(p.aprBps / 100).toFixed(0)}%
                    </span>
                  </div>
                  <div style={{ height: 8 }} /><Progress pct={pct} />
                  <div className="kv"><span className="k">{t('unlocksAt')}</span>
                    <span className="v">{meta.days === 0 || unlocked ? t('unlocked') : `${fmtDate(p.unlockTime, lang)} (${countdown(p.unlockTime - Date.now())})`}</span></div>
                  <div className="stake-tiles" style={{ gridTemplateColumns: 'repeat(2, minmax(0,1fr))', marginTop: 8 }}>
                    <div className="stake-tile"><span className="k">{t('pendingRewards')}</span><span className="v num">{fmtRaw(p.pendingRewards, 'SOUL', 8)} SOUL</span></div>
                    <div className="stake-tile"><span className="k">{t('pendingPoints')}</span><span className="v num">{p.pendingPoints.toString()} {t('points')}</span></div>
                  </div>
                  {!unlocked && meta.days > 0 && <p className="xs" style={{ color: 'var(--warn)' }}>{t('earlyPenalty')}</p>}
                  <div className="row wrap" style={{ marginTop: 8 }}>
                    <button className="btn sm" disabled={busy} onClick={() => tx.confirm({ title: t('claimRewards'), rows: [[t('pendingRewards'), `${fmtRaw(p.pendingRewards, 'SOUL', 8)} SOUL`]], platformFeeSoul: null, networkFee: netFee, action: () => run(async () => {
                      if (deployed) { const h = await claimStakingRewardsOnchain(p.id); addTx(t('claimRewards'), h); toast(t('txSent'), 'ok'); return h; }
                      else { setDemo(demoClaimRewards(demo, p.id)); addTx(`${t('claimRewards')} (${t('demoBadge')})`); toast(t('success'), 'ok'); }
                    }) })}>{t('claimRewards')}</button>
                    <button className="btn sm" disabled={busy} onClick={() => tx.confirm({ title: t('claimPoints'), rows: [[t('pendingPoints'), `${p.pendingPoints.toString()} ${t('points')}`]], platformFeeSoul: null, networkFee: netFee, action: () => run(async () => {
                      if (deployed) { const h = await claimStakingPointsOnchain(p.id); addTx(t('claimPoints'), h); toast(t('txSent'), 'ok'); return h; }
                      setDemo(demoClaimStakingPoints(demo, p.id)); toast(t('success'), 'ok');
                    }) })}>{t('claimPoints')}</button>
                    <button className="btn sm danger" disabled={busy} onClick={() => tx.confirm({ title: t('unstake'), rows: [[t('stakeAmount'), `${fmtRaw(p.amount, 'SOUL', 4)} SOUL`]], platformFeeSoul: null, networkFee: netFee, action: () => run(async () => {
                      if (deployed) { const h = await unstakeOnchain(p.id, !unlocked); addTx(t('unstake'), h); toast(t('txSent'), 'ok'); return h; }
                      else {
                        const res = demoUnstake(demo, p.id); setDemo(res.state);
                        addTx(`${t('unstake')}: ${fmtRaw(res.received, 'SOUL', 4)} SOUL (${t('demoBadge')})`);
                        toast(`${t('success')}: ${fmtRaw(res.received, 'SOUL', 4)} SOUL`, 'ok');
                      }
                    }) })}>{t('unstake')}</button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
      {tx.element}
    </>
  );
}
