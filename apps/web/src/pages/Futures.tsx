import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '../state/AppContext';
import { useTxConfirm } from '../components/TxConfirm';
import { Empty, Progress, Stat, TestnetBadge } from '../components/ui';
import { fmtNum } from '../lib/format';
import {
  FUTURES_COINS, FUTURES_FAUCET_USDT, FUTURES_MAX_LEVERAGE,
  FUTURES_VOLUME_POINTS_PER_THRESHOLD, FUTURES_VOLUME_POINTS_THRESHOLD_USDT,
  canClaimFaucet, coinOf, faucetReadyAt, feeOf,
  futuresVolumeProgress, isPriceSynced, liquidationPrice,
  notionalOf, qtyOf, slTpError,
  type Direction, type PriceMap,
} from '../lib/futures';
import { CONTRACTS } from '../config';
import { FuturesMarket } from '../components/FuturesMarket';
import { isNumericUid, uidForAddress } from '../lib/uid';
import {
  limitReached, loadLimitOrders, saveLimitOrders, type LimitOrder,
} from '../lib/limitOrders';
import { ensureAllowance, resolveUidOnchain } from '../lib/onchain';
import {
  claimFuturesFaucetOnchain, closeFuturesPositionOnchain,
  closeFuturesPositionPartialOnchain, depositFuturesOnchain,
  fetchFuturesAccount, fetchFuturesMarkets, fetchFuturesMaxLeverage,
  fetchFuturesVersion, liquidateOnchain,
  openFuturesPositionOnchain, setFuturesStopLossTakeProfitOnchain,
  transferFuturesBalanceOnchain, triggerCloseOnchain, usdt6, withdrawFuturesOnchain,
  type FuturesAccount, type OnchainPosition,
} from '../lib/futuresOnchain';
import { fetchLivePrices } from '../lib/marketData';

const fmtPrice = (v: number, decimals: number): string =>
  v.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
const fmtUsdt = (v: number): string =>
  `${v < 0 ? '-' : ''}${fmtNum(Math.abs(v), 2)} USDT`;
// Live PnL ticks every second with the real market: signed, and
// 4 decimals under 100 USDT so small moves are visible instead of
// sitting at "0 USDT" between contract-price syncs.
const fmtPnl = (v: number): string =>
  `${v > 0 ? '+' : v < 0 ? '-' : ''}${fmtNum(Math.abs(v), Math.abs(v) < 100 ? 4 : 2)} USDT`;
const countdown = (ms: number): string => {
  const s = Math.max(0, Math.floor(ms / 1000));
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`;
};

/** Futures section — LuminaFutures contract on Robinhood Chain
 *  Testnet: 20 markets incl. XAU/BTC/ETH with reference prices read
 *  from the contract (polled), balance / faucet (1,000 USDT per 24h)
 *  / positions / volume points all on-chain, and open/close/faucet/
 *  withdraw as real testnet transactions through the confirmation
 *  form. Each open position carries three side-by-side buttons —
 *  stop-loss, take-profit, partial close (quarter/half) — plus the
 *  full close; partial close and SL/TP edit need the v2 contract
 *  (probed via VERSION(), locked with a note on the v1 deployment).
 *  Crossed SL/TP and liquidatable positions get triggerClose /
 *  liquidate buttons. Limit orders are saved on this device per wallet and
 *  execute (with confirmation) once the price reaches the limit. */
export function FuturesPage() {
  const app = useApp();
  const { t, lang, address, toast, errText, addTx, go } = app;
  const ar = lang === 'ar';
  const tx = useTxConfirm();
  const [livePrices, setLivePrices] = useState<PriceMap>({});
  // Real-market last prices (Binance) for every symbol, ticking
  // every 2s so each position card follows the live market next to
  // the contract execution price.
  const [marketPrices, setMarketPrices] = useState<PriceMap>({});
  const [contractVersion, setContractVersion] = useState(1);
  const [account, setAccount] = useState<FuturesAccount | null>(null);
  const [withdrawInput, setWithdrawInput] = useState('');
  const [depositInput, setDepositInput] = useState('');
  const [transferOpen, setTransferOpen] = useState(false);
  // + panel direction: wallet -> Futures (deposit) or Futures ->
  // wallet (withdraw fUSDT), flipped with the ⇄ swap button.
  const [transferDir, setTransferDir] = useState<'toFutures' | 'toWallet'>('toFutures');
  const [transferInput, setTransferInput] = useState('');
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
  const prices: PriceMap = Object.fromEntries(
    FUTURES_COINS.map((c) => [c.symbol, livePrices[c.symbol] ?? c.refPrice]));
  const [symbol, setSymbol] = useState('BTC');
  const [orderType, setOrderType] = useState<'market' | 'limit'>('market');
  const [limitInput, setLimitInput] = useState('');
  const [limitOrders, setLimitOrders] = useState<LimitOrder[]>(() => loadLimitOrders(address));
  useEffect(() => { setLimitOrders(loadLimitOrders(address)); }, [address]);
  const persistLimitOrders = useCallback((next: LimitOrder[]) => {
    setLimitOrders(next);
    if (address) saveLimitOrders(address, next);
  }, [address]);
  const [direction, setDirection] = useState<Direction>('long');
  const [leverage, setLeverage] = useState(10);
  const [marginInput, setMarginInput] = useState('100');
  const [slInput, setSlInput] = useState('');
  const [tpInput, setTpInput] = useState('');
  const [now, setNow] = useState(Date.now());


  // Live market, never blocking the form: contract prices and real
  // market prices poll every 2s on their own (execution price,
  // position marks, live PnL and the live-market row move with
  // them), the heavier account read (balance + positions) polls
  // every 5s, and the leverage cap is read on mount / after a
  // transaction only. Every read is fire-and-forget with an
  // in-flight guard, so a slow RPC round never stacks polls, never
  // puts the form into a loading state and never disables buttons;
  // a failed poll just keeps the last known values.
  const pricesInFlight = useRef(false);
  const marketInFlight = useRef(false);
  const accountInFlight = useRef(false);
  const refreshPrices = useCallback(async () => {
    if (pricesInFlight.current) return;
    pricesInFlight.current = true;
    try {
      const markets = await fetchFuturesMarkets();
      setLivePrices(Object.fromEntries(markets.map((m) => [m.symbol, m.price])));
    } catch { /* keep last known prices */ }
    finally { pricesInFlight.current = false; }
  }, []);
  const refreshMarket = useCallback(async () => {
    if (marketInFlight.current) return;
    marketInFlight.current = true;
    try {
      const live = await fetchLivePrices(FUTURES_COINS.map((c) => c.symbol));
      if (Object.keys(live).length) {
        setMarketPrices((prev) => ({ ...prev, ...live }));
      }
    } catch { /* keep last known market prices */ }
    finally { marketInFlight.current = false; }
  }, []);
  const refreshAccount = useCallback(async () => {
    if (!address) { setAccount(null); return; }
    if (accountInFlight.current) return;
    accountInFlight.current = true;
    try { setAccount(await fetchFuturesAccount(address)); }
    catch { /* keep last known account state */ }
    finally { accountInFlight.current = false; }
  }, [address]);
  // Full refresh (mount, wallet switch, after every transaction):
  // all reads in parallel instead of one awaited after another.
  const refreshLive = useCallback(async () => {
    await Promise.all([
      fetchFuturesMaxLeverage().then(setContractMaxLev).catch(() => { /* keep cap */ }),
      fetchFuturesVersion().then(setContractVersion).catch(() => { /* keep v1 */ }),
      refreshPrices(),
      refreshMarket(),
      refreshAccount(),
    ]);
  }, [refreshPrices, refreshMarket, refreshAccount]);
  useEffect(() => {
    void refreshLive();
    const visible = () => document.visibilityState === 'visible';
    const priceId = setInterval(() => {
      if (visible()) void refreshPrices();
    }, 2_000);
    // Real-market feed every second: position PnL/ROE and the
    // live-price row tick with it, like Binance.
    const marketId = setInterval(() => {
      if (visible()) void refreshMarket();
    }, 1_000);
    const acctId = setInterval(() => { if (visible()) void refreshAccount(); }, 5_000);
    const tick = setInterval(() => setNow(Date.now()), 1_000);
    return () => { clearInterval(priceId); clearInterval(marketId); clearInterval(acctId); clearInterval(tick); };
  }, [refreshLive, refreshPrices, refreshMarket, refreshAccount]);

  const maxLeverage = contractMaxLev;
  useEffect(() => { if (leverage > maxLeverage) setLeverage(maxLeverage); }, [leverage, maxLeverage]);
  const coin = coinOf(symbol);
  const price = prices[symbol] ?? coin.refPrice;
  const limitPrice = Number(limitInput) || 0;
  const isLimit = orderType === 'limit';
  // Market order fills at the LIVE market price: the entry preview
  // (qty, liquidation estimate, SL/TP validity) is priced off the
  // live feed, and opening is blocked while the contract execution
  // price has not synced to live (see isPriceSynced) so the fill
  // can never be an old reference price. A limit order is priced
  // at its limit.
  const livePrice = marketPrices[symbol] ?? 0;
  const priceSynced = isPriceSynced(livePrice, price);
  const entryPrice = isLimit && limitPrice > 0 ? limitPrice
    : livePrice > 0 ? livePrice : price;
  const margin = Math.max(0, Number(marginInput) || 0);
  const notional = notionalOf(margin, leverage);
  const openFee = feeOf(notional);
  const qty = qtyOf(margin, leverage, entryPrice);
  const sl = slInput.trim() === '' ? null : Number(slInput);
  const tp = tpInput.trim() === '' ? null : Number(tpInput);
  const slTpErr = (sl !== null && !Number.isFinite(sl)) || (tp !== null && !Number.isFinite(tp))
    ? 'INVALID_SL' : slTpError(direction, entryPrice, sl, tp);
  const estLiq = margin > 0 && qty > 0
    ? liquidationPrice(direction, margin, entryPrice, qty) : 0;
  const balance = account?.balance ?? 0;
  // Margin promised to open limit orders is not available twice.
  const reserved = limitOrders.reduce(
    (a, o) => a + o.margin + feeOf(notionalOf(o.margin, o.leverage)), 0);
  const available = Math.max(0, balance - reserved);
  const canOpen = !!address && margin > 0 && margin + openFee <= available && !slTpErr
    && (isLimit ? limitPrice > 0 : priceSynced);

  const livePositions = account?.positions ?? [];
  // PnL ticking every second with the REAL market price (Binance
  // feed), not the contract price: the contract price only moves
  // when the keeper syncs it, so PnL marked to it sat frozen at
  // 0 between syncs. qty x (live - entry), signed by direction,
  // loss capped at the isolated margin. Settlement still happens
  // at the contract price, which the keeper keeps synced to live;
  // before the feed answers, fall back to the contract mark.
  const livePnlOf = (pos: OnchainPosition): number => {
    const mark = marketPrices[pos.symbol] ?? prices[pos.symbol];
    if (!mark || pos.qty <= 0) return pos.pnl;
    const raw = pos.qty * (mark - pos.entryPrice) * (pos.isLong ? 1 : -1);
    return Math.max(-pos.margin, raw);
  };
  const marginUsed = livePositions.reduce((a, p) => a + p.margin, 0);
  const uPnl = livePositions.reduce((a, p) => a + livePnlOf(p), 0);
  const equity = balance + marginUsed + uPnl;
  const volProgress = futuresVolumeProgress(
    account?.cumulativeVolume ?? 0, account?.volumePoints ?? 0);
  const faucetReady = canClaimFaucet(account?.lastFaucetAt ?? 0, now);
  const faucetWait = faucetReadyAt(account?.lastFaucetAt ?? 0) - now;

  const claimFaucet = () => {
    if (!address) { go('settings'); return; }
    if (!faucetReady) return;
    tx.confirm({
      title: t('futuresFaucet'),
      // Only the claim itself: +1,000 USDT, no extra rows.
      minimal: true,
      to: CONTRACTS.futures,
      rows: [
        [t('futuresClaim'), `+${FUTURES_FAUCET_USDT.toLocaleString('en-US')} USDT`],
      ],
      feeLabel: t('fee'), feeText: '0 USDT',
      networkFee: t('gasPaidInEth'),
      total: `+${FUTURES_FAUCET_USDT.toLocaleString('en-US')} USDT`,
      after: () => { void refreshLive(); },
      action: async () => {
        const h = await claimFuturesFaucetOnchain();
        addTx(`${t('futuresFaucet')} +${FUTURES_FAUCET_USDT} USDT`, h);
        toast(t('success'), 'ok');
        return h;
      },
    });
  };

  // Market order (form) or execution of a reached limit order: both
  // fill at the live market price. On-chain execution uses the
  // contract price, which the oracle keeper syncs to live; if the
  // two diverge the open is refused here (and re-checked fresh
  // inside the confirm action) instead of filling at a stale price.
  const openPos = (order?: LimitOrder) => {
    if (!address) { go('settings'); return; }
    const oSymbol = order?.symbol ?? symbol;
    const oCoin = coinOf(oSymbol);
    const oDirection = order?.direction ?? direction;
    const oMargin = order?.margin ?? margin;
    const oLeverage = order?.leverage ?? leverage;
    const oSl = order ? order.stopLoss : sl;
    const oTp = order ? order.takeProfit : tp;
    const oContractPrice = prices[oSymbol] ?? oCoin.refPrice;
    const oPrice = marketPrices[oSymbol] ?? 0;
    if (!isPriceSynced(oPrice, oContractPrice)) {
      toast(ar
        ? `سعر العقد (${fmtPrice(oContractPrice, oCoin.decimals)} USDT) لسه ما اتزامنش مع السعر اللحظي (${oPrice > 0 ? fmtPrice(oPrice, oCoin.decimals) : '…'} USDT)، فالفتح واقف عشان ما تدخلش بسعر قديم. جرّب تاني بعد المزامنة.`
        : `The contract price (${fmtPrice(oContractPrice, oCoin.decimals)} USDT) has not synced with the live price (${oPrice > 0 ? fmtPrice(oPrice, oCoin.decimals) : '…'} USDT) yet, so opening is paused rather than filling at a stale price. Try again after the sync.`, 'err');
      void refreshLive();
      return;
    }
    const oNotional = notionalOf(oMargin, oLeverage);
    const oFee = feeOf(oNotional);
    const oQty = qtyOf(oMargin, oLeverage, oPrice);
    const oLiq = oMargin > 0 && oQty > 0
      ? liquidationPrice(oDirection, oMargin, oPrice, oQty) : 0;
    const oSlTpErr = slTpError(oDirection, oPrice, oSl, oTp);
    // A limit order's own reserved margin counts toward itself.
    const oAvailable = order ? available + oMargin + oFee : available;
    if (oMargin <= 0 || oMargin + oFee > oAvailable || oSlTpErr) {
      toast(oSlTpErr ? errText(new Error(oSlTpErr)) : t('futuresInsufficient'), 'err');
      return;
    }
    const dirLabel = oDirection === 'long' ? t('longBtn') : t('shortBtn');
    tx.confirm({
      title: `${t('openPosition')} · ${oSymbol}`,
      to: CONTRACTS.futures,
      rows: [
        [ar ? 'نوع الطلب' : 'Order type', order
          ? (ar ? 'طلب حدي' : 'Limit order') : (ar ? 'طلب سوق' : 'Market order')],
        ...(order ? [[ar ? 'السعر الحدي' : 'Limit price',
          `${fmtPrice(order.limitPrice, oCoin.decimals)} USDT`] as [string, string]] : []),
        [t('directionLabel'), dirLabel],
        [ar ? 'السعر اللحظي (الدخول)' : 'Live price (entry)', `${fmtPrice(oPrice, oCoin.decimals)} USDT`],
        [ar ? 'سعر تنفيذ العقد' : 'Contract execution price', `${fmtPrice(oContractPrice, oCoin.decimals)} USDT`],
        [t('leverage'), `${oLeverage}x`],
        [t('marginLabel'), fmtUsdt(oMargin)],
        [t('notional'), fmtUsdt(oNotional)],
        [t('sizeLabel'), `${fmtNum(oQty, 6)} ${oSymbol}`],
        [t('liqPrice'), `${fmtPrice(oLiq, oCoin.decimals)} USDT`],
        [t('stopLoss'), oSl !== null ? `${fmtPrice(oSl, oCoin.decimals)} USDT` : '—'],
        [t('takeProfit'), oTp !== null ? `${fmtPrice(oTp, oCoin.decimals)} USDT` : '—'],
        [t('openFee'), fmtUsdt(oFee)],
        [t('futuresVolume'), fmtUsdt(oNotional)],
      ],
      feeLabel: t('openFee'), feeText: fmtUsdt(oFee),
      networkFee: t('gasPaidInEth'),
      total: fmtUsdt(oMargin + oFee),
      after: () => { void refreshLive(); },
      action: async () => {
        // Re-check fresh at send time: the fill must still be the
        // live price the user just confirmed, not a drifted one.
        const [freshLive, freshMarkets] = await Promise.all([
          fetchLivePrices([oSymbol]).catch(() => ({} as PriceMap)),
          fetchFuturesMarkets().catch(() => []),
        ]);
        const freshContract = freshMarkets.find((m) => m.symbol === oSymbol)?.price
          ?? oContractPrice;
        if (!isPriceSynced(freshLive[oSymbol] ?? 0, freshContract)) {
          throw new Error(ar
            ? 'السعر اتحرك أو سعر العقد لسه ما اتزامنش مع اللحظي، فالمعاملة ما اتبعتتش. حدّث وجرّب تاني.'
            : 'The price moved or the contract price has not synced with the live price, so the transaction was not sent. Refresh and try again.');
        }
        const h = await openFuturesPositionOnchain({
          symbol: oSymbol, isLong: oDirection === 'long', margin: oMargin,
          leverage: oLeverage, stopLoss: oSl, takeProfit: oTp,
        });
        if (order) {
          persistLimitOrders(limitOrders.filter((x) => x.id !== order.id));
        }
        addTx(`${t('navFutures')} ${t('openPosition')} ${oSymbol} ${dirLabel}`, h);
        toast(t('positionOpened'), 'ok');
        return h;
      },
    });
  };

  // Place a limit order: saved on this device for this wallet, listed
  // under Open Orders, executable once the price reaches the limit.
  const placeLimitOrder = () => {
    if (!address) { go('settings'); return; }
    if (!canOpen) {
      toast(slTpErr ? errText(new Error(slTpErr))
        : limitPrice <= 0
          ? (ar ? 'اكتب السعر الحدي أولًا.' : 'Enter the limit price first.')
          : t('futuresInsufficient'), 'err');
      return;
    }
    const order: LimitOrder = {
      id: `${Date.now()}-${Math.random()}`, symbol, direction,
      limitPrice, margin, leverage, stopLoss: sl, takeProfit: tp,
      createdAt: Date.now(),
    };
    persistLimitOrders([order, ...limitOrders].slice(0, 50));
    toast(ar
      ? 'تم وضع الطلب الحدي. سيظهر في الأوامر المفتوحة، ونفّذه عندما يصل السعر إلى حدّك.'
      : 'Limit order placed. It is listed under Open Orders; execute it when the price reaches your limit.', 'ok');
  };

  // Close paths: full close only (the contract has no partial
  // close / add-margin / SL-TP edit). triggerClose executes a
  // crossed stop-loss/take-profit; liquidate settles a position at
  // maintenance margin. All are real Robinhood Chain transactions.
  const liveClose = (pos: OnchainPosition, kind: 'close' | 'trigger' | 'liquidate') => {
    const mark = prices[pos.symbol] ?? pos.entryPrice;
    const pnlNow = livePnlOf(pos);
    const c = coinOf(pos.symbol);
    const dirLabel = pos.isLong ? t('longBtn') : t('shortBtn');
    const closeFee = kind === 'liquidate' ? 0 : feeOf(pos.qty * mark);
    const title = kind === 'trigger' ? t('futuresTriggerClose')
      : kind === 'liquidate' ? t('futuresLiquidate') : t('closePosition');
    tx.confirm({
      title: `${title} · ${pos.symbol}`,
      to: CONTRACTS.futures,
      rows: [
        [t('directionLabel'), dirLabel],
        [t('entryPrice'), `${fmtPrice(pos.entryPrice, c.decimals)} USDT`],
        [t('markPrice'), `${fmtPrice(mark, c.decimals)} USDT`],
        ...(marketPrices[pos.symbol]
          ? [[ar ? 'السعر اللحظي' : 'Live price', `${fmtPrice(marketPrices[pos.symbol]!, c.decimals)} USDT`] as [string, string]]
          : []),
        [t('marginLabel'), fmtUsdt(pos.margin)],
        [t('pnlLabel'), fmtUsdt(pnlNow)],
        [t('closeFee'), fmtUsdt(closeFee)],
        [t('futuresVolume'), fmtUsdt(pos.margin * pos.leverage)],
      ],
      feeLabel: t('closeFee'), feeText: fmtUsdt(closeFee),
      networkFee: t('gasPaidInEth'),
      total: fmtUsdt(Math.max(0, pos.margin + pnlNow - closeFee)),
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

  // Partial close (quarter / half): the closed slice settles at the
  // contract price with its own fee; the rest stays open.
  const partialClose = (pos: OnchainPosition, fractionBps: number) => {
    const mark = prices[pos.symbol] ?? pos.entryPrice;
    const c = coinOf(pos.symbol);
    const frac = fractionBps / 10_000;
    const marginClosed = pos.margin * frac;
    const pnlSlice = livePnlOf(pos) * frac;
    const closeFee = feeOf(pos.qty * frac * mark);
    const pct = Math.round(frac * 100);
    tx.confirm({
      title: `${ar ? 'إغلاق جزئي' : 'Partial close'} ${pct}% · ${pos.symbol}`,
      to: CONTRACTS.futures,
      rows: [
        [ar ? 'نسبة الإغلاق' : 'Close fraction', `${pct}%`],
        [t('entryPrice'), `${fmtPrice(pos.entryPrice, c.decimals)} USDT`],
        [t('markPrice'), `${fmtPrice(mark, c.decimals)} USDT`],
        ...(marketPrices[pos.symbol]
          ? [[ar ? 'السعر اللحظي' : 'Live price', `${fmtPrice(marketPrices[pos.symbol]!, c.decimals)} USDT`] as [string, string]]
          : []),
        [ar ? 'هامش يُغلق' : 'Margin closed', fmtUsdt(marginClosed)],
        [ar ? 'هامش يتبقى' : 'Margin remaining', fmtUsdt(pos.margin - marginClosed)],
        [t('pnlLabel'), fmtUsdt(pnlSlice)],
        [t('closeFee'), fmtUsdt(closeFee)],
      ],
      feeLabel: t('closeFee'), feeText: fmtUsdt(closeFee),
      networkFee: t('gasPaidInEth'),
      total: fmtUsdt(Math.max(0, marginClosed + pnlSlice - closeFee)),
      after: () => { void refreshLive(); },
      action: async () => {
        const h = await closeFuturesPositionPartialOnchain(pos.id, fractionBps);
        addTx(`${t('navFutures')} ${ar ? 'إغلاق جزئي' : 'Partial close'} ${pct}% ${pos.symbol}`, h);
        toast(ar ? 'تم الإغلاق الجزئي، وباقي الصفقة مفتوح.' : 'Partially closed; the rest stays open.', 'ok');
        return h;
      },
    });
  };

  // Edit stop-loss or take-profit on an open position; the other
  // leg is preserved, null clears the edited leg.
  const editSlTp = (pos: OnchainPosition, kind: 'sl' | 'tp', value: number | null) => {
    const mark = prices[pos.symbol] ?? pos.entryPrice;
    const c = coinOf(pos.symbol);
    const nextSl = kind === 'sl' ? value : pos.stopLoss;
    const nextTp = kind === 'tp' ? value : pos.takeProfit;
    const err = slTpError(pos.isLong ? 'long' : 'short', mark, nextSl, nextTp);
    if (err) { toast(errText(new Error(err)), 'err'); return; }
    const fmtLeg = (v: number | null) => (v !== null ? `${fmtPrice(v, c.decimals)} USDT` : '—');
    tx.confirm({
      title: `${kind === 'sl' ? t('stopLoss') : t('takeProfit')} · ${pos.symbol}`,
      to: CONTRACTS.futures,
      rows: [
        [t('entryPrice'), `${fmtPrice(pos.entryPrice, c.decimals)} USDT`],
        [t('markPrice'), `${fmtPrice(mark, c.decimals)} USDT`],
        ...(marketPrices[pos.symbol]
          ? [[ar ? 'السعر اللحظي' : 'Live price', `${fmtPrice(marketPrices[pos.symbol]!, c.decimals)} USDT`] as [string, string]]
          : []),
        [t('stopLoss'), `${fmtLeg(pos.stopLoss)} → ${fmtLeg(nextSl)}`],
        [t('takeProfit'), `${fmtLeg(pos.takeProfit)} → ${fmtLeg(nextTp)}`],
      ],
      feeLabel: t('fee'), feeText: '0 USDT',
      networkFee: t('gasPaidInEth'),
      total: fmtLeg(value),
      after: () => { void refreshLive(); },
      action: async () => {
        const h = await setFuturesStopLossTakeProfitOnchain(pos.id, nextSl, nextTp);
        addTx(`${t('navFutures')} ${kind === 'sl' ? t('stopLoss') : t('takeProfit')} ${pos.symbol}`, h);
        toast(ar ? 'تم تحديث الصفقة.' : 'Position updated.', 'ok');
        return h;
      },
    });
  };

  // Wallet USDT (fUSDT on-chain balance, shown in the wallet page too)
  // vs the futures balance inside the LuminaFutures contract.
  const walletUsdtRaw = app.onchainBalances?.USDT ?? null;
  const walletUsdt = walletUsdtRaw !== null ? Number(walletUsdtRaw) / 1e6 : null;

  // + panel transfer, either direction (⇄ flips it): wallet ->
  // Futures deposits fUSDT (approve + deposit); Futures -> wallet
  // withdraws fUSDT back to the wallet (withdrawFuturesOnchain).
  // Balances, max and the button all follow the chosen direction;
  // both paths go through the same confirmation form.
  const transferToFutures = transferDir === 'toFutures';
  const transferFromMax = transferToFutures ? walletUsdt : balance;
  const transferAmount = Number(transferInput) || 0;
  const transfer = () => {
    if (!address) { go('settings'); return; }
    if (transferAmount <= 0 || transferFromMax === null
      || transferAmount > transferFromMax) {
      toast(ar
        ? 'المبلغ أكبر من الرصيد المتاح في جهة الإرسال، أو غير صالح.'
        : 'Amount exceeds the available balance on the sending side, or is invalid.', 'err');
      return;
    }
    const amount = transferAmount;
    const walletLabel = ar ? 'محفظتي (USDT)' : 'My wallet (USDT)';
    tx.confirm({
      title: transferToFutures
        ? (ar ? 'نقل USDT إلى العقود الآجلة' : 'Transfer USDT to Futures')
        : (ar ? 'سحب USDT إلى المحفظة' : 'Withdraw USDT to wallet'),
      to: CONTRACTS.futures,
      rows: [
        [ar ? 'المبلغ' : 'Amount', fmtUsdt(amount)],
        [ar ? 'من' : 'From', transferToFutures ? walletLabel : t('futuresBalance')],
        [ar ? 'إلى' : 'To', transferToFutures ? t('futuresBalance') : walletLabel],
        [walletLabel, walletUsdt !== null ? fmtUsdt(walletUsdt) : '…'],
        [t('futuresBalance'), fmtUsdt(balance)],
        [ar ? 'الرسوم' : 'Fee', ar
          ? 'رسوم شبكة Robinhood Chain فقط'
          : 'Robinhood Chain network gas only'],
      ],
      feeLabel: t('fee'), feeText: '0 USDT',
      networkFee: t('gasPaidInEth'),
      total: fmtUsdt(amount),
      after: () => { void refreshLive(); },
      action: async () => {
        let h: string;
        if (transferToFutures) {
          await ensureAllowance('USDT', address, CONTRACTS.futures, usdt6(amount));
          h = await depositFuturesOnchain(amount);
        } else {
          h = await withdrawFuturesOnchain(amount);
        }
        addTx(transferToFutures
          ? `${ar ? 'نقل إلى العقود الآجلة' : 'Transfer to Futures'} ${fmtUsdt(amount)}`
          : `${ar ? 'سحب إلى المحفظة' : 'Withdraw to wallet'} ${fmtUsdt(amount)}`, h);
        toast(t('success'), 'ok');
        setTransferInput('');
        return h;
      },
    });
  };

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
          <TestnetBadge /></div>
        <p>{t('futuresNote')}</p>
      </div>
      {tx.element}
      <div className="grid cols-4 stats" style={{ marginBottom: 16 }}>
        <Stat k={t('futuresBalance')} v={address ? fmtUsdt(balance) : '—'} />
        <Stat k={t('futuresEquity')} v={address ? fmtUsdt(equity) : '—'} />
        <Stat k={t('futuresMarginUsed')} v={address ? fmtUsdt(marginUsed) : '—'} />
        <Stat k={t('pnlLabel')} v={address ? fmtPnl(uPnl) : '—'} />
      </div>

      <div className="card bn-card">
        <FuturesMarket symbol={symbol} contractPrice={price} prices={prices} ar={ar}
          onSelect={(sym) => { setSymbol(sym); setSlInput(''); setTpInput(''); setLimitInput(''); }}
          positions={(

        <div className="bn-positions">
          <div className="bn-tabs">
            <span className="bn-tab active">{t('positionsTitle')} ({livePositions.length})</span>
            <span className="bn-tab">{ar ? 'الأوامر المفتوحة' : 'Open Orders'} ({address ? limitOrders.length : 0})</span>
          </div>
          {!address || livePositions.length === 0
            ? <Empty text={t('futuresNoPositions')} />
            : livePositions.map((pos) => (
              <OnchainPositionRow key={pos.id.toString()} pos={pos}
                mark={prices[pos.symbol] ?? pos.entryPrice} pnl={livePnlOf(pos)}
                livePrice={marketPrices[pos.symbol] ?? null}
                controlsLocked={contractVersion < 2}
                onClose={(kind) => liveClose(pos, kind)}
                onPartial={(bps) => partialClose(pos, bps)}
                onEditSlTp={(kind, value) => editSlTp(pos, kind, value)} />
            ))}
          {address && limitOrders.length > 0 && (
            <div style={{ marginTop: 14 }}>
              <h3 style={{ margin: '0 0 8px' }}>
                {ar ? 'الأوامر المفتوحة · طلبات حدية' : 'Open Orders · Limit orders'}
              </h3>
              {limitOrders.map((o) => {
                const oCoin = coinOf(o.symbol);
                // Reached is judged on the live market price; the
                // execution itself is divergence-guarded in openPos.
                const oPrice = marketPrices[o.symbol] ?? prices[o.symbol] ?? oCoin.refPrice;
                const reached = limitReached(o, oPrice);
                return (
                  <div key={o.id} className="card" style={{ marginBottom: 12 }}>
                    <div className="row wrap">
                      <b dir="ltr">{o.symbol}/USDT</b>
                      <span className={`badge ${o.direction === 'long' ? 'live' : 'locked'}`}>
                        {o.direction === 'long' ? t('longBtn') : t('shortBtn')} · {o.leverage}x</span>
                      <span className={`badge ${reached ? 'live' : 'warn'}`}>
                        {reached
                          ? (ar ? 'وصل السعر إلى حدّك' : 'Limit reached')
                          : (ar ? 'في الانتظار' : 'Waiting')}</span>
                    </div>
                    <div className="grid cols-3" style={{ marginTop: 10 }}>
                      <div className="kv"><span className="k">{ar ? 'السعر الحدي' : 'Limit price'}</span>
                        <span className="v num">{fmtPrice(o.limitPrice, oCoin.decimals)} USDT</span></div>
                      <div className="kv"><span className="k">{ar ? 'السعر الآن' : 'Price now'}</span>
                        <span className="v num">{fmtPrice(oPrice, oCoin.decimals)} USDT</span></div>
                      <div className="kv"><span className="k">{t('marginLabel')}</span>
                        <span className="v num">{fmtUsdt(o.margin)}</span></div>
                    </div>
                    <div className="row wrap" style={{ marginTop: 8 }}>
                      <button type="button" className="btn sm primary" disabled={!reached}
                        onClick={() => openPos(o)}>
                        {ar ? 'تنفيذ الطلب الحدي' : 'Execute limit order'}</button>
                      <span className="grow" />
                      <button type="button" className="btn sm danger"
                        onClick={() => persistLimitOrders(
                          limitOrders.filter((x) => x.id !== o.id))}>
                        {ar ? 'إلغاء الطلب' : 'Cancel order'}</button>
                    </div>
                  </div>
                );
              })}
              <p className="small muted">{ar
                ? 'الطلب الحدي محفوظ على هذا الجهاز لمحفظتك، ولا يخصم الهامش إلا عند التنفيذ بمعاملة تأكيد منك عندما يصل السعر إلى حدّك.'
                : 'A limit order is saved on this device for your wallet; margin is only taken when you execute it with a confirmation transaction after the price reaches your limit.'}</p>
            </div>
          )}
        </div>
          )}>

          <div className="bn-side" role="group"
            aria-label={ar ? 'نوع الطلب' : 'Order type'} style={{ marginBottom: 8 }}>
            <button type="button"
              className={`bn-side-btn long${orderType === 'market' ? ' active' : ''}`}
              aria-pressed={orderType === 'market'}
              onClick={() => setOrderType('market')}>
              {ar ? 'طلب سوق' : 'Market'}</button>
            <button type="button"
              className={`bn-side-btn short${orderType === 'limit' ? ' active' : ''}`}
              aria-pressed={orderType === 'limit'}
              onClick={() => {
                setOrderType('limit');
                if (!limitInput) setLimitInput(String(price));
              }}>
              {ar ? 'طلب حدي' : 'Limit'}</button>
          </div>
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
          {maxLeverage < FUTURES_MAX_LEVERAGE && (
            <p className="small muted">{ar
              ? `العقد المنشور حاليًا حدّه ${maxLeverage}x؛ رافعة 150x تفتح تلقائيًا بعد إعادة نشر العقد المحدّث.`
              : `The deployed contract currently caps leverage at ${maxLeverage}x; 150x unlocks automatically after the updated contract is redeployed.`}</p>
          )}
          <div className="bn-avail">
            <span>{ar ? 'متاح' : 'Available'}</span>
            <span className="bn-avail-value">
              <b className="num" dir="ltr">{address ? fmtUsdt(available) : '— USDT'}</b>
              <button type="button" className="bn-transfer-plus" aria-expanded={transferOpen}
                aria-label={ar ? 'تحويل USDT بين المحفظة والعقود الآجلة' : 'Transfer USDT between wallet and Futures'}
                title={ar ? 'تحويل بين المحفظة والعقود الآجلة' : 'Transfer between wallet and Futures'}
                onClick={() => (address ? setTransferOpen((v) => !v) : go('settings'))}>+</button>
            </span>
          </div>
          {transferOpen && address && (
            <div className="bn-transfer-panel">
              <b>{transferToFutures
                ? (ar ? 'تحويل من المحفظة إلى العقود الآجلة' : 'Transfer from wallet to Futures')
                : (ar ? 'تحويل من العقود الآجلة إلى المحفظة' : 'Transfer from Futures to wallet')}</b>
              <div className="bn-transfer-route">
                <div className="bn-transfer-side">
                  <span className="k">{ar ? 'من' : 'From'} · {transferToFutures
                    ? (ar ? 'محفظتي (USDT)' : 'My wallet (USDT)') : t('futuresBalance')}</span>
                  <span className="v num" dir="ltr">{transferToFutures
                    ? (walletUsdt !== null ? fmtUsdt(walletUsdt) : '…')
                    : fmtUsdt(balance)}</span>
                </div>
                <button type="button" className="bn-transfer-swap"
                  aria-label={ar ? 'تبديل اتجاه التحويل' : 'Swap transfer direction'}
                  title={ar ? 'تبديل الاتجاه' : 'Swap direction'}
                  onClick={() => setTransferDir((d) => (d === 'toFutures' ? 'toWallet' : 'toFutures'))}>
                  ⇄</button>
                <div className="bn-transfer-side">
                  <span className="k">{ar ? 'إلى' : 'To'} · {transferToFutures
                    ? t('futuresBalance')
                    : (ar ? 'محفظتي (USDT)' : 'My wallet (USDT)')}</span>
                  <span className="v num" dir="ltr">{transferToFutures
                    ? fmtUsdt(balance)
                    : (walletUsdt !== null ? fmtUsdt(walletUsdt) : '…')}</span>
                </div>
              </div>
              <label className="field"><span>{ar ? 'مبلغ التحويل (USDT)' : 'Transfer amount (USDT)'}</span>
                <span className="row">
                  <input className="input grow" dir="ltr" inputMode="decimal" placeholder="0.0"
                    value={transferInput} onChange={(e) => setTransferInput(e.target.value)} />
                  <button type="button" className="btn sm" disabled={transferFromMax === null}
                    onClick={() => setTransferInput(
                      String(Math.floor((transferFromMax ?? 0) * 100) / 100))}>
                    {t('max')}</button>
                </span></label>
              <p className="small muted">{transferToFutures
                ? (ar
                  ? 'يُعتمد عقد العقود الآجلة ثم يُودع USDT من محفظتك في رصيد العقود الآجلة.'
                  : 'Approves the futures contract, then deposits USDT from your wallet into your futures balance.')
                : (ar
                  ? 'يُسحب USDT من رصيد العقود الآجلة إلى محفظتك مباشرة، وتدفع رسوم الشبكة فقط.'
                  : 'Withdraws USDT from your futures balance straight to your wallet; you pay network gas only.')}</p>
              <button type="button" className="btn primary big block"
                disabled={!(transferAmount > 0) || transferFromMax === null
                  || transferAmount > transferFromMax}
                onClick={transfer}>
                {transferToFutures
                  ? (ar ? 'تحويل USDT إلى العقود الآجلة' : 'Transfer USDT to Futures')
                  : (ar ? 'سحب USDT إلى المحفظة' : 'Withdraw USDT to wallet')}</button>
            </div>
          )}
          <label className="field" style={{ marginTop: 8 }}><span>{t('marginLabel')} (USDT)</span>
            <span className="row">
              <input className="input grow" dir="ltr" inputMode="decimal" placeholder="0.0"
                value={marginInput} onChange={(e) => setMarginInput(e.target.value)} />
              {[25, 50, 100].map((pct) => (
                <button key={pct} type="button" className="btn sm" disabled={!address}
                  onClick={() => setMarginInput(String(Math.floor(available * pct / 100)))}>
                  {pct}%</button>
              ))}
            </span></label>
          {reserved > 0 && (
            <p className="small muted">{ar
              ? `محجوز للطلبات الحدية المفتوحة: ${fmtUsdt(reserved)}`
              : `Reserved for open limit orders: ${fmtUsdt(reserved)}`}</p>
          )}
          {isLimit && (
            <label className="field" style={{ marginTop: 8 }}>
              <span>{ar ? 'السعر الحدي (USDT)' : 'Limit price (USDT)'}</span>
              <span className="row">
                <input className="input grow" dir="ltr" inputMode="decimal" placeholder="0.0"
                  value={limitInput} onChange={(e) => setLimitInput(e.target.value)}
                  aria-label={ar ? 'السعر الحدي' : 'Limit price'} />
                <button type="button" className="btn sm"
                  onClick={() => setLimitInput(String(livePrice > 0 ? livePrice : price))}>
                  {ar ? 'السعر الآن' : 'Price now'}</button>
              </span>
              <span className="small muted">{ar
                ? `السعر اللحظي الآن ${fmtPrice(livePrice > 0 ? livePrice : price, coin.decimals)} USDT. يُنفَّذ الطلب عندما ${direction === 'long' ? 'ينزل السعر اللحظي إلى حدّك أو أقل' : 'يصعد السعر اللحظي إلى حدّك أو أكثر'}، بتأكيد منك.`
                : `Live price now ${fmtPrice(livePrice > 0 ? livePrice : price, coin.decimals)} USDT. The order executes when the live price ${direction === 'long' ? 'falls to your limit or below' : 'rises to your limit or above'}, with your confirmation.`}</span>
            </label>
          )}
          <div className="grid cols-2">
            <label className="field"><span>{t('stopLoss')} (USDT)</span>
              <input className="input" dir="ltr" inputMode="decimal" placeholder="—"
                value={slInput} onChange={(e) => setSlInput(e.target.value)} /></label>
            <label className="field"><span>{t('takeProfit')} (USDT)</span>
              <input className="input" dir="ltr" inputMode="decimal" placeholder="—"
                value={tpInput} onChange={(e) => setTpInput(e.target.value)} /></label>
          </div>
          <div className="row wrap" style={{ gap: 6 }}>
            <span className="small muted">{ar
              ? `هامش معزول · ${isLimit ? 'طلب حدي' : 'طلب سوق'} · وقف الخسارة وجني الأرباح يتعدّلان من الصفقة`
              : `Isolated margin · ${isLimit ? 'Limit order' : 'Market order'} · SL/TP editable on the position`}</span>
          </div>
          {slTpErr && <p className="small danger">{errText(new Error(slTpErr))}</p>}
          {!isLimit && !priceSynced && (
            <p className="small danger">{livePrice > 0
              ? (ar
                ? `طلب السوق بيلقط السعر اللحظي ${fmtPrice(livePrice, coin.decimals)} USDT، وسعر تنفيذ العقد ${fmtPrice(price, coin.decimals)} USDT لسه ما اتزامنش معاه، فالفتح واقف مؤقتًا عشان ما تدخلش بسعر قديم.`
                : `A market order fills at the live price ${fmtPrice(livePrice, coin.decimals)} USDT; the contract execution price ${fmtPrice(price, coin.decimals)} USDT has not synced to it yet, so opening is paused rather than filling at a stale price.`)
              : (ar
                ? 'جاري جلب السعر اللحظي… طلب السوق بيفتح بس لما السعر الحي يوصل ويتزامن مع سعر العقد.'
                : 'Fetching the live price… a market order opens only once the live price is in and synced with the contract price.')}</p>
          )}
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
              disabled={!canOpen}
              onClick={() => (isLimit ? placeLimitOrder() : openPos())}>
              {isLimit
                ? (ar ? 'وضع طلب حدي' : 'Place limit order')
                : (direction === 'long' ? t('longBtn') : t('shortBtn'))}</button>
          )}
          {address && margin > 0 && margin + openFee > available && (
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
        {address && (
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
          +{FUTURES_VOLUME_POINTS_PER_THRESHOLD} / {fmtNum(FUTURES_VOLUME_POINTS_THRESHOLD_USDT, 0)} USDT</p>
      </div>
    </>
  );
}

/** On-chain position card, ticking live: contract mark + PnL from
 *  the 2s price poll, real-market price beside it, and three
 *  side-by-side buttons under the position — stop-loss, take-profit,
 *  partial close (quarter/half) — with the full close next to them.
 *  Partial close and SL/TP edit need the v2 contract; on the v1
 *  deployment the buttons open an honest locked note instead of
 *  sending a transaction that would revert. Crossed SL/TP and
 *  liquidatable positions also get triggerClose / liquidate. */
function OnchainPositionRow({ pos, mark, pnl, livePrice, controlsLocked,
  onClose, onPartial, onEditSlTp }: {
  pos: OnchainPosition; mark: number;
  /** Live PnL at the current mark (ticks with the price poll). */
  pnl: number;
  /** Real-market last price (Binance), null until the feed answers. */
  livePrice: number | null;
  controlsLocked: boolean;
  onClose: (kind: 'close' | 'trigger' | 'liquidate') => void;
  onPartial: (fractionBps: number) => void;
  onEditSlTp: (kind: 'sl' | 'tp', value: number | null) => void;
}) {
  const { t, lang } = useApp();
  const ar = lang === 'ar';
  const c = coinOf(pos.symbol);
  const [panel, setPanel] = useState<'sl' | 'tp' | 'partial' | null>(null);
  const [input, setInput] = useState('');
  const roe = pos.margin > 0 ? (pnl / pos.margin) * 100 : 0;
  const slCrossed = pos.stopLoss !== null
    && (pos.isLong ? mark <= pos.stopLoss : mark >= pos.stopLoss);
  const tpCrossed = pos.takeProfit !== null
    && (pos.isLong ? mark >= pos.takeProfit : mark <= pos.takeProfit);
  const liquidatable = pos.liquidationPrice > 0
    && (pos.isLong ? mark <= pos.liquidationPrice : mark >= pos.liquidationPrice);
  const drift = livePrice !== null && mark > 0
    ? Math.abs(livePrice - mark) / mark : 0;
  const openPanel = (next: 'sl' | 'tp' | 'partial') => {
    setPanel((cur) => (cur === next ? null : next));
    setInput(next === 'sl'
      ? (pos.stopLoss !== null ? String(pos.stopLoss) : '')
      : next === 'tp'
        ? (pos.takeProfit !== null ? String(pos.takeProfit) : '') : '');
  };
  const saveLeg = (kind: 'sl' | 'tp') => {
    const v = Number(input);
    if (!(v > 0)) return;
    setPanel(null);
    onEditSlTp(kind, v);
  };
  const lockedNote = ar
    ? '🔒 الإغلاق الجزئي وتعديل وقف الخسارة وجني الأرباح يفتحان بعد تحديث عقد العقود الآجلة (إعادة نشره من محفظة المالك). الإغلاق الكامل شغال الآن.'
    : '🔒 Partial close and SL/TP editing unlock after the futures contract update is redeployed by the owner wallet. Full close works now.';
  return (
    <div className="card" style={{ marginBottom: 12 }}>
      <div className="row wrap">
        <b>{pos.symbol} / USDT</b>
        <span className={`badge ${pos.isLong ? 'live' : 'locked'}`}>
          {pos.isLong ? t('longBtn') : t('shortBtn')} · {pos.leverage}x</span>
        <span className="grow" />
        <b className="num futures-pnl" style={{ color: pnl >= 0 ? 'var(--success)' : 'var(--danger)' }}>
          {fmtPnl(pnl)} ({roe >= 0 ? '+' : ''}{roe.toFixed(2)}%)</b>
      </div>
      <div className="grid cols-3" style={{ marginTop: 10 }}>
        <div className="kv"><span className="k">{t('entryPrice')}</span>
          <span className="v num">{fmtPrice(pos.entryPrice, c.decimals)}</span></div>
        <div className="kv"><span className="k">{t('markPrice')}</span>
          <span className="v num">{fmtPrice(mark, c.decimals)}</span></div>
        <div className="kv"><span className="k">{ar ? 'سعر السوق لحظيًا' : 'Live market price'}</span>
          <span className="v num">{livePrice !== null ? fmtPrice(livePrice, c.decimals) : '…'}</span></div>
        <div className="kv"><span className="k">{t('liqPrice')}</span>
          <span className="v num">{fmtPrice(pos.liquidationPrice, c.decimals)}</span></div>
        <div className="kv"><span className="k">{t('marginLabel')}</span>
          <span className="v num">{fmtUsdt(pos.margin)}</span></div>
        <div className="kv"><span className="k">{t('sizeLabel')}</span>
          <span className="v num">{fmtNum(pos.qty, 6)} {pos.symbol}</span></div>
        <div className="kv"><span className="k">{t('stopLoss')}</span>
          <span className="v num">
            {pos.stopLoss !== null ? fmtPrice(pos.stopLoss, c.decimals) : '—'}</span></div>
        <div className="kv"><span className="k">{t('takeProfit')}</span>
          <span className="v num">
            {pos.takeProfit !== null ? fmtPrice(pos.takeProfit, c.decimals) : '—'}</span></div>
        <div className="kv"><span className="k">{t('pnlLabel')}</span>
          <span className="v num" style={{ color: pnl >= 0 ? 'var(--success)' : 'var(--danger)' }}>
            {fmtPnl(pnl)}</span></div>
      </div>
      {drift > 0.02 && (
        <p className="small muted" style={{ marginTop: 8 }}>{ar
          ? 'الأرباح والخسائر لحظية بسعر السوق الحي، وسعر تنفيذ العقد لسه ما اتزامنش معاه — الإغلاق بيتنفذ بسعر العقد لحد ما المزامنة التلقائية توصله للحي.'
          : 'PnL is live at the real market price; the contract execution price has not synced to it yet — closing settles at the contract price until the automatic sync brings it to live.'}</p>
      )}
      {/* Three buttons side by side: stop-loss | take-profit | partial close */}
      <div className="bn-pos-actions" role="group"
        aria-label={ar ? 'تعديل الصفقة' : 'Edit position'}>
        <button type="button" className={`btn sm bn-pos-btn${panel === 'sl' ? ' primary' : ''}`}
          aria-expanded={panel === 'sl'} onClick={() => openPanel('sl')}>
          {t('stopLoss')}</button>
        <button type="button" className={`btn sm bn-pos-btn${panel === 'tp' ? ' primary' : ''}`}
          aria-expanded={panel === 'tp'} onClick={() => openPanel('tp')}>
          {t('takeProfit')}</button>
        <button type="button" className={`btn sm bn-pos-btn${panel === 'partial' ? ' primary' : ''}`}
          aria-expanded={panel === 'partial'} onClick={() => openPanel('partial')}>
          {ar ? 'إغلاق جزئي' : 'Partial close'}</button>
      </div>
      {panel !== null && (
        <div className="bn-pos-panel">
          {controlsLocked ? (
            <p className="small muted" style={{ margin: 0 }}>{lockedNote}</p>
          ) : panel === 'partial' ? (
            <>
              <p className="small muted" style={{ marginTop: 0 }}>{ar
                ? 'اقفل جزء من الصفقة دلوقتي وباقيها يفضل مفتوح بنفس سعر الدخول والرافعة.'
                : 'Close part of the position now; the rest stays open at the same entry and leverage.'}</p>
              <div className="bn-pos-actions">
                <button type="button" className="btn sm bn-pos-btn"
                  onClick={() => { setPanel(null); onPartial(2500); }}>
                  {ar ? 'إغلاق الربع 25%' : 'Close quarter 25%'}</button>
                <button type="button" className="btn sm bn-pos-btn"
                  onClick={() => { setPanel(null); onPartial(5000); }}>
                  {ar ? 'إغلاق النصف 50%' : 'Close half 50%'}</button>
                <button type="button" className="btn sm bn-pos-btn ghost"
                  onClick={() => setPanel(null)}>
                  {ar ? 'إلغاء' : 'Cancel'}</button>
              </div>
            </>
          ) : (
            <>
              <label className="field">
                <span>{panel === 'sl' ? t('stopLoss') : t('takeProfit')} (USDT)</span>
                <input className="input" dir="ltr" inputMode="decimal" placeholder="0.0"
                  value={input} onChange={(e) => setInput(e.target.value)}
                  aria-label={panel === 'sl' ? t('stopLoss') : t('takeProfit')} />
              </label>
              <div className="bn-pos-actions">
                <button type="button" className="btn sm primary bn-pos-btn"
                  disabled={!(Number(input) > 0)} onClick={() => saveLeg(panel)}>
                  {ar ? 'حفظ' : 'Save'}</button>
                <button type="button" className="btn sm bn-pos-btn"
                  onClick={() => { setPanel(null); onEditSlTp(panel, null); }}>
                  {ar ? 'إلغاء الحد' : 'Clear'}</button>
                <button type="button" className="btn sm bn-pos-btn ghost"
                  onClick={() => setPanel(null)}>
                  {ar ? 'رجوع' : 'Back'}</button>
              </div>
            </>
          )}
        </div>
      )}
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
