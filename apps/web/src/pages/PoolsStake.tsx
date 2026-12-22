import { useMemo, useState } from 'react';
import { POOL_PAIRS, type TokenSymbol } from '../config';
import { useApp } from '../state/AppContext';
import { DemoBadge, Empty, Progress, Stat, TestnetBadge, TokenIcon, TokenPicker, useBalance } from '../components/ui';
import {
  DEMO_REWARDS_POOL_SOUL, STAKE_TIERS, demoAddLiquidity, demoClaimRewards, demoClaimStakingPoints,
  demoPendingPoints, demoPendingRewards, demoRemoveLiquidity, demoStake, demoTotalStaked,
  demoUnstake, demoValueTusdc, findPool,
} from '../lib/demo';
import { fmtDate, fmtNum, fmtRaw, fmtUsd, parseAmount } from '../lib/format';
import { useTxConfirm } from '../components/TxConfirm';
import { addLiquidityOnchain, claimStakingRewardsOnchain, readLpBalance, readPool, removeLiquidityOnchain, stakeOnchain, unstakeOnchain } from '../lib/onchain';

export function PoolsPage() {
  const { t, demo, setDemo, deployed, address, connect, toast, errText, addTx, refreshOnchain } = useApp();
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
  const pool = findPool(demo, a, b);

  const onAmtA = (v: string) => {
    setAmtA(v);
    if (pool && BigInt(pool.reserveA) > 0n) {
      const fwd = pool.a === a;
      const rA = BigInt(fwd ? pool.reserveA : pool.reserveB), rB = BigInt(fwd ? pool.reserveB : pool.reserveA);
      const inA = parseAmount(v, a);
      if (inA > 0n && rA > 0n) setAmtB(fmtRaw((inA * rB) / rA, b, 8).replace(/,/g, ''));
    }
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
  const myPools = demo.pools.filter((p) => BigInt(p.lpMine) > 0n);
  const sorted = [...demo.pools].sort((x, y) => y.volumeUsd24h - x.volumeUsd24h);
  return (
    <>
      <div className="page-head">
        <div className="row wrap"><h1 style={{ margin: 0 }}>{t('pools')}</h1><TestnetBadge /><DemoBadge /></div>
        <p>{t('demoDataNote')}</p>
      </div>
      <div className="trade-layout">
        <div className="card">
          <h2>{t('pools')}</h2>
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
                    <div><span className="k">TVL</span><b className="num">{fmtUsd(tvl)}</b></div>
                    <div><span className="k">{t('apr')}</span><b className="num">{apr.toFixed(1)}%</b></div>
                    <div><span className="k">{t('statsVolume')} 24h</span><b className="num">{fmtUsd(p.volumeUsd24h)}</b></div>
                  </div>
                  <div className="kv"><span className="k">{t('yourShare')}</span>
                    <span className="v num">{share > 0 ? `${share.toFixed(2)}%` : '—'}</span></div>
                  <button className="btn primary block" onClick={() => { setA(p.a); setB(p.b); }}>
                    {t('addLiquidity')}
                  </button>
                </div>
              );
            })}
          </div>
          <div style={{ height: 16 }} />
          <h3>{t('myPositions')}</h3>
          {myPools.length === 0 ? <Empty text={t('noPositions')} /> : (
            <div className="list">
              {myPools.map((p) => {
                const key = `${p.a}/${p.b}`, pct = removePct[key] ?? 50;
                const share = Number(BigInt(p.lpMine) * 10000n / BigInt(p.lpTotal)) / 100;
                return (
                  <div key={key} className="list-item" style={{ flexWrap: 'wrap' }}>
                    <TokenIcon sym={p.a} size={26} /><TokenIcon sym={p.b} size={26} />
                    <span className="grow"><b>{key}</b><br />
                      <span className="xs muted">{t('yourShare')}: <span className="num">{share.toFixed(2)}%</span> · {t('lpTokens')}: <span className="num">{fmtRaw(p.lpMine, 'SOUL', 6)}</span></span></span>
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
        <div className="card glow">
          <h2>{pool ? t('addLiquidity') : t('createPool')}</h2>
          <label className="field"><span>{t('amountA')} · {t('balance')}: <span className="num">{fmtRaw(balA, a, 6)}</span></span>
            <div className="row">
              <input className="input grow" dir="ltr" inputMode="decimal" value={amtA}
                onChange={(e) => onAmtA(e.target.value.replace(/[^0-9.]/g, ''))} />
              <button className="token-btn" onClick={() => setPicker('a')}><TokenIcon sym={a} size={26} />{a} ▾</button>
            </div></label>
          <label className="field"><span>{t('amountB')} · {t('balance')}: <span className="num">{fmtRaw(balB, b, 6)}</span></span>
            <div className="row">
              <input className="input grow" dir="ltr" inputMode="decimal" value={amtB}
                onChange={(e) => setAmtB(e.target.value.replace(/[^0-9.]/g, ''))} />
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
          <button className="btn primary big block" disabled={busy} onClick={() => tx.confirm({ title: `${t('addLiquidity')}: ${a}/${b}`, rows: [[a, amtA], [b, amtB]], platformFeeSoul: null, networkFee: netFee, total: `${amtA} ${a} + ${amtB} ${b}`, action: add })}>
            {pool ? t('addLiquidity') : t('createPool')}
          </button>
        </div>
      </div>
      <TokenPicker open={picker !== null} exclude={picker === 'a' ? b : a} onClose={() => setPicker(null)}
        onPick={(s) => { if (picker === 'a') setA(s); else setB(s); }} />
      {tx.element}
    </>
  );
}

export function StakePage() {
  const { t, demo, setDemo, deployed, address, connect, toast, errText, addTx, lang, refreshOnchain } = useApp();
  const tx = useTxConfirm();
  const netFee = deployed ? t('gasPaidInEth') : '~0.0003 Sepolia ETH';
  const [tier, setTier] = useState(2);
  const [amount, setAmount] = useState('10');
  const [busy, setBusy] = useState(false);
  const soulBal = useBalance('SOUL');
  const active = demo.rewards.positions.filter((p) => p.active);
  const totalStaked = useMemo(() => demoTotalStaked(demo), [demo]);
  const run = async (fn: () => Promise<void> | void) => {
    setBusy(true);
    try { await fn(); } finally { setBusy(false); }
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
      addTx(`${t('stake')}: ${amount} SOUL`, hash); toast(t('txSent'), 'ok'); void refreshOnchain();
    } else {
      setDemo(demoStake(demo, amt, tier));
      addTx(`${t('stake')}: ${amount} SOUL (${t('demoBadge')})`);
      toast(t('success'), 'ok');
    }
  }) });
  return (
    <>
      <div className="page-head">
        <div className="row wrap"><h1 style={{ margin: 0 }}>{t('stake')}</h1><TestnetBadge /><DemoBadge /></div>
        <p>{t('earlyPenalty')}</p>
      </div>
      <div className="grid cols-3 stats" style={{ marginBottom: 16 }}>
        <Stat k={t('totalStaked')} v={`${fmtRaw(totalStaked, 'SOUL', 2)} SOUL`} />
        <Stat k={t('rewardsPool')} v={`${fmtNum(DEMO_REWARDS_POOL_SOUL, 0)} SOUL`} />
        <Stat k={t('balance')} v={`${fmtRaw(soulBal, 'SOUL', 4)} SOUL`} />
      </div>
      <div className="grid cols-4" style={{ marginBottom: 16 }}>
        {STAKE_TIERS.map((x) => (
          <button key={x.tier} className={`card tier-card${tier === x.tier ? ' selected' : ''}`}
            style={{ color: 'inherit' }} onClick={() => setTier(x.tier)} aria-pressed={tier === x.tier}>
            <div className="muted small">{x.days === 0 ? t('flexible') : `${x.days} ${t('days')}`}</div>
            <div className="apr num">{((demo.rewards.tierAprBps[x.tier] ?? x.aprBps) / 100).toFixed(0)}%</div>
            <div className="small muted">{t('apr')}</div>
            <div className="small">{t('pointsMultiplier')}: <b className="num">×{(x.multiplierBps / 10000).toFixed(1)}</b></div>
          </button>
        ))}
        <div className="card glow">
          <label className="field"><span>{t('stakeAmount')} (SOUL)</span>
            <input className="input" dir="ltr" inputMode="decimal" value={amount}
              onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ''))} /></label>
          <div className="row wrap" style={{ marginBottom: 12 }}>
            {['1', '10', '50'].map((v) => <button key={v} className="chip" onClick={() => setAmount(v)}>{v}</button>)}
            <button className="chip" onClick={() => setAmount(fmtRaw(soulBal, 'SOUL', 8).replace(/,/g, ''))}>{t('max')}</button>
          </div>
          <button className="btn primary big block" disabled={busy} onClick={doStake}>{t('stakeNow')}</button>
        </div>
      </div>
      <div className="card">
        <h2>{t('myStakes')}</h2>
        {active.length === 0 ? <Empty text={t('noStakes')} /> : (
          <div className="grid cols-2">
            {active.map((p) => {
              const meta = STAKE_TIERS[p.tier]!;
              const unlocked = Date.now() >= p.unlockTime;
              const pct = meta.days === 0 ? 100 : Math.min(100, ((Date.now() - p.startTime) / (meta.days * 86400000)) * 100);
              return (
                <div key={p.id} className="card">
                  <div className="row between">
                    <b className="num">{fmtRaw(p.amount, 'SOUL', 4)} SOUL</b>
                    <span className={`badge ${unlocked ? 'live' : 'demo'}`}>
                      {meta.days === 0 ? t('flexible') : `${meta.days} ${t('days')}`} · {(p.aprBps / 100).toFixed(0)}%
                    </span>
                  </div>
                  <div style={{ height: 8 }} /><Progress pct={pct} />
                  <div className="kv"><span className="k">{t('unlocksAt')}</span>
                    <span className="v">{meta.days === 0 || unlocked ? t('unlocked') : fmtDate(p.unlockTime, lang)}</span></div>
                  <div className="kv"><span className="k">{t('pendingRewards')}</span>
                    <span className="v num">{fmtRaw(demoPendingRewards(p), 'SOUL', 6)} SOUL</span></div>
                  <div className="kv"><span className="k">{t('pendingPoints')}</span>
                    <span className="v num">{demoPendingPoints(p)} {t('points')}</span></div>
                  {!unlocked && meta.days > 0 && <p className="xs" style={{ color: 'var(--warn)' }}>{t('earlyPenalty')}</p>}
                  <div className="row wrap" style={{ marginTop: 8 }}>
                    <button className="btn sm" disabled={busy} onClick={() => tx.confirm({ title: t('claimRewards'), rows: [[t('pendingRewards'), `${fmtRaw(demoPendingRewards(p), 'SOUL', 6)} SOUL`]], platformFeeSoul: null, networkFee: netFee, action: () => run(async () => {
                      if (deployed) { const h = await claimStakingRewardsOnchain(p.id); addTx(t('claimRewards'), h); toast(t('txSent'), 'ok'); }
                      else { setDemo(demoClaimRewards(demo, p.id)); addTx(`${t('claimRewards')} (${t('demoBadge')})`); toast(t('success'), 'ok'); }
                    }) })}>{t('claimRewards')}</button>
                    <button className="btn sm" disabled={busy || deployed} onClick={() => tx.confirm({ title: t('claimPoints'), rows: [[t('pendingPoints'), `${demoPendingPoints(p)} ${t('points')}`]], platformFeeSoul: null, networkFee: netFee, action: () => run(() => {
                      setDemo(demoClaimStakingPoints(demo, p.id)); toast(t('success'), 'ok');
                    }) })}>{t('claimPoints')}</button>
                    <button className="btn sm danger" disabled={busy} onClick={() => tx.confirm({ title: t('unstake'), rows: [[t('stakeAmount'), `${fmtRaw(p.amount, 'SOUL', 4)} SOUL`]], platformFeeSoul: null, networkFee: netFee, action: () => run(async () => {
                      if (deployed) { const h = await unstakeOnchain(p.id, !unlocked); addTx(t('unstake'), h); toast(t('txSent'), 'ok'); void refreshOnchain(); }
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
