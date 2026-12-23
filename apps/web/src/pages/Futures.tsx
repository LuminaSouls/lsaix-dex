import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../state/AppContext';
import { useTxConfirm } from '../components/TxConfirm';
import { DemoBadge, Empty, Progress, Stat, TestnetBadge } from '../components/ui';
import { fmtNum } from '../lib/format';
import {
  FUTURES_COINS, FUTURES_FAUCET_USDT, FUTURES_MAX_LEVERAGE,
  FUTURES_VOLUME_POINTS_PER_THRESHOLD, FUTURES_VOLUME_POINTS_THRESHOLD_USDT,
  canClaimFaucet, closePosition, coinOf, faucetReadyAt, feeOf,
  futuresVolumeProgress, liquidationPrice, loadFuturesState,
  loadPrices, notionalOf, pnlOf, qtyOf, recordFuturesVolume,
  saveFuturesState, savePrices, slTpError,
  tickPrices, triggeredExit, type Direction, type FuturesPosition, type FuturesState,
  type PriceMap,
} from '../lib/futures';

const fmtPrice = (v: number, decimals: number): string =>
  v.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
const fmtUsdt = (v: number): string =>
  `${v < 0 ? '-' : ''}${fmtNum(Math.abs(v), 2)} USDT`;
const countdown = (ms: number): string => {
  const s = Math.max(0, Math.floor(ms / 1000));
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`;
};

/**
 * Futures section — LOCAL testnet simulation (no futures contract is
 * deployed; see lib/futures.ts). 20 markets incl. XAU/BTC/ETH,
 * simulated prices, long/short, leverage, margin, estimated
 * liquidation price, PnL, stop-loss/take-profit, add-margin and
 * partial close. Opening/closing/faucet go through the confirmation
 * form with fees shown; every action is labeled local testnet and no
 * transaction is sent on-chain. State is per wallet on this device.
 */
export function FuturesPage() {
  const app = useApp();
  const { t, lang, address, toast, errText, addTx, go } = app;
  const ar = lang === 'ar';
  const tx = useTxConfirm();
  const [prices, setPrices] = useState<PriceMap>(() => loadPrices());
  const [state, setState] = useState<FuturesState>(() => loadFuturesState(address));
  const [symbol, setSymbol] = useState('BTC');
  const [direction, setDirection] = useState<Direction>('long');
  const [leverage, setLeverage] = useState(10);
  const [marginInput, setMarginInput] = useState('100');
  const [slInput, setSlInput] = useState('');
  const [tpInput, setTpInput] = useState('');
  const [now, setNow] = useState(Date.now());
  const stateRef = useRef(state);
  stateRef.current = state;
  const pricesRef = useRef(prices);
  pricesRef.current = prices;

  useEffect(() => { setState(loadFuturesState(address)); }, [address]);
  const persist = useCallback((next: FuturesState) => {
    setState(next);
    if (address) saveFuturesState(address, next);
  }, [address]);
  const withHistory = useCallback((next: FuturesState, text: string, pnl?: number): FuturesState => ({
    ...next,
    history: [{ id: `${Date.now()}-${Math.random()}`, at: Date.now(), text, pnl },
      ...next.history].slice(0, 100),
  }), []);

  // Simulated price ticks + SL/TP/liquidation checks on every tick.
  useEffect(() => {
    const id = setInterval(() => {
      setNow(Date.now());
      const nextPrices = tickPrices(pricesRef.current);
      setPrices(nextPrices);
      savePrices(nextPrices);
      if (!address) return;
      let cur = stateRef.current;
      let changed = false;
      for (const pos of [...cur.positions]) {
        const mark = nextPrices[pos.symbol] ?? pos.entryPrice;
        const exit = triggeredExit(pos, mark);
        if (!exit) continue;
        const closed = closePosition(cur, pos.id, mark, 1, exit === 'liquidation');
        if (!closed) continue;
        const label = exit === 'liquidation' ? t('liquidatedLabel') : t('slTpTriggered');
        const ptsNote = closed.pointsAwarded > 0
          ? ` · +${closed.pointsAwarded} ${t('futuresVolumePoints')}` : '';
        cur = withHistory(closed.state,
          `${label}: ${pos.symbol} ${pos.direction === 'long' ? t('longBtn') : t('shortBtn')} · ${fmtUsdt(closed.realized)}${ptsNote}`,
          closed.realized);
        changed = true;
        toast(`${label}: ${pos.symbol} · ${fmtUsdt(closed.realized)}${ptsNote}`,
          exit === 'liquidation' ? 'err' : 'info');
        addTx(`${t('navFutures')} ${pos.symbol} — ${label} (${t('futuresLocalBadge')})`);
      }
      if (changed) persist(cur);
    }, 3000);
    return () => clearInterval(id);
  }, [address, persist, t, toast, addTx, withHistory]);

  const coin = coinOf(symbol);
  const price = prices[symbol] ?? coin.refPrice;
  const margin = Math.max(0, Number(marginInput) || 0);
  const notional = notionalOf(margin, leverage);
  const openFee = feeOf(notional);
  const qty = qtyOf(margin, leverage, price);
  const sl = slInput.trim() === '' ? null : Number(slInput);
  const tp = tpInput.trim() === '' ? null : Number(tpInput);
  const slTpErr = (sl !== null && !Number.isFinite(sl)) || (tp !== null && !Number.isFinite(tp))
    ? 'INVALID_SL' : slTpError(direction, price, sl, tp);
  const estLiq = margin > 0 && qty > 0 ? liquidationPrice({
    id: '', symbol, direction, leverage, margin, entryPrice: price, qty,
    stopLoss: sl, takeProfit: tp, openFee, openedAt: 0,
  }) : 0;
  const canOpen = !!address && margin > 0 && margin + openFee <= state.balance && !slTpErr;

  const marginUsed = state.positions.reduce((a, p) => a + p.margin, 0);
  const uPnl = state.positions.reduce(
    (a, p) => a + pnlOf(p, prices[p.symbol] ?? p.entryPrice), 0);
  const equity = state.balance + marginUsed + uPnl;
  const volProgress = futuresVolumeProgress(state);
  const faucetReady = canClaimFaucet(state, now);
  const faucetWait = faucetReadyAt(state) - now;

  const claimFaucet = () => {
    if (!address) { go('settings'); return; }
    if (!faucetReady) return;
    tx.confirm({
      title: t('futuresFaucet'),
      local: true,
      rows: [
        [t('futuresClaim'), `+${FUTURES_FAUCET_USDT.toLocaleString('en-US')} USDT`],
        [t('futuresBalance'), fmtUsdt(state.balance)],
      ],
      feeLabel: t('fee'), feeText: '0 USDT',
      networkFee: t('futuresLocalBadge'),
      total: `+${FUTURES_FAUCET_USDT.toLocaleString('en-US')} USDT`,
      action: async () => {
        const cur = stateRef.current;
        if (!canClaimFaucet(cur, Date.now())) throw new Error('COOLDOWN');
        persist(withHistory({
          ...cur, balance: cur.balance + FUTURES_FAUCET_USDT, lastFaucetAt: Date.now(),
        }, `${t('futuresFaucet')}: +${FUTURES_FAUCET_USDT} USDT`));
        addTx(`${t('futuresFaucet')} +${FUTURES_FAUCET_USDT} USDT (${t('futuresLocalBadge')})`);
        toast(t('success'), 'ok');
      },
    });
  };

  const openPos = () => {
    if (!address) { go('settings'); return; }
    if (!canOpen) {
      toast(slTpErr ? errText(new Error(slTpErr)) : t('futuresInsufficient'), 'err');
      return;
    }
    const dirLabel = direction === 'long' ? t('longBtn') : t('shortBtn');
    tx.confirm({
      title: `${t('openPosition')} · ${symbol}`,
      local: true,
      rows: [
        [t('directionLabel'), dirLabel],
        [t('entryPrice'), `${fmtPrice(price, coin.decimals)} USDT`],
        [t('leverage'), `${leverage}x`],
        [t('marginLabel'), fmtUsdt(margin)],
        [t('notional'), fmtUsdt(notional)],
        [t('sizeLabel'), `${fmtNum(qty, 6)} ${symbol}`],
        [t('liqPrice'), `${fmtPrice(estLiq, coin.decimals)} USDT`],
        [t('stopLoss'), sl !== null ? `${fmtPrice(sl, coin.decimals)} USDT` : '—'],
        [t('takeProfit'), tp !== null ? `${fmtPrice(tp, coin.decimals)} USDT` : '—'],
        [t('openFee'), fmtUsdt(openFee)],
        [t('futuresVolume'), fmtUsdt(notional)],
      ],
      feeLabel: t('openFee'), feeText: fmtUsdt(openFee),
      networkFee: t('futuresLocalBadge'),
      total: fmtUsdt(margin + openFee),
      action: async () => {
        const cur = stateRef.current;
        const mark = pricesRef.current[symbol] ?? price;
        const fee = feeOf(notionalOf(margin, leverage));
        if (margin + fee > cur.balance) throw new Error('INSUFFICIENT');
        const pos: FuturesPosition = {
          id: `${Date.now()}-${Math.random()}`, symbol, direction, leverage,
          margin, entryPrice: mark, qty: qtyOf(margin, leverage, mark),
          stopLoss: sl, takeProfit: tp, openFee: fee, openedAt: Date.now(),
        };
        // Opening notional counts toward this wallet's cumulative
        // futures volume (10 local points per 50,000 USDT).
        const vol = recordFuturesVolume({
          ...cur, balance: cur.balance - margin - fee,
          positions: [pos, ...cur.positions],
        }, pos.qty * pos.entryPrice);
        const ptsNote = vol.pointsAwarded > 0
          ? ` · +${vol.pointsAwarded} ${t('futuresVolumePoints')}` : '';
        persist(withHistory(vol.state,
          `${t('openPosition')}: ${symbol} ${dirLabel} ${leverage}x · ${fmtUsdt(margin)}${ptsNote}`));
        addTx(`${t('navFutures')} ${t('openPosition')} ${symbol} ${dirLabel} (${t('futuresLocalBadge')})`);
        toast(`${t('positionOpened')}${ptsNote}`, 'ok');
      },
    });
  };

  const closePos = (pos: FuturesPosition, fraction: number) => {
    const mark = prices[pos.symbol] ?? pos.entryPrice;
    const c = coinOf(pos.symbol);
    const gross = pnlOf({ ...pos, qty: pos.qty * fraction }, mark);
    const closeFee = feeOf(pos.qty * fraction * mark);
    const dirLabel = pos.direction === 'long' ? t('longBtn') : t('shortBtn');
    tx.confirm({
      title: `${t('closePosition')} · ${pos.symbol}`,
      local: true,
      rows: [
        [t('directionLabel'), dirLabel],
        [t('entryPrice'), `${fmtPrice(pos.entryPrice, c.decimals)} USDT`],
        [t('markPrice'), `${fmtPrice(mark, c.decimals)} USDT`],
        [t('marginLabel'), fmtUsdt(pos.margin * fraction)],
        [t('pnlLabel'), fmtUsdt(gross)],
        [t('closeFee'), fmtUsdt(closeFee)],
        [t('futuresVolume'), fmtUsdt(pos.qty * fraction * mark)],
      ],
      feeLabel: t('closeFee'), feeText: fmtUsdt(closeFee),
      networkFee: t('futuresLocalBadge'),
      total: fmtUsdt(Math.max(0, pos.margin * fraction + gross - closeFee)),
      action: async () => {
        const cur = stateRef.current;
        const closed = closePosition(cur, pos.id, pricesRef.current[pos.symbol] ?? mark, fraction);
        if (!closed) throw new Error('NO_POSITION');
        const ptsNote = closed.pointsAwarded > 0
          ? ` · +${closed.pointsAwarded} ${t('futuresVolumePoints')}` : '';
        persist(withHistory(closed.state,
          `${t('closePosition')}: ${pos.symbol} ${dirLabel} · ${fmtUsdt(closed.realized)}${ptsNote}`,
          closed.realized));
        addTx(`${t('navFutures')} ${t('closePosition')} ${pos.symbol} (${t('futuresLocalBadge')})`);
        toast(`${t('positionClosed')}${ptsNote}`, 'ok');
      },
    });
  };

  return (
    <>
      <div className="page-head">
        <div className="row wrap"><h1 style={{ margin: 0 }}>{t('navFutures')}</h1>
          <TestnetBadge /><DemoBadge /></div>
        <p>{t('futuresNote')}</p>
      </div>
      {tx.element}
      <div className="grid cols-4 stats" style={{ marginBottom: 16 }}>
        <Stat k={t('futuresBalance')} v={address ? fmtUsdt(state.balance) : '—'} />
        <Stat k={t('futuresEquity')} v={address ? fmtUsdt(equity) : '—'} />
        <Stat k={t('futuresMarginUsed')} v={address ? fmtUsdt(marginUsed) : '—'} />
        <Stat k={t('pnlLabel')} v={address ? fmtUsdt(uPnl) : '—'} />
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3>{t('futuresFaucet')}</h3>
        <p className="small muted">{t('futuresFaucetNote')}</p>
        {!address ? (
          <button className="btn primary big block" onClick={() => go('settings')}>
            {t('connectWallet')}</button>
        ) : (
          <button className="btn violet big block" disabled={!faucetReady} onClick={claimFaucet}>
            {faucetReady ? t('futuresClaim')
              : <>⏳ {t('futuresNextClaim')} <span className="num" dir="ltr">{countdown(faucetWait)}</span></>}
          </button>
        )}
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3>{t('futuresVolumePoints')}</h3>
        <p className="small muted">{t('futuresVolumeNote')}</p>
        <Progress pct={address ? volProgress.pct : 0} />
        <p className="small" style={{ marginTop: 8 }}>
          {t('futuresVolumeToNext')}:{' '}
          <b className="num">{address
            ? `${fmtNum(volProgress.intoThresholdUsdt, 0)} / ${fmtNum(FUTURES_VOLUME_POINTS_THRESHOLD_USDT, 0)} USDT`
            : '—'}</b>
          {address && <> · {t('futuresVolumeRemaining')}:{' '}
            <b className="num">{fmtNum(volProgress.remainingUsdt, 0)} USDT</b></>}
        </p>
        <div className="grid cols-2" style={{ marginTop: 8 }}>
          <div className="kv"><span className="k">{t('futuresCumulativeVolume')}</span>
            <span className="v num">{address ? fmtUsdt(volProgress.cumulativeVolumeUsdt) : '—'}</span></div>
          <div className="kv"><span className="k">{t('futuresVolumePointsEarned')}</span>
            <span className="v num">{address
              ? `+${fmtNum(volProgress.volumePoints, 0)} ${t('points')}` : '—'}</span></div>
        </div>
        <p className="xs muted" style={{ marginTop: 8 }}>
          {t('futuresVolumeLocalNote')} (+{FUTURES_VOLUME_POINTS_PER_THRESHOLD} / {fmtNum(FUTURES_VOLUME_POINTS_THRESHOLD_USDT, 0)} USDT)</p>
      </div>

      <div className="trade-layout">
        <div className="card">
          <h2>{symbol} / USDT</h2>
          <p className="small muted">{ar ? coin.nameAr : coin.nameEn} · {t('simulatedPrice')}</p>
          <p className="num" dir="ltr" style={{ fontSize: 28, fontWeight: 800 }}>
            {fmtPrice(price, coin.decimals)} <span className="small muted">USDT</span></p>
          <div className="futures-coins" role="listbox" aria-label={t('navFutures')}>
            {FUTURES_COINS.map((c) => (
              <button key={c.symbol} type="button" role="option"
                aria-selected={symbol === c.symbol}
                className={`futures-coin${symbol === c.symbol ? ' active' : ''}`}
                onClick={() => { setSymbol(c.symbol); setSlInput(''); setTpInput(''); }}>
                <b>{c.symbol}</b>
                <span className="num small" dir="ltr">
                  {fmtPrice(prices[c.symbol] ?? c.refPrice, c.decimals)}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="card">
          <div className="row" style={{ gap: 10 }}>
            <button type="button" className={`btn grow${direction === 'long' ? ' primary' : ''}`}
              aria-pressed={direction === 'long'} onClick={() => setDirection('long')}>
              {t('longBtn')}</button>
            <button type="button" className={`btn grow${direction === 'short' ? ' danger' : ''}`}
              aria-pressed={direction === 'short'} onClick={() => setDirection('short')}>
              {t('shortBtn')}</button>
          </div>
          <label className="field" style={{ marginTop: 14 }}>
            <span>{t('leverage')}: <b className="num">{leverage}x</b></span>
            <input type="range" min={1} max={FUTURES_MAX_LEVERAGE} step={1} value={leverage}
              aria-label={t('leverage')} style={{ width: '100%', minHeight: 44 }}
              onChange={(e) => setLeverage(Number(e.target.value))} />
          </label>
          <div className="row wrap">
            {[1, 5, 10, 20, 50].map((v) => (
              <button key={v} type="button" className={`chip${leverage === v ? ' active' : ''}`}
                onClick={() => setLeverage(v)}>{v}x</button>
            ))}
          </div>
          <label className="field" style={{ marginTop: 12 }}><span>{t('marginLabel')}</span>
            <span className="row">
              <input className="input grow" dir="ltr" inputMode="decimal" placeholder="0.0"
                value={marginInput} onChange={(e) => setMarginInput(e.target.value)} />
              {[25, 50, 100].map((pct) => (
                <button key={pct} type="button" className="btn sm" disabled={!address}
                  onClick={() => setMarginInput(String(Math.floor(state.balance * pct / 100)))}>
                  {pct}%</button>
              ))}
            </span></label>
          <div className="grid cols-2">
            <label className="field"><span>{t('stopLoss')} (USDT)</span>
              <input className="input" dir="ltr" inputMode="decimal" placeholder="—"
                value={slInput} onChange={(e) => setSlInput(e.target.value)} /></label>
            <label className="field"><span>{t('takeProfit')} (USDT)</span>
              <input className="input" dir="ltr" inputMode="decimal" placeholder="—"
                value={tpInput} onChange={(e) => setTpInput(e.target.value)} /></label>
          </div>
          {slTpErr && <p className="small danger">{errText(new Error(slTpErr))}</p>}
          <div className="kv"><span className="k">{t('notional')}</span>
            <span className="v num">{fmtUsdt(notional)}</span></div>
          <div className="kv"><span className="k">{t('sizeLabel')}</span>
            <span className="v num">{fmtNum(qty, 6)} {symbol}</span></div>
          <div className="kv"><span className="k">{t('liqPrice')}</span>
            <span className="v num">{margin > 0 ? `${fmtPrice(estLiq, coin.decimals)} USDT` : '—'}</span></div>
          <div className="kv"><span className="k">{t('openFee')} (0.05%)</span>
            <span className="v num">{fmtUsdt(openFee)}</span></div>
          {!address ? (
            <button className="btn primary big block" style={{ marginTop: 12 }}
              onClick={() => go('settings')}>{t('connectWallet')}</button>
          ) : (
            <button className="btn primary big block" style={{ marginTop: 12 }}
              disabled={!canOpen} onClick={openPos}>{t('openPosition')}</button>
          )}
          {address && margin > 0 && margin + openFee > state.balance && (
            <p className="small danger">{t('futuresInsufficient')}</p>)}
        </div>
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <h2>{t('positionsTitle')}</h2>
        {!address || state.positions.length === 0
          ? <Empty text={t('futuresNoPositions')} />
          : state.positions.map((pos) => (
            <PositionRow key={pos.id} pos={pos} mark={prices[pos.symbol] ?? pos.entryPrice}
              onClose={(f) => closePos(pos, f)}
              onUpdate={(next) => persist({
                ...stateRef.current,
                positions: stateRef.current.positions.map((p) => (p.id === pos.id ? next : p)),
              })}
              onAddMargin={(amount) => {
                const cur = stateRef.current;
                if (amount <= 0 || amount > cur.balance) {
                  toast(t('futuresInsufficient'), 'err'); return;
                }
                persist({
                  ...cur, balance: cur.balance - amount,
                  positions: cur.positions.map((p) => (p.id === pos.id
                    ? { ...p, margin: p.margin + amount } : p)),
                });
                toast(t('success'), 'ok');
              }} />
          ))}
      </div>

      {address && state.history.length > 0 && (
        <div className="card" style={{ marginTop: 16 }}>
          <h2>{t('futuresHistory')}</h2>
          <div className="list">
            {state.history.slice(0, 20).map((h) => (
              <div key={h.id} className="list-item">
                <span className="grow small">{h.text}</span>
                <span className="xs muted">{new Date(h.at).toLocaleString(lang)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

function PositionRow({ pos, mark, onClose, onUpdate, onAddMargin }: {
  pos: FuturesPosition; mark: number;
  onClose: (fraction: number) => void;
  onUpdate: (next: FuturesPosition) => void;
  onAddMargin: (amount: number) => void;
}) {
  const { t, errText, toast } = useApp();
  const c = coinOf(pos.symbol);
  const pnl = pnlOf(pos, mark);
  const roe = pos.margin > 0 ? (pnl / pos.margin) * 100 : 0;
  const [sl, setSl] = useState(pos.stopLoss?.toString() ?? '');
  const [tp, setTp] = useState(pos.takeProfit?.toString() ?? '');
  const [addAmt, setAddAmt] = useState('');
  useEffect(() => {
    setSl(pos.stopLoss?.toString() ?? '');
    setTp(pos.takeProfit?.toString() ?? '');
  }, [pos.stopLoss, pos.takeProfit]);
  const saveSlTp = () => {
    const slV = sl.trim() === '' ? null : Number(sl);
    const tpV = tp.trim() === '' ? null : Number(tp);
    const err = (slV !== null && !Number.isFinite(slV)) || (tpV !== null && !Number.isFinite(tpV))
      ? 'INVALID_SL' : slTpError(pos.direction, mark, slV, tpV);
    if (err) { toast(errText(new Error(err)), 'err'); return; }
    onUpdate({ ...pos, stopLoss: slV, takeProfit: tpV });
    toast(t('success'), 'ok');
  };
  return (
    <div className="card" style={{ marginBottom: 12 }}>
      <div className="row wrap">
        <b>{pos.symbol} / USDT</b>
        <span className={`badge ${pos.direction === 'long' ? 'live' : 'locked'}`}>
          {pos.direction === 'long' ? t('longBtn') : t('shortBtn')} · {pos.leverage}x</span>
        <span className="grow" />
        <b className="num" style={{ color: pnl >= 0 ? 'var(--success)' : 'var(--danger)' }}>
          {fmtUsdt(pnl)} ({roe >= 0 ? '+' : ''}{roe.toFixed(2)}%)</b>
      </div>
      <div className="grid cols-3" style={{ marginTop: 10 }}>
        <div className="kv"><span className="k">{t('entryPrice')}</span>
          <span className="v num">{fmtPrice(pos.entryPrice, c.decimals)}</span></div>
        <div className="kv"><span className="k">{t('markPrice')}</span>
          <span className="v num">{fmtPrice(mark, c.decimals)}</span></div>
        <div className="kv"><span className="k">{t('liqPrice')}</span>
          <span className="v num">{fmtPrice(liquidationPrice(pos), c.decimals)}</span></div>
        <div className="kv"><span className="k">{t('marginLabel')}</span>
          <span className="v num">{fmtUsdt(pos.margin)}</span></div>
        <div className="kv"><span className="k">{t('sizeLabel')}</span>
          <span className="v num">{fmtNum(pos.qty, 6)} {pos.symbol}</span></div>
        <div className="kv"><span className="k">{t('openFee')}</span>
          <span className="v num">{fmtUsdt(pos.openFee)}</span></div>
      </div>
      <div className="grid cols-3" style={{ marginTop: 8 }}>
        <label className="field"><span>{t('stopLoss')}</span>
          <input className="input" dir="ltr" inputMode="decimal" placeholder="—"
            value={sl} onChange={(e) => setSl(e.target.value)} /></label>
        <label className="field"><span>{t('takeProfit')}</span>
          <input className="input" dir="ltr" inputMode="decimal" placeholder="—"
            value={tp} onChange={(e) => setTp(e.target.value)} /></label>
        <label className="field"><span>{t('addMargin')} (USDT)</span>
          <span className="row">
            <input className="input grow" dir="ltr" inputMode="decimal" placeholder="0.0"
              value={addAmt} onChange={(e) => setAddAmt(e.target.value)} />
            <button type="button" className="btn sm"
              onClick={() => { onAddMargin(Number(addAmt) || 0); setAddAmt(''); }}>
              {t('addMargin')}</button>
          </span></label>
      </div>
      <div className="row wrap" style={{ marginTop: 8 }}>
        <button type="button" className="btn sm" onClick={saveSlTp}>{t('slTpSave')}</button>
        <span className="grow" />
        <span className="small muted">{t('partialClose')}:</span>
        {[0.25, 0.5].map((f) => (
          <button key={f} type="button" className="btn sm" onClick={() => onClose(f)}>
            {f * 100}%</button>
        ))}
        <button type="button" className="btn sm danger" onClick={() => onClose(1)}>
          {t('closePosition')}</button>
      </div>
    </div>
  );
}
