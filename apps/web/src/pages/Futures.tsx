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
import { CONTRACTS, futuresDeployed } from '../config';
import { FuturesMarket } from '../components/FuturesMarket';
import { isNumericUid, uidForAddress } from '../lib/uid';
import { ensureAllowance, resolveUidOnchain } from '../lib/onchain';
import {
  claimFuturesFaucetOnchain, closeFuturesPositionOnchain, depositFuturesOnchain,
  fetchFuturesAccount, fetchFuturesMarkets, fetchFuturesMaxLeverage, liquidateOnchain,
  openFuturesPositionOnchain, transferFuturesBalanceOnchain, triggerCloseOnchain, usdt6, withdrawFuturesOnchain,
  type FuturesAccount, type OnchainPosition,
} from '../lib/futuresOnchain';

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
 * Futures section — LuminaFutures contract on Robinhood Chain testnet
 * (futuresDeployed): 20 markets incl. XAU/BTC/ETH with reference
 * prices read from the contract (polled, no random walk), balance /
 * faucet (1,000 USDT per 24h) / positions / volume points all
 * on-chain, and open/close/faucet/withdraw as real transactions
 * through the confirmation form. The contract fixes SL/TP at open
 * and closes in full, so the live UI has no SL/TP edit, add-margin
 * or partial close; crossed SL/TP and liquidatable positions get
 * triggerClose / liquidate buttons. If the contract address is not
 * configured, the old labeled local simulation (lib/futures.ts)
 * runs instead.
 */
const LIVE = futuresDeployed;
export function FuturesPage() {
  const app = useApp();
  const { t, lang, address, toast, errText, addTx, go } = app;
  const ar = lang === 'ar';
  const tx = useTxConfirm();
  const [simPrices, setSimPrices] = useState<PriceMap>(() => loadPrices());
  const [livePrices, setLivePrices] = useState<PriceMap>({});
  const [account, setAccount] = useState<FuturesAccount | null>(null);
  const [withdrawInput, setWithdrawInput] = useState('');
  const [depositInput, setDepositInput] = useState('');
  const [withdrawMode, setWithdrawMode] = useState<'uid' | 'wallet'>('uid');
  const [withdrawUid, setWithdrawUid] = useState('');
  const [withdrawUidAddr, setWithdrawUidAddr] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setWithdrawUidAddr(null);
    if (withdrawMode === 'uid' && isNumericUid(withdrawUid)) {
      void resolveUidOnchain(withdrawUid.trim())
        .then((a) => { if (live) setWithdrawUidAddr(a); })
        .catch(() => { if (live) setWithdrawUidAddr(null); });
    }
    return () => { live = false; };
  }, [withdrawMode, withdrawUid]);
  const [contractMaxLev, setContractMaxLev] = useState(50);
  const prices: PriceMap = LIVE
    ? Object.fromEntries(FUTURES_COINS.map((c) => [c.symbol, livePrices[c.symbol] ?? c.refPrice]))
    : simPrices;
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

  // Live mode: market prices + account state from the contract,
  // refreshed on mount, every ~10s, and after every transaction.
  const refreshLive = useCallback(async () => {
    if (!LIVE) return;
    try {
      setContractMaxLev(await fetchFuturesMaxLeverage().catch(() => 50));
      const markets = await fetchFuturesMarkets();
      setLivePrices(Object.fromEntries(markets.map((m) => [m.symbol, m.price])));
    } catch { /* keep last known prices */ }
    if (address) {
      try { setAccount(await fetchFuturesAccount(address)); }
      catch { /* keep last known account state */ }
    } else setAccount(null);
  }, [address]);
  useEffect(() => {
    if (!LIVE) return;
    void refreshLive();
    const id = setInterval(() => { void refreshLive(); }, 10_000);
    const tick = setInterval(() => setNow(Date.now()), 1_000);
    return () => { clearInterval(id); clearInterval(tick); };
  }, [refreshLive]);

  // Simulation fallback only: price ticks + SL/TP/liquidation checks.
  useEffect(() => {
    if (LIVE) return;
    const id = setInterval(() => {
      setNow(Date.now());
      const nextPrices = tickPrices(pricesRef.current);
      setSimPrices(nextPrices);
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

  const maxLeverage = LIVE ? contractMaxLev : FUTURES_MAX_LEVERAGE;
  useEffect(() => { if (leverage > maxLeverage) setLeverage(maxLeverage); }, [leverage, maxLeverage]);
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
  const balance = LIVE ? (account?.balance ?? 0) : state.balance;
  const canOpen = !!address && margin > 0 && margin + openFee <= balance && !slTpErr;

  const livePositions = LIVE ? (account?.positions ?? []) : [];
  const marginUsed = LIVE
    ? livePositions.reduce((a, p) => a + p.margin, 0)
    : state.positions.reduce((a, p) => a + p.margin, 0);
  const uPnl = LIVE
    ? livePositions.reduce((a, p) => a + p.pnl, 0)
    : state.positions.reduce(
      (a, p) => a + pnlOf(p, prices[p.symbol] ?? p.entryPrice), 0);
  const equity = balance + marginUsed + uPnl;
  const volProgress = futuresVolumeProgress(LIVE ? {
    ...state,
    cumulativeVolumeUsdt: account?.cumulativeVolume ?? 0,
    volumePoints: account?.volumePoints ?? 0,
    volumeThresholdsAwarded: Math.floor(
      (account?.cumulativeVolume ?? 0) / FUTURES_VOLUME_POINTS_THRESHOLD_USDT),
  } : state);
  const faucetState = LIVE
    ? { ...state, lastFaucetAt: account?.lastFaucetAt ?? 0 } : state;
  const faucetReady = canClaimFaucet(faucetState, now);
  const faucetWait = faucetReadyAt(faucetState) - now;

  const claimFaucet = () => {
    if (!address) { go('settings'); return; }
    if (!faucetReady) return;
    tx.confirm({
      title: t('futuresFaucet'),
      local: !LIVE,
      // Only the claim itself: +1,000 USDT, no extra rows.
      minimal: true,
      to: LIVE ? CONTRACTS.futures : undefined,
      rows: [
        [t('futuresClaim'), `+${FUTURES_FAUCET_USDT.toLocaleString('en-US')} USDT`],
      ],
      feeLabel: t('fee'), feeText: '0 USDT',
      networkFee: LIVE ? t('gasPaidInEth') : t('futuresLocalBadge'),
      total: `+${FUTURES_FAUCET_USDT.toLocaleString('en-US')} USDT`,
      after: () => { void refreshLive(); },
      action: async () => {
        if (LIVE) {
          const h = await claimFuturesFaucetOnchain();
          addTx(`${t('futuresFaucet')} +${FUTURES_FAUCET_USDT} USDT`, h);
          toast(t('success'), 'ok');
          return h;
        }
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
      local: !LIVE,
      to: LIVE ? CONTRACTS.futures : undefined,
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
      networkFee: LIVE ? t('gasPaidInEth') : t('futuresLocalBadge'),
      total: fmtUsdt(margin + openFee),
      after: () => { void refreshLive(); },
      action: async () => {
        if (LIVE) {
          const h = await openFuturesPositionOnchain({
            symbol, isLong: direction === 'long', margin, leverage,
            stopLoss: sl, takeProfit: tp,
          });
          addTx(`${t('navFutures')} ${t('openPosition')} ${symbol} ${dirLabel}`, h);
          toast(t('positionOpened'), 'ok');
          return h;
        }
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

  // Live close paths: full close only (the contract has no partial
  // close / add-margin / SL-TP edit). triggerClose executes a
  // crossed stop-loss/take-profit; liquidate settles a position at
  // maintenance margin. All are real Robinhood Chain transactions.
  const liveClose = (pos: OnchainPosition, kind: 'close' | 'trigger' | 'liquidate') => {
    const mark = prices[pos.symbol] ?? pos.entryPrice;
    const c = coinOf(pos.symbol);
    const dirLabel = pos.isLong ? t('longBtn') : t('shortBtn');
    const closeFee = kind === 'liquidate' ? 0 : feeOf(pos.qty * mark);
    const title = kind === 'trigger' ? t('futuresTriggerClose')
      : kind === 'liquidate' ? t('futuresLiquidate') : t('closePosition');
    tx.confirm({
      title: `${title} · ${pos.symbol}`,
      local: false,
      to: CONTRACTS.futures,
      rows: [
        [t('directionLabel'), dirLabel],
        [t('entryPrice'), `${fmtPrice(pos.entryPrice, c.decimals)} USDT`],
        [t('markPrice'), `${fmtPrice(mark, c.decimals)} USDT`],
        [t('marginLabel'), fmtUsdt(pos.margin)],
        [t('pnlLabel'), fmtUsdt(pos.pnl)],
        [t('closeFee'), fmtUsdt(closeFee)],
        [t('futuresVolume'), fmtUsdt(pos.margin * pos.leverage)],
      ],
      feeLabel: t('closeFee'), feeText: fmtUsdt(closeFee),
      networkFee: t('gasPaidInEth'),
      total: fmtUsdt(Math.max(0, pos.margin + pos.pnl - closeFee)),
      after: () => { void refreshLive(); },
      action: async () => {
        const h = kind === 'trigger' ? await triggerCloseOnchain(pos.id)
          : kind === 'liquidate' ? await liquidateOnchain(pos.id)
            : await closeFuturesPositionOnchain(pos.id);
        addTx(`${t('navFutures')} ${title} ${pos.symbol}`, h);
        toast(t('positionClosed'), 'ok');
        return h;
      },
    });
  };

  // Wallet USDT (fUSDT on-chain balance, shown in the wallet page too)
  // vs the futures balance inside the LuminaFutures contract.
  const walletUsdtRaw = app.onchainBalances?.USDT ?? null;
  const walletUsdt = walletUsdtRaw !== null ? Number(walletUsdtRaw) / 1e6 : null;
  const deposit = () => {
    if (!address) { go('settings'); return; }
    const amount = Number(depositInput) || 0;
    if (amount <= 0 || walletUsdt === null || amount > walletUsdt) {
      toast(ar
        ? 'المبلغ أكبر من رصيد USDT في محفظتك، أو غير صالح.'
        : 'Amount exceeds your wallet USDT balance, or is invalid.', 'err');
      return;
    }
    tx.confirm({
      title: ar ? 'نقل USDT إلى العقود الآجلة' : 'Transfer USDT to Futures',
      local: false,
      to: CONTRACTS.futures,
      rows: [
        [ar ? 'المبلغ' : 'Amount', fmtUsdt(amount)],
        [ar ? 'من محفظتي (USDT)' : 'From my wallet (USDT)',
          walletUsdt !== null ? fmtUsdt(walletUsdt) : '…'],
        [t('futuresBalance'), fmtUsdt(balance)],
      ],
      feeLabel: t('fee'), feeText: '0 USDT',
      networkFee: t('gasPaidInEth'),
      total: fmtUsdt(amount),
      after: () => { void refreshLive(); },
      action: async () => {
        // Approve the futures contract to pull fUSDT, then deposit:
        // wallet USDT -> futures balance.
        await ensureAllowance('USDT', address, CONTRACTS.futures, usdt6(amount));
        const h = await depositFuturesOnchain(amount);
        addTx(`${ar ? 'نقل إلى العقود الآجلة' : 'Transfer to Futures'} ${fmtUsdt(amount)}`, h);
        toast(t('success'), 'ok');
        setDepositInput('');
        return h;
      },
    });
  };

  const withdraw = () => {
    if (!address) { go('settings'); return; }
    const amount = Number(withdrawInput) || 0;
    if (amount <= 0 || amount > balance) {
      toast(t('futuresInsufficient'), 'err');
      return;
    }
    // Withdraw like the big platforms: by UID = free internal transfer
    // (no platform fee, instant, stays in the platform); to the wallet
    // = on-chain fUSDT withdrawal (network gas, no platform fee either
    // but the gas is the user's).
    const byUid = withdrawMode === 'uid';
    if (byUid && (!withdrawUidAddr
      || withdrawUidAddr.toLowerCase() === address.toLowerCase())) {
      toast(ar ? 'UID غير معروف أو هو حسابك نفسه' : 'Unknown UID, or it is your own account', 'err');
      return;
    }
    tx.confirm({
      title: byUid
        ? (ar ? 'سحب عبر UID (مجاني)' : 'Withdraw by UID (free)')
        : t('futuresWithdraw'),
      local: false,
      to: CONTRACTS.futures,
      rows: [
        [t('futuresWithdraw'), fmtUsdt(amount)],
        ...(byUid
          ? [[ar ? 'إلى UID' : 'To UID', withdrawUid.trim()] as [string, string],
            [ar ? 'محفظة المستلم' : 'Recipient wallet', withdrawUidAddr!] as [string, string]]
          : [[ar ? 'إلى محفظتي' : 'To my wallet', address] as [string, string]]),
        [t('futuresBalance'), fmtUsdt(balance)],
        [ar ? 'الرسوم' : 'Fee', byUid
          ? (ar ? 'مجاني — تحويل داخلي فوري' : 'Free — instant internal transfer')
          : (ar ? 'رسوم شبكة Robinhood Chain فقط' : 'Robinhood Chain network gas only')],
      ],
      feeLabel: t('fee'), feeText: '0 USDT',
      networkFee: t('gasPaidInEth'),
      total: fmtUsdt(amount),
      after: () => { void refreshLive(); },
      action: async () => {
        const h = byUid
          ? await transferFuturesBalanceOnchain(withdrawUidAddr!, amount)
          : await withdrawFuturesOnchain(amount);
        addTx(byUid
          ? `${ar ? 'سحب عبر UID' : 'Withdraw by UID'} ${fmtUsdt(amount)} → ${withdrawUid.trim()}`
          : `${t('futuresWithdraw')} ${fmtUsdt(amount)}`, h);
        toast(t('success'), 'ok');
        setWithdrawInput('');
        return h;
      },
    });
  };

  return (
    <>
      <div className="page-head">
        <div className="row wrap"><h1 style={{ margin: 0 }}>{t('navFutures')}</h1>
          <TestnetBadge />{!LIVE && <DemoBadge />}</div>
        <p>{LIVE ? t('futuresNote') : t('futuresLocalBadge')}</p>
      </div>
      {tx.element}
      <div className="grid cols-4 stats" style={{ marginBottom: 16 }}>
        <Stat k={t('futuresBalance')} v={address ? fmtUsdt(balance) : '—'} />
        <Stat k={t('futuresEquity')} v={address ? fmtUsdt(equity) : '—'} />
        <Stat k={t('futuresMarginUsed')} v={address ? fmtUsdt(marginUsed) : '—'} />
        <Stat k={t('pnlLabel')} v={address ? fmtUsdt(uPnl) : '—'} />
      </div>

      <div className="card bn-card">
        <FuturesMarket symbol={symbol} contractPrice={price} prices={prices} ar={ar}
          onSelect={(sym) => { setSymbol(sym); setSlInput(''); setTpInput(''); }}
          positions={(

        <div className="bn-positions">
          <div className="bn-tabs">
            <span className="bn-tab active">{t('positionsTitle')} ({LIVE ? livePositions.length : state.positions.length})</span>
            <span className="bn-tab">{ar ? 'الأوامر المفتوحة' : 'Open Orders'} (0)</span>
          </div>
          {LIVE
            ? (!address || livePositions.length === 0
              ? <Empty text={t('futuresNoPositions')} />
              : livePositions.map((pos) => (
                <OnchainPositionRow key={pos.id.toString()} pos={pos}
                  mark={prices[pos.symbol] ?? pos.entryPrice}
                  onClose={(kind) => liveClose(pos, kind)} />
              )))
            : (!address || state.positions.length === 0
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
            )))}
        </div>
          )}>

          <div className="bn-side" role="group" aria-label={t('directionLabel')}>
            <button type="button" className={`bn-side-btn long${direction === 'long' ? ' active' : ''}`}
              aria-pressed={direction === 'long'} onClick={() => setDirection('long')}>
              {t('longBtn')}</button>
            <button type="button" className={`bn-side-btn short${direction === 'short' ? ' active' : ''}`}
              aria-pressed={direction === 'short'} onClick={() => setDirection('short')}>
              {t('shortBtn')}</button>
          </div>
          <div className="bn-cross-row">
            <span className="bn-cross">{ar ? 'معزول' : 'Isolated'}</span>
            <span className="bn-cross num" dir="ltr">{leverage}x</span>
          </div>
          <label className="field" style={{ marginTop: 10 }}>
            <span>{t('leverage')}: <b className="num">{leverage}x</b></span>
            <input type="range" min={1} max={maxLeverage} step={1} value={leverage}
              aria-label={t('leverage')} style={{ width: '100%', minHeight: 44 }}
              onChange={(e) => setLeverage(Number(e.target.value))} />
          </label>
          <div className="row wrap">
            {[1, 5, 10, 20, 50, 75, 100, 125, 150].filter((v) => v <= maxLeverage).map((v) => (
              <button key={v} type="button" className={`chip${leverage === v ? ' active' : ''}`}
                onClick={() => setLeverage(v)}>{v}x</button>
            ))}
          </div>
          {LIVE && maxLeverage < FUTURES_MAX_LEVERAGE && (
            <p className="small muted">{ar
              ? `العقد المنشور حاليًا حدّه ${maxLeverage}x؛ رافعة 150x تفتح تلقائيًا بعد إعادة نشر العقد المحدّث.`
              : `The deployed contract currently caps leverage at ${maxLeverage}x; 150x unlocks automatically after the updated contract is redeployed.`}</p>
          )}
          <div className="bn-avail">
            <span>{ar ? 'متاح' : 'Available'}</span>
            <b className="num" dir="ltr">{address ? fmtUsdt(balance) : '—'}</b>
          </div>
          <label className="field" style={{ marginTop: 8 }}><span>{t('marginLabel')} (USDT)</span>
            <span className="row">
              <input className="input grow" dir="ltr" inputMode="decimal" placeholder="0.0"
                value={marginInput} onChange={(e) => setMarginInput(e.target.value)} />
              {[25, 50, 100].map((pct) => (
                <button key={pct} type="button" className="btn sm" disabled={!address}
                  onClick={() => setMarginInput(String(Math.floor(balance * pct / 100)))}>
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
          <div className="row wrap" style={{ gap: 6 }} role="group"
            aria-label={ar ? 'وقف الخسارة وجني الأرباح بالنسبة' : 'Stop loss / take profit by percent'}>
            {[1, 2, 5, 10].map((pct) => (
              <button key={pct} type="button" className="chip"
                onClick={() => {
                  const d = direction === 'long' ? 1 : -1;
                  setSlInput(String(+(price * (1 - d * pct / 100)).toFixed(coin.decimals)));
                  setTpInput(String(+(price * (1 + d * pct / 100)).toFixed(coin.decimals)));
                }}>
                SL/TP ±{pct}%</button>
            ))}
            <span className="small muted">{ar
              ? 'هامش معزول · أمر سوق · TP/SL عند الفتح'
              : 'Isolated margin · Market order · TP/SL at open'}</span>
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
            <button className={`bn-open ${direction}`} style={{ marginTop: 12 }}
              disabled={!canOpen} onClick={openPos}>
              {direction === 'long' ? t('longBtn') : t('shortBtn')}</button>
          )}
          {address && margin > 0 && margin + openFee > balance && (
            <p className="small danger">{t('futuresInsufficient')}</p>)}
          {address && uidForAddress(address) && (
            <p className="small muted" style={{ marginTop: 10 }}>
              UID: <b className="mono num" dir="ltr">{uidForAddress(address)}</b>
            </p>
          )}
        </FuturesMarket>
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
        {LIVE && address && (
          <div style={{ marginTop: 16 }}>
            <h3>{ar ? 'نقل من المحفظة إلى العقود الآجلة' : 'Transfer from wallet to Futures'}</h3>
            <p className="small muted">{ar
              ? 'صنبور العقود الآجلة ينزل في رصيد العقود الآجلة مباشرة. السحب إلى المحفظة يخرجه USDT في محفظتك (يظهر في صفحة المحفظة)، وهذا النقل يعيده من المحفظة إلى رصيد العقود الآجلة للتداول.'
              : 'The futures faucet lands directly in your futures balance. Withdrawing to your wallet takes it out as USDT in your wallet (shown on the Wallet page), and this transfer moves it back from your wallet into your futures balance for trading.'}</p>
            <div className="kv"><span className="k">{ar ? 'USDT في محفظتي' : 'USDT in my wallet'}</span>
              <span className="v num">{walletUsdt !== null ? fmtUsdt(walletUsdt) : '…'}</span></div>
            <div className="kv"><span className="k">{t('futuresBalance')}</span>
              <span className="v num">{fmtUsdt(balance)}</span></div>
            <label className="field"><span>{ar ? 'مبلغ النقل (USDT)' : 'Transfer amount (USDT)'}</span>
              <span className="row">
                <input className="input grow" dir="ltr" inputMode="decimal" placeholder="0.0"
                  value={depositInput} onChange={(e) => setDepositInput(e.target.value)} />
                <button type="button" className="btn sm" disabled={walletUsdt === null}
                  onClick={() => setDepositInput(String(Math.floor((walletUsdt ?? 0) * 100) / 100))}>
                  {t('max')}</button>
              </span></label>
            <button type="button" className="btn primary big block"
              disabled={!(Number(depositInput) > 0) || walletUsdt === null
                || Number(depositInput) > (walletUsdt ?? 0)}
              onClick={deposit}>
              {ar ? 'نقل USDT إلى رصيد العقود الآجلة' : 'Transfer USDT to futures balance'}</button>
            <h3 style={{ marginTop: 20 }}>{t('futuresWithdraw')}</h3>
            <div className="bn-side" role="group"
              aria-label={ar ? 'طريقة السحب' : 'Withdraw method'}>
              <button type="button"
                className={`bn-side-btn long${withdrawMode === 'uid' ? ' active' : ''}`}
                aria-pressed={withdrawMode === 'uid'}
                onClick={() => setWithdrawMode('uid')}>
                {ar ? 'سحب عبر UID · مجاني' : 'By UID · Free'}</button>
              <button type="button"
                className={`bn-side-btn short${withdrawMode === 'wallet' ? ' active' : ''}`}
                aria-pressed={withdrawMode === 'wallet'}
                onClick={() => setWithdrawMode('wallet')}>
                {ar ? 'سحب إلى محفظتي' : 'To my wallet'}</button>
            </div>
            <p className="small muted" style={{ marginTop: 8 }}>{withdrawMode === 'uid'
              ? (ar
                ? 'تحويل داخلي فوري داخل المنصة بدون أي رسوم منصة، يصل رصيد العقود الآجلة للمستلم مباشرة.'
                : 'Instant internal transfer inside the platform with no platform fee; it lands in the recipient futures balance.')
              : (ar
                ? 'سحب fUSDT إلى محفظتك على شبكة Robinhood Chain التجريبية؛ تدفع رسوم الشبكة فقط.'
                : 'Withdraw fUSDT to your wallet on Robinhood Chain; you pay network gas only.')}</p>
            {withdrawMode === 'uid' && (
              <label className="field"><span>UID</span>
                <input className="input" dir="ltr" inputMode="numeric" maxLength={10}
                  placeholder="1234567890" value={withdrawUid}
                  onChange={(e) => setWithdrawUid(e.target.value.replace(/[^0-9]/g, ''))} />
              </label>
            )}
            {withdrawMode === 'uid' && isNumericUid(withdrawUid) && (
              <p className="small" style={{ overflowWrap: 'anywhere' }}>
                {withdrawUidAddr
                  ? <>{ar ? 'محفظة المستلم: ' : 'Recipient wallet: '}
                    <b className="mono num" dir="ltr">{withdrawUidAddr}</b></>
                  : (ar
                    ? 'جارٍ البحث عن UID… إن لم يظهر فالمحفظة بلا نشاط على المنصة بعد.'
                    : 'Looking up UID… if it does not resolve, that wallet has no platform activity yet.')}
              </p>
            )}
            <label className="field"><span>{t('futuresWithdraw')} (USDT)</span>
              <span className="row">
                <input className="input grow" dir="ltr" inputMode="decimal" placeholder="0.0"
                  value={withdrawInput} onChange={(e) => setWithdrawInput(e.target.value)} />
                <button type="button" className="btn sm"
                  onClick={() => setWithdrawInput(String(Math.floor(balance * 100) / 100))}>
                  {t('max')}</button>
              </span></label>
            <div className="kv"><span className="k">{ar ? 'المتاح' : 'Available'}</span>
              <span className="v num">{fmtUsdt(balance)}</span></div>
            <div className="kv"><span className="k">{ar ? 'الرسوم' : 'Fee'}</span>
              <span className="v">{withdrawMode === 'uid'
                ? (ar ? 'مجاني' : 'Free')
                : (ar ? 'رسوم شبكة Robinhood Chain' : 'Robinhood Chain network gas')}</span></div>
            <button type="button" className="btn primary big block"
              disabled={!(Number(withdrawInput) > 0)
                || (withdrawMode === 'uid' && !withdrawUidAddr)}
              onClick={withdraw}>
              {withdrawMode === 'uid'
                ? (ar ? 'سحب عبر UID مجانًا' : 'Withdraw by UID — free')
                : t('futuresWithdraw')}</button>
          </div>
        )}
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3>{t('futuresVolumePoints')}</h3>
        <p className="small muted">{LIVE ? t('futuresVolumeNote') : t('futuresVolumeLocalNote')}</p>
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
        {LIVE && <p className="xs muted" style={{ marginTop: 8 }}>
          {t('futuresVolumeLocalNote')} (+{FUTURES_VOLUME_POINTS_PER_THRESHOLD} / {fmtNum(FUTURES_VOLUME_POINTS_THRESHOLD_USDT, 0)} USDT)</p>}
      </div>
      {!LIVE && address && state.history.length > 0 && (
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
        <b className="num futures-pnl" style={{ color: pnl >= 0 ? 'var(--success)' : 'var(--danger)' }}>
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

/** Live on-chain position: SL/TP are fixed at open (shown read-only),
 *  close is full only. When the contract price has crossed SL/TP a
 *  triggerClose button appears; when the mark reaches the contract
 *  liquidation price (pnl eaten to maintenance margin) a liquidate
 *  button appears. */
function OnchainPositionRow({ pos, mark, onClose }: {
  pos: OnchainPosition; mark: number;
  onClose: (kind: 'close' | 'trigger' | 'liquidate') => void;
}) {
  const { t } = useApp();
  const c = coinOf(pos.symbol);
  const pnl = pos.pnl;
  const roe = pos.margin > 0 ? (pnl / pos.margin) * 100 : 0;
  const slCrossed = pos.stopLoss !== null
    && (pos.isLong ? mark <= pos.stopLoss : mark >= pos.stopLoss);
  const tpCrossed = pos.takeProfit !== null
    && (pos.isLong ? mark >= pos.takeProfit : mark <= pos.takeProfit);
  const liquidatable = pos.liquidationPrice > 0
    && (pos.isLong ? mark <= pos.liquidationPrice : mark >= pos.liquidationPrice);
  return (
    <div className="card" style={{ marginBottom: 12 }}>
      <div className="row wrap">
        <b>{pos.symbol} / USDT</b>
        <span className={`badge ${pos.isLong ? 'live' : 'locked'}`}>
          {pos.isLong ? t('longBtn') : t('shortBtn')} · {pos.leverage}x</span>
        <span className="grow" />
        <b className="num futures-pnl" style={{ color: pnl >= 0 ? 'var(--success)' : 'var(--danger)' }}>
          {fmtUsdt(pnl)} ({roe >= 0 ? '+' : ''}{roe.toFixed(2)}%)</b>
      </div>
      <div className="grid cols-3" style={{ marginTop: 10 }}>
        <div className="kv"><span className="k">{t('entryPrice')}</span>
          <span className="v num">{fmtPrice(pos.entryPrice, c.decimals)}</span></div>
        <div className="kv"><span className="k">{t('markPrice')}</span>
          <span className="v num">{fmtPrice(mark, c.decimals)}</span></div>
        <div className="kv"><span className="k">{t('liqPrice')}</span>
          <span className="v num">{fmtPrice(pos.liquidationPrice, c.decimals)}</span></div>
        <div className="kv"><span className="k">{t('marginLabel')}</span>
          <span className="v num">{fmtUsdt(pos.margin)}</span></div>
        <div className="kv"><span className="k">{t('sizeLabel')}</span>
          <span className="v num">{fmtNum(pos.qty, 6)} {pos.symbol}</span></div>
        <div className="kv"><span className="k">{t('stopLoss')} / {t('takeProfit')}</span>
          <span className="v num">
            {pos.stopLoss !== null ? fmtPrice(pos.stopLoss, c.decimals) : '—'}
            {' / '}
            {pos.takeProfit !== null ? fmtPrice(pos.takeProfit, c.decimals) : '—'}</span></div>
      </div>
      <div className="row wrap" style={{ marginTop: 8 }}>
        {(slCrossed || tpCrossed) && (
          <button type="button" className="btn sm violet" onClick={() => onClose('trigger')}>
            {t('futuresTriggerClose')}</button>
        )}
        {liquidatable && (
          <button type="button" className="btn sm danger" onClick={() => onClose('liquidate')}>
            {t('futuresLiquidate')}</button>
        )}
        <span className="grow" />
        <button type="button" className="btn sm danger" onClick={() => onClose('close')}>
          {t('closePosition')}</button>
      </div>
    </div>
  );
}
