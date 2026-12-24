import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Modal, PanResponder, Pressable, ScrollView, Text, View } from 'react-native';
import { useApp } from '../state/AppContext';
import {
  Card, ConfirmPair, ErrorText, Field, GhostButton, GoldButton, MainnetBanner,
  Row, Screen, Sub, TestnetBadge, Title, localizeError, s,
} from '../components/ui';
import { useTxConfirm } from '../components/TxConfirm';
import { CONTRACTS } from '../config/contracts';
import {
  FUTURES_COINS, FUTURES_FEE_RATE, FUTURES_MAX_LEVERAGE, FUTURES_POINTS_PER_THRESHOLD,
  FUTURES_VOLUME_PER_POINTS, claimFuturesFaucetOnChain,
  closeFuturesPositionOnChain, closeFuturesPositionPartialOnChain,
  depositFuturesOnChain, fetchFuturesAccount, fetchFuturesMarkets,
  fetchFuturesMaxLeverage, fetchFuturesPositions, fetchFuturesVersion,
  futuresFaucetWaitMs, futuresTriggerState,
  liquidateFuturesOnChain, openFuturesPositionOnChain,
  setFuturesStopLossTakeProfitOnChain,
  transferFuturesBalanceOnChain, triggerCloseFuturesOnChain, withdrawFuturesOnChain,
  isPriceSynced, liquidationPrice, slTpError,
  type FuturesSide, type OnchainFuturesAccount, type OnchainMarket, type OnchainPosition,
} from '../futures/onchain';
import { fmtCountdown } from '../utils/format';
import { colors } from '../theme';
import { FuturesMarket } from '../components/FuturesMarket';
import { isNumericUid, uidForAddress } from '../wallet/uid';
import { resolveUidOnChain } from '../chain/rewards';
import {
  limitReached, loadLimitOrders, saveLimitOrders, type LimitOrder,
} from '../futures/limitOrders';
import { fetchLivePrices } from '../futures/marketData';

const fmtUsd = (v: number): string =>
  `${v < 0 ? '-' : ''}${Math.abs(v).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
// Live PnL ticks every second with the real market: signed, and
// 4 decimals under 100 USDT so small moves are visible instead of
// sitting at "0 USDT" between contract-price syncs.
const fmtPnl = (v: number): string =>
  `${v > 0 ? '+' : v < 0 ? '-' : ''}${Math.abs(v).toLocaleString('en-US', {
    minimumFractionDigits: Math.abs(v) < 100 ? 4 : 2,
    maximumFractionDigits: Math.abs(v) < 100 ? 4 : 2,
  })} USDT`;
const fmtPrice = (v: number): string =>
  v >= 100 ? v.toLocaleString('en-US', { maximumFractionDigits: 2 })
    : v >= 1 ? v.toFixed(3) : v.toFixed(4);
const parseNum = (v: string): number => {
  const n = Number(v.replace(',', '.'));
  return Number.isFinite(n) ? n : NaN;
};

/**
 * Futures testnet section. LuminaFutures is deployed on Robinhood Chain
 * Testnet: this screen reads/writes the contract (prices, faucet,
 * balance, positions, points) and every action is a real testnet
 * transaction through the equal accept/reject confirmation form.
 */
export default function Futures() {
  return <FuturesLive />;
}

/**
 * Live LuminaFutures screen: everything comes from the Robinhood Chain testnet contract
 * — 20 market prices polled every ~2s, balance /
 * faucet countdown / volume points, open positions with on-chain PnL
 * and liquidation price. Open/close/trigger/liquidate/withdraw/claim
 * are real transactions through the TxConfirm accept/reject form.
 * Each position has three side-by-side buttons — stop-loss,
 * take-profit, partial close (quarter/half) — plus full close;
 * partial close and SL/TP edit need the v2 contract (VERSION()
 * probe, locked with a note on the v1 deployment).
 */
function FuturesLive() {
  const app = useApp(); const { t } = app;
  const tx = useTxConfirm();
  const address = app.address;
  const locked = app.chainId === 1;
  const netFee = t.gasPaidInEth;
  const [markets, setMarkets] = useState<OnchainMarket[]>([]);
  const [acct, setAcct] = useState<OnchainFuturesAccount | null>(null);
  const [positions, setPositions] = useState<OnchainPosition[]>([]);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [symbol, setSymbol] = useState('BTC');
  const [side, setSide] = useState<FuturesSide>('long');
  const [marginText, setMarginText] = useState('100');
  const [leverage, setLeverage] = useState(5);
  const [slText, setSlText] = useState('');
  const [tpText, setTpText] = useState('');
  const [orderType, setOrderType] = useState<'market' | 'limit'>('market');
  const [limitText, setLimitText] = useState('');
  const [limitOrders, setLimitOrders] = useState<LimitOrder[]>([]);
  useEffect(() => {
    let live = true;
    setLimitOrders([]);
    if (address) {
      void loadLimitOrders(address).then((o) => { if (live) setLimitOrders(o); });
    }
    return () => { live = false; };
  }, [address]);
  const persistLimitOrders = useCallback((next: LimitOrder[]) => {
    setLimitOrders(next);
    if (address) void saveLimitOrders(address, next);
  }, [address]);
  const [withdrawText, setWithdrawText] = useState('');
  const [depositText, setDepositText] = useState('');
  const [transferOpen, setTransferOpen] = useState(false);
  // + panel direction: wallet -> Futures (deposit) or Futures ->
  // wallet (withdraw fUSDT), flipped with the ⇄ swap button.
  const [transferDir, setTransferDir] = useState<'toFutures' | 'toWallet'>('toFutures');
  const [transferText, setTransferText] = useState('');
  const [withdrawMode, setWithdrawMode] = useState<'uid' | 'wallet'>('uid');
  const [withdrawUid, setWithdrawUid] = useState('');
  const [withdrawUidAddr, setWithdrawUidAddr] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setWithdrawUidAddr(null);
    if (withdrawMode === 'uid' && isNumericUid(withdrawUid)) {
      void resolveUidOnChain(withdrawUid.trim())
        .then((a) => { if (live) setWithdrawUidAddr(a); })
        .catch(() => { if (live) setWithdrawUidAddr(null); });
    }
    return () => { live = false; };
  }, [withdrawMode, withdrawUid]);
  const [contractMaxLev, setContractMaxLev] = useState(50);
  const [contractVersion, setContractVersion] = useState(1);
  // Real-market last prices (Binance) ticking every 2s beside the
  // contract execution price on each position card.
  const [marketPrices, setMarketPrices] = useState<Record<string, number>>({});
  const [posPanel, setPosPanel] = useState<
    { id: string; kind: 'sl' | 'tp' | 'partial' } | null>(null);
  const [posPanelInput, setPosPanelInput] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());

  // Live market, never blocking the form: contract prices and real
  // market prices poll every 2s on their own — including with no
  // wallet connected, so the chart, price-now and execution price
  // are live before login — the heavier account/positions read
  // polls every 5s, and the
  // leverage cap is read on mount / after a transaction only. Every
  // read is fire-and-forget with an in-flight guard, so a slow RPC
  // round never stacks polls and never disables the trade buttons;
  // a failed background poll keeps the last known values (an error
  // is only surfaced when nothing has loaded yet).
  const marketsInFlight = useRef(false);
  const marketLiveInFlight = useRef(false);
  const accountInFlight = useRef(false);
  const marketsLoaded = useRef(false);
  const loadedForRef = useRef<string | null>(null);
  const loadMarkets = useCallback(async () => {
    if (marketsInFlight.current) return;
    marketsInFlight.current = true;
    try {
      setMarkets(await fetchFuturesMarkets());
      marketsLoaded.current = true;
    } catch (e) {
      if (!marketsLoaded.current) {
        setErr(localizeError(t, e instanceof Error ? e.message : String(e)));
      }
    } finally { marketsInFlight.current = false; }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [address]);
  const loadMarketLive = useCallback(async () => {
    if (marketLiveInFlight.current) return;
    marketLiveInFlight.current = true;
    try {
      const live = await fetchLivePrices(FUTURES_COINS.map((c) => c.symbol));
      if (Object.keys(live).length) {
        setMarketPrices((prev) => ({ ...prev, ...live }));
      }
    } catch { /* keep last known market prices */ }
    finally { marketLiveInFlight.current = false; }
  }, []);
  const loadAccount = useCallback(async () => {
    if (!address || accountInFlight.current) return;
    accountInFlight.current = true;
    try {
      const [a, pos] = await Promise.all([
        fetchFuturesAccount(address), fetchFuturesPositions(address),
      ]);
      setAcct(a); setPositions(pos);
      loadedForRef.current = address; setLoadedFor(address);
      setErr(null);
    } catch (e) {
      if (loadedForRef.current !== address) {
        setErr(localizeError(t, e instanceof Error ? e.message : String(e)));
      }
    } finally { accountInFlight.current = false; }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [address]);
  // Full refresh (mount, wallet switch, after every transaction):
  // all reads in parallel instead of one awaited after another.
  const load = useCallback(async () => {
    await Promise.all([
      fetchFuturesMaxLeverage().then(setContractMaxLev).catch(() => { /* keep cap */ }),
      fetchFuturesVersion().then(setContractVersion).catch(() => { /* keep v1 */ }),
      loadMarkets(),
      loadMarketLive(),
      loadAccount(),
    ]);
  }, [loadMarkets, loadMarketLive, loadAccount]);

  useEffect(() => {
    // Wallet switch: never show the previous wallet's balance/positions.
    // Market prices are public and stay up across the switch.
    setAcct(null); setPositions([]); setLoadedFor(null); loadedForRef.current = null;
    setMsg(null); setErr(null);
    void load();
    const pricePoll = setInterval(() => { void loadMarkets(); }, 2_000);
    // Real-market feed every second: position PnL/ROE ticks with it.
    const marketPoll = setInterval(() => { void loadMarketLive(); }, 1_000);
    const acctPoll = setInterval(() => { void loadAccount(); }, 5_000);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => { clearInterval(pricePoll); clearInterval(marketPoll); clearInterval(acctPoll); clearInterval(tick); };
  }, [load, loadMarkets, loadMarketLive, loadAccount]);

  const market = markets.find((m) => m.symbol === symbol) ?? markets[0];
  const mark = market?.price ?? 0;
  const markOf = (sym: string): number =>
    markets.find((m) => m.symbol === sym)?.price ?? 0;
  // PnL ticking every second with the REAL market price (Binance
  // feed), not the contract price: the contract price only moves
  // when the keeper syncs it, so PnL marked to it sat frozen at
  // 0 between syncs. qty x (live - entry), signed by direction,
  // loss capped at the isolated margin. Settlement still happens
  // at the contract price, which the keeper keeps synced to live;
  // before the feed answers, fall back to the contract mark.
  const livePnlOf = (p: OnchainPosition): number => {
    const pMark = marketPrices[p.symbol] ?? markOf(p.symbol);
    const qty = Number(p.qtyRaw) / 1e18;
    if (pMark <= 0 || qty <= 0) return p.pnl;
    const raw = qty * (pMark - p.entryPrice) * (p.isLong ? 1 : -1);
    return Math.max(-p.margin, raw);
  };
  const balance = acct?.balance ?? 0;
  const limitPrice = parseNum(limitText);
  const isLimit = orderType === 'limit';
  // Market order fills at the LIVE market price: preview priced off
  // the live feed, opening blocked while the contract execution
  // price has not synced to live (never fill at a stale reference).
  const livePrice = marketPrices[symbol] ?? 0;
  const priceSynced = isPriceSynced(livePrice, mark);
  const entryPrice = isLimit && Number.isFinite(limitPrice) && limitPrice > 0
    ? limitPrice : livePrice > 0 ? livePrice : mark;
  const reserved = limitOrders.reduce(
    (a, o) => a + o.margin + o.margin * o.leverage * FUTURES_FEE_RATE, 0);
  const available = Math.max(0, balance - reserved);
  const margin = parseNum(marginText);
  const stopLoss = slText.trim() ? parseNum(slText) : null;
  const takeProfit = tpText.trim() ? parseNum(tpText) : null;
  const notional = Number.isFinite(margin) && margin > 0 ? margin * leverage : 0;
  const openFee = notional * FUTURES_FEE_RATE;
  const previewLiq = entryPrice > 0
    ? liquidationPrice({ side, entryPrice, leverage }) : 0;
  const formError = useMemo(() => {
    if (!market || mark <= 0) return t.loading;
    if (!Number.isFinite(margin) || margin <= 0) return t.invalidMargin;
    if (leverage < 1 || leverage > contractMaxLev) return t.futuresInvalidLeverageLive;
    if ((stopLoss !== null && !Number.isFinite(stopLoss))
      || (takeProfit !== null && !Number.isFinite(takeProfit))) return t.slTpInvalid;
    if (isLimit && !(Number.isFinite(limitPrice) && limitPrice > 0)) {
      return app.lang === 'ar' ? 'اكتب السعر الحدي أولًا.' : 'Enter the limit price first.';
    }
    if (slTpError(side, entryPrice, stopLoss, takeProfit)) return t.slTpInvalid;
    if (!isLimit && !priceSynced) {
      return livePrice > 0
        ? (app.lang === 'ar'
          ? `طلب السوق بيلقط السعر اللحظي ${fmtPrice(livePrice)} USDT، وسعر تنفيذ العقد ${fmtPrice(mark)} USDT لسه ما اتزامنش معاه، فالفتح واقف مؤقتًا عشان ما تدخلش بسعر قديم.`
          : `A market order fills at the live price ${fmtPrice(livePrice)} USDT; the contract execution price ${fmtPrice(mark)} USDT has not synced to it yet, so opening is paused rather than filling at a stale price.`)
        : (app.lang === 'ar'
          ? 'جاري جلب السعر اللحظي… طلب السوق بيفتح بس لما السعر الحي يوصل ويتزامن مع سعر العقد.'
          : 'Fetching the live price… a market order opens only once the live price is in and synced with the contract price.');
    }
    if (available < margin + openFee) return t.insufficientUsdt;
    return null;
  }, [market, mark, margin, leverage, contractMaxLev, stopLoss, takeProfit, side,
    available, openFee, t, isLimit, limitPrice, entryPrice, app.lang,
    priceSynced, livePrice]);

  const waitMs = acct ? futuresFaucetWaitMs(acct.lastFaucetAtMs, now) : 0;
  const cumVol = acct?.cumulativeVolume ?? 0;
  const intoThreshold = cumVol % FUTURES_VOLUME_PER_POINTS;
  const withdrawAmt = parseNum(withdrawText);
  const canWithdraw = Number.isFinite(withdrawAmt) && withdrawAmt > 0
    && withdrawAmt <= balance && !locked
    && (withdrawMode === 'wallet'
      || (!!withdrawUidAddr && withdrawUidAddr.toLowerCase() !== (address ?? '').toLowerCase()));
  const account = () => {
    if (!app.account) throw new Error('WALLET_REQUIRED');
    return app.account;
  };

  const confirmDeposit = () => {
    const amt = parseNum(depositText);
    tx.confirm({
      title: app.lang === 'ar' ? 'نقل من المحفظة إلى العقود الآجلة' : 'Transfer from wallet to Futures',
      to: CONTRACTS.futures,
      rows: [
        [t.amount, `${fmtUsd(amt)} USDT`],
        [t.futuresWalletFusdt, `${fmtUsd(acct?.walletFusdt ?? 0)} USDT`],
        [t.futuresLiveBalance, `${fmtUsd(balance)} USDT`],
        [app.lang === 'ar' ? 'بعد النقل (العقود الآجلة)' : 'After transfer (Futures)',
          `${fmtUsd(balance + amt)} USDT`],
      ],
      platformFeeSoul: null, networkFee: netFee,
      total: `${fmtUsd(amt)} USDT`,
      action: () => depositFuturesOnChain(account(), amt),
      after: () => {
        setDepositText('');
        setMsg(app.lang === 'ar' ? 'تم النقل إلى العقود الآجلة ✓' : 'Transferred to Futures ✓');
        void load(); void app.refresh();
      },
    });
  };

  // + panel transfer, either direction (⇄ flips it): wallet ->
  // Futures deposits fUSDT (approve + deposit inside
  // depositFuturesOnChain); Futures -> wallet withdraws fUSDT back
  // to the wallet (withdrawFuturesOnChain). Balances, max and the
  // button all follow the chosen direction; both paths go through
  // the same confirmation form.
  const transferToFutures = transferDir === 'toFutures';
  const transferFromMax = transferToFutures ? (acct?.walletFusdt ?? 0) : balance;
  const transferAmt = parseNum(transferText);
  const confirmTransfer = () => {
    const amt = transferAmt;
    const walletLabel = app.lang === 'ar' ? 'محفظتي (USDT)' : 'My wallet (USDT)';
    tx.confirm({
      title: transferToFutures
        ? (app.lang === 'ar' ? 'نقل من المحفظة إلى العقود الآجلة' : 'Transfer from wallet to Futures')
        : (app.lang === 'ar' ? 'سحب من العقود الآجلة إلى المحفظة' : 'Withdraw from Futures to wallet'),
      to: CONTRACTS.futures,
      rows: [
        [t.amount, `${fmtUsd(amt)} USDT`],
        [app.lang === 'ar' ? 'من' : 'From',
          transferToFutures ? walletLabel : t.futuresLiveBalance],
        [app.lang === 'ar' ? 'إلى' : 'To',
          transferToFutures ? t.futuresLiveBalance : walletLabel],
        [t.futuresWalletFusdt, `${fmtUsd(acct?.walletFusdt ?? 0)} USDT`],
        [t.futuresLiveBalance, `${fmtUsd(balance)} USDT`],
        [app.lang === 'ar' ? 'بعد التحويل' : 'After transfer',
          transferToFutures
            ? `${fmtUsd(balance + amt)} USDT`
            : `${fmtUsd((acct?.walletFusdt ?? 0) + amt)} USDT`],
      ],
      platformFeeSoul: null, networkFee: netFee,
      total: `${fmtUsd(amt)} USDT`,
      action: () => (transferToFutures
        ? depositFuturesOnChain(account(), amt)
        : withdrawFuturesOnChain(account(), amt)),
      after: () => {
        setTransferText('');
        setMsg(transferToFutures
          ? (app.lang === 'ar' ? 'تم النقل إلى العقود الآجلة ✓' : 'Transferred to Futures ✓')
          : (app.lang === 'ar' ? 'تم السحب إلى المحفظة ✓' : 'Withdrawn to wallet ✓'));
        void load(); void app.refresh();
      },
    });
  };

  function row(k: string, v: string) { return (
    <Row key={k}>
      <Text style={[s.label, { flex: 1 }]}>{k}</Text>
      <Text style={[s.value, { maxWidth: '62%', textAlign: app.rtl ? 'left' : 'right' }]}>{v}</Text>
    </Row>
  ); }
  const closeRows = (p: OnchainPosition): [string, string][] => {
    const pMark = markOf(p.symbol);
    const closeFee = p.entryPrice > 0
      ? p.margin * p.leverage * (pMark / p.entryPrice) * FUTURES_FEE_RATE : 0;
    return [
      [t.coin, `${p.symbol}/USDT`],
      [t.side, p.isLong ? t.long : t.short],
      [t.margin, `${fmtUsd(p.margin)} USDT`],
      [t.entryPrice, `${fmtPrice(p.entryPrice)} USDT`],
      [t.futuresLiveMark, `${fmtPrice(pMark)} USDT`],
      [t.pnl, `${livePnlOf(p) >= 0 ? '+' : ''}${fmtUsd(livePnlOf(p))} USDT`],
      [t.futuresFee, `${fmtUsd(closeFee)} USDT`],
    ];
  };

  const ar = app.lang === 'ar';
  // Partial close (quarter/half) + SL/TP edit on an open position,
  // both through the same TxConfirm accept/reject form.
  const confirmPartialClose = (p: OnchainPosition, fractionBps: number) => {
    const frac = fractionBps / 10_000;
    const pct = Math.round(frac * 100);
    const marginClosed = p.margin * frac;
    const pnlSlice = livePnlOf(p) * frac;
    const closeFee = p.entryPrice > 0
      ? p.margin * p.leverage * frac * (markOf(p.symbol) / p.entryPrice) * FUTURES_FEE_RATE : 0;
    tx.confirm({
      title: `${ar ? 'إغلاق جزئي' : 'Partial close'} ${pct}% · ${p.symbol}`,
      to: CONTRACTS.futures,
      rows: [
        [ar ? 'نسبة الإغلاق' : 'Close fraction', `${pct}%`],
        [t.coin, `${p.symbol}/USDT`],
        [ar ? 'هامش يُغلق' : 'Margin closed', `${fmtUsd(marginClosed)} USDT`],
        [ar ? 'هامش يتبقى' : 'Margin remaining', `${fmtUsd(p.margin - marginClosed)} USDT`],
        [t.entryPrice, `${fmtPrice(p.entryPrice)} USDT`],
        [t.futuresLiveMark, `${fmtPrice(markOf(p.symbol))} USDT`],
        [t.pnl, `${pnlSlice >= 0 ? '+' : ''}${fmtUsd(pnlSlice)} USDT`],
        [t.futuresFee, `${fmtUsd(closeFee)} USDT`],
      ],
      platformFeeSoul: null, networkFee: netFee,
      total: `${fmtUsd(Math.max(0, marginClosed + pnlSlice - closeFee))} USDT`,
      action: () => closeFuturesPositionPartialOnChain(account(), p.id, fractionBps),
      after: () => {
        setMsg(ar
          ? `تم الإغلاق الجزئي ${pct}%، وباقي الصفقة مفتوح.`
          : `Partially closed ${pct}%; the rest stays open.`);
        void load();
      },
    });
  };
  const confirmEditSlTp = (p: OnchainPosition, kind: 'sl' | 'tp', value: number | null) => {
    const nextSl = kind === 'sl' ? value : p.stopLoss;
    const nextTp = kind === 'tp' ? value : p.takeProfit;
    if (slTpError(p.isLong ? 'long' : 'short', markOf(p.symbol), nextSl, nextTp)) {
      setErr(t.slTpInvalid);
      return;
    }
    const fmtLeg = (v: number | null) => (v !== null ? `${fmtPrice(v)} USDT` : '—');
    tx.confirm({
      title: `${kind === 'sl' ? (ar ? 'وقف الخسارة' : 'Stop loss') : (ar ? 'جني الأرباح' : 'Take profit')} · ${p.symbol}`,
      to: CONTRACTS.futures,
      rows: [
        [t.coin, `${p.symbol}/USDT`],
        [t.entryPrice, `${fmtPrice(p.entryPrice)} USDT`],
        [t.futuresLiveMark, `${fmtPrice(markOf(p.symbol))} USDT`],
        [ar ? 'وقف الخسارة' : 'Stop loss', `${fmtLeg(p.stopLoss)} → ${fmtLeg(nextSl)}`],
        [ar ? 'جني الأرباح' : 'Take profit', `${fmtLeg(p.takeProfit)} → ${fmtLeg(nextTp)}`],
      ],
      platformFeeSoul: null, networkFee: netFee,
      action: () => setFuturesStopLossTakeProfitOnChain(account(), p.id, nextSl, nextTp),
      after: () => {
        setMsg(ar ? 'تم تحديث الصفقة.' : 'Position updated.');
        void load();
      },
    });
  };

  // Stable identity between price polls: a fresh array every render
  // (the 1s countdown tick included) made the market picker refetch
  // and the chart subtree re-render constantly.
  const marketCoins = useMemo(() => (markets.length ? markets : FUTURES_COINS.map((c, id) => ({
    id, symbol: c.symbol, price: 0,
  }))).map((m) => ({
    symbol: m.symbol, name: m.symbol === 'XAU' ? 'Gold 🥇' : m.symbol, price: m.price,
  })), [markets]);

  const marketPanel = (
          <FuturesMarket symbol={symbol} contractPrice={mark} ar={app.lang === 'ar'} rtl={app.rtl}
            coins={marketCoins}
            onSelect={(sym) => { setSymbol(sym); setLimitText(''); setSlText(''); setTpText(''); }}
            positions={(
        <View style={{ borderTopWidth: 1, borderTopColor: '#1e2329', paddingTop: 6, gap: 10 }}>
          <View style={{ flexDirection: app.rtl ? 'row-reverse' : 'row', gap: 22, flexWrap: 'wrap' }}>
            <Text style={{
              color: '#eaecef', fontWeight: '900', paddingVertical: 8,
              borderBottomWidth: 3, borderBottomColor: '#f0b90b',
            }}>{t.futuresPositions} ({positions.length})</Text>
            <Text style={{ color: '#848e9c', fontWeight: '800', paddingVertical: 8 }}>
              {app.lang === 'ar' ? 'الأوامر المفتوحة' : 'Open Orders'} ({limitOrders.length})</Text>
          </View>
          {positions.length === 0 && <Sub>{t.noFuturesPositions}</Sub>}
          {positions.map((p) => {
            const pMark = markOf(p.symbol);
            const pPnl = livePnlOf(p);
            const trig = futuresTriggerState(p, pMark);
            return (
              <View key={p.id.toString()} style={{
                backgroundColor: colors.bg2, borderColor: colors.border, borderWidth: 1,
                borderRadius: 16, padding: 14, gap: 6,
              }}>
                <Row>
                  <Text style={s.value}>
                    {p.symbol}/USDT · {p.isLong ? t.long : t.short} · {p.leverage}x
                  </Text>
                  <Text style={{
                    color: pPnl >= 0 ? colors.success : colors.danger, fontWeight: '900',
                    flexShrink: 1, minWidth: 0, textAlign: app.rtl ? 'left' : 'right',
                  }}>
                    {fmtPnl(pPnl)}
                  </Text>
                </Row>
                {row(t.margin, `${fmtUsd(p.margin)} USDT`)}
                {row(t.notional, `${fmtUsd(p.margin * p.leverage)} USDT`)}
                {row(t.entryPrice, `${fmtPrice(p.entryPrice)} USDT`)}
                {row(t.futuresLiveMark, `${fmtPrice(pMark)} USDT`)}
                {row(ar ? 'سعر السوق لحظيًا' : 'Live market price',
                  marketPrices[p.symbol]
                    ? `${fmtPrice(marketPrices[p.symbol]!)} USDT` : '…')}
                {!!marketPrices[p.symbol] && pMark > 0
                  && Math.abs(marketPrices[p.symbol]! - pMark) / pMark > 0.02 && (
                  <Sub>{ar
                    ? 'الأرباح والخسائر لحظية بسعر السوق الحي، وسعر تنفيذ العقد لسه ما اتزامنش معاه — الإغلاق بيتنفذ بسعر العقد لحد ما المزامنة التلقائية توصله للحي.'
                    : 'PnL is live at the real market price; the contract execution price has not synced to it yet — closing settles at the contract price until the automatic sync brings it to live.'}</Sub>
                )}
                {row(t.liqPrice, `${fmtPrice(p.liquidationPrice)} USDT`)}
                {p.stopLoss !== null && row(t.stopLoss, `${fmtPrice(p.stopLoss)} USDT`)}
                {p.takeProfit !== null && row(t.takeProfit, `${fmtPrice(p.takeProfit)} USDT`)}
                {row(t.pnl, fmtPnl(pPnl))}
                {/* Three buttons side by side: stop-loss | take-profit | partial close */}
                <View style={{ flexDirection: 'row', gap: 8, marginTop: 6 }}>
                  {([
                    ['sl', ar ? 'وقف الخسارة' : 'Stop loss'],
                    ['tp', ar ? 'جني الأرباح' : 'Take profit'],
                    ['partial', ar ? 'إغلاق جزئي' : 'Partial close'],
                  ] as const).map(([kind, label]) => {
                    const active = posPanel?.id === p.id.toString() && posPanel.kind === kind;
                    return (
                      <Pressable key={kind} disabled={locked}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active, disabled: locked }}
                        onPress={() => {
                          setPosPanel(active ? null : { id: p.id.toString(), kind });
                          setPosPanelInput(kind === 'sl'
                            ? (p.stopLoss !== null ? String(p.stopLoss) : '')
                            : kind === 'tp'
                              ? (p.takeProfit !== null ? String(p.takeProfit) : '') : '');
                        }}
                        style={({ pressed }) => ({
                          flex: 1, minWidth: 0, minHeight: 48, borderRadius: 10,
                          borderWidth: 1, alignItems: 'center', justifyContent: 'center',
                          paddingHorizontal: 4,
                          borderColor: active ? colors.goldDark : colors.border,
                          backgroundColor: active ? 'rgba(245,196,81,0.16)' : colors.card,
                          opacity: locked ? 0.45 : pressed ? 0.82 : 1,
                        })}>
                        <Text style={{
                          color: active ? colors.gold : colors.text,
                          fontWeight: '900', textAlign: 'center', flexShrink: 1,
                        }}>{label}</Text>
                      </Pressable>
                    );
                  })}
                </View>
                {posPanel?.id === p.id.toString() && (
                  <View style={{
                    gap: 10, padding: 12, borderWidth: 1, borderColor: colors.border,
                    borderRadius: 12, backgroundColor: colors.bg2,
                  }}>
                    {contractVersion < 2 ? (
                      <Sub>{ar
                        ? '🔒 الإغلاق الجزئي وتعديل وقف الخسارة وجني الأرباح يفتحان بعد تحديث عقد العقود الآجلة (إعادة نشره من محفظة المالك). الإغلاق الكامل شغال الآن.'
                        : '🔒 Partial close and SL/TP editing unlock after the futures contract update is redeployed by the owner wallet. Full close works now.'}</Sub>
                    ) : posPanel.kind === 'partial' ? (<>
                      <Sub>{ar
                        ? 'اقفل جزء من الصفقة دلوقتي وباقيها يفضل مفتوح بنفس سعر الدخول والرافعة.'
                        : 'Close part of the position now; the rest stays open at the same entry and leverage.'}</Sub>
                      <View style={{ flexDirection: 'row', gap: 8 }}>
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <GhostButton label={ar ? 'إغلاق الربع 25%' : 'Close quarter 25%'}
                            disabled={locked}
                            onPress={() => { setPosPanel(null); confirmPartialClose(p, 2500); }} />
                        </View>
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <GhostButton label={ar ? 'إغلاق النصف 50%' : 'Close half 50%'}
                            disabled={locked}
                            onPress={() => { setPosPanel(null); confirmPartialClose(p, 5000); }} />
                        </View>
                      </View>
                    </>) : (<>
                      <Sub>{posPanel.kind === 'sl'
                        ? (ar ? 'وقف الخسارة (USDT)' : 'Stop loss (USDT)')
                        : (ar ? 'جني الأرباح (USDT)' : 'Take profit (USDT)')}</Sub>
                      <Field value={posPanelInput} onChangeText={setPosPanelInput}
                        keyboardType="decimal-pad" placeholder="0.0" />
                      <View style={{ flexDirection: 'row', gap: 8 }}>
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <GoldButton label={ar ? 'حفظ' : 'Save'}
                            disabled={locked || !(parseNum(posPanelInput) > 0)}
                            onPress={() => {
                              const kind = posPanel.kind as 'sl' | 'tp';
                              setPosPanel(null);
                              confirmEditSlTp(p, kind, parseNum(posPanelInput));
                            }} />
                        </View>
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <GhostButton label={ar ? 'إلغاء الحد' : 'Clear'} disabled={locked}
                            onPress={() => {
                              const kind = posPanel.kind as 'sl' | 'tp';
                              setPosPanel(null);
                              confirmEditSlTp(p, kind, null);
                            }} />
                        </View>
                      </View>
                    </>)}
                  </View>
                )}
                <GhostButton label={t.closePosition} disabled={locked}
                  onPress={() => tx.confirm({
                    title: t.confirmClosePosition,
                    to: CONTRACTS.futures,
                    rows: closeRows(p),
                    platformFeeSoul: null, networkFee: netFee,
                    action: () => closeFuturesPositionOnChain(account(), p.id),
                    after: () => { setMsg(`${t.futuresClosedLive} ${p.symbol}`); void load(); },
                  })} />
                {trig.slTpCrossed && (
                  <GoldButton label={t.futuresTriggerClose} disabled={locked}
                    onPress={() => tx.confirm({
                      title: t.futuresTriggerClose,
                      to: CONTRACTS.futures,
                      rows: closeRows(p),
                      platformFeeSoul: null, networkFee: netFee,
                      action: () => triggerCloseFuturesOnChain(account(), p.id),
                      after: () => { setMsg(`${t.futuresClosedLive} ${p.symbol}`); void load(); },
                    })} />
                )}
                {trig.liquidatable && (
                  <GoldButton danger label={t.futuresLiquidate} disabled={locked}
                    onPress={() => tx.confirm({
                      title: t.futuresLiquidate,
                      to: CONTRACTS.futures,
                      rows: closeRows(p),
                      platformFeeSoul: null, networkFee: netFee,
                      action: () => liquidateFuturesOnChain(account(), p.id),
                      after: () => { setMsg(`${t.liquidated} ${p.symbol}`); void load(); },
                    })} />
                )}
              </View>
            );
          })}
          {limitOrders.length > 0 && (<>
            <Text style={{ color: '#eaecef', fontWeight: '900', fontSize: 16 }}>
              {app.lang === 'ar' ? 'الأوامر المفتوحة · طلبات حدية' : 'Open Orders · Limit orders'}
            </Text>
            {limitOrders.map((o) => {
              const oContractPrice = markOf(o.symbol);
              const oPrice = marketPrices[o.symbol] ?? oContractPrice;
              const oSynced = isPriceSynced(oPrice, oContractPrice);
              const reached = limitReached(o, oPrice);
              const oMarket = markets.find((m) => m.symbol === o.symbol);
              return (
                <View key={o.id} style={{
                  backgroundColor: colors.bg2, borderColor: colors.border, borderWidth: 1,
                  borderRadius: 16, padding: 14, gap: 6,
                }}>
                  <Row>
                    <Text style={s.value}>
                      {o.symbol}/USDT · {o.direction === 'long' ? t.long : t.short} · {o.leverage}x
                    </Text>
                    <Text style={{
                      color: reached ? colors.success : colors.warn, fontWeight: '900',
                      flexShrink: 1, minWidth: 0, textAlign: app.rtl ? 'left' : 'right',
                    }}>
                      {reached
                        ? (app.lang === 'ar' ? 'وصل السعر إلى حدّك' : 'Limit reached')
                        : (app.lang === 'ar' ? 'في الانتظار' : 'Waiting')}
                    </Text>
                  </Row>
                  {row(app.lang === 'ar' ? 'السعر الحدي' : 'Limit price',
                    `${fmtPrice(o.limitPrice)} USDT`)}
                  {row(app.lang === 'ar' ? 'السعر الآن' : 'Price now',
                    `${fmtPrice(oPrice)} USDT`)}
                  {row(t.margin, `${fmtUsd(o.margin)} USDT`)}
                  <GoldButton
                    label={app.lang === 'ar' ? 'تنفيذ الطلب الحدي' : 'Execute limit order'}
                    disabled={!reached || locked || !oMarket || !oSynced}
                    onPress={() => {
                      if (!oMarket) return;
                      if (slTpError(o.direction, oPrice, o.stopLoss, o.takeProfit)) {
                        setErr(t.slTpInvalid); return;
                      }
                      tx.confirm({
                        title: t.confirmOpenPosition,
                        to: CONTRACTS.futures,
                        rows: [
                          [app.lang === 'ar' ? 'نوع الطلب' : 'Order type',
                            app.lang === 'ar' ? 'طلب حدي' : 'Limit order'],
                          [app.lang === 'ar' ? 'السعر الحدي' : 'Limit price',
                            `${fmtPrice(o.limitPrice)} USDT`],
                          [t.coin, `${o.symbol}/USDT`],
                          [t.side, o.direction === 'long' ? t.long : t.short],
                          [t.margin, `${fmtUsd(o.margin)} USDT`],
                          [t.leverage, `${o.leverage}x`],
                          [app.lang === 'ar' ? 'السعر اللحظي (الدخول)' : 'Live price (entry)', `~${fmtPrice(oPrice)} USDT`],
                          [app.lang === 'ar' ? 'سعر تنفيذ العقد' : 'Contract execution price', `${fmtPrice(oContractPrice)} USDT`],
                          ...(o.stopLoss !== null
                            ? [[t.stopLoss, `${fmtPrice(o.stopLoss)} USDT`] as [string, string]] : []),
                          ...(o.takeProfit !== null
                            ? [[t.takeProfit, `${fmtPrice(o.takeProfit)} USDT`] as [string, string]] : []),
                          [t.futuresFee,
                            `${fmtUsd(o.margin * o.leverage * FUTURES_FEE_RATE)} USDT`],
                        ],
                        platformFeeSoul: null, networkFee: netFee,
                        total: `${fmtUsd(o.margin + o.margin * o.leverage * FUTURES_FEE_RATE)} USDT`,
                        action: async () => {
                          const [freshLive, freshMarkets] = await Promise.all([
                            fetchLivePrices([o.symbol]).catch(() => ({} as Record<string, number>)),
                            fetchFuturesMarkets().catch(() => [] as OnchainMarket[]),
                          ]);
                          const freshContract = freshMarkets.find((m) => m.symbol === o.symbol)?.price
                            ?? oContractPrice;
                          if (!isPriceSynced(freshLive[o.symbol] ?? 0, freshContract)) {
                            throw new Error(app.lang === 'ar'
                              ? 'السعر اتحرك أو سعر العقد لسه ما اتزامنش مع اللحظي، فالمعاملة ما اتبعتتش. حدّث وجرّب تاني.'
                              : 'The price moved or the contract price has not synced with the live price, so the transaction was not sent. Refresh and try again.');
                          }
                          return openFuturesPositionOnChain(account(), {
                            marketId: oMarket.id, isLong: o.direction === 'long',
                            marginUsdt: o.margin, leverage: o.leverage,
                            stopLoss: o.stopLoss, takeProfit: o.takeProfit,
                          });
                        },
                        after: () => {
                          persistLimitOrders(limitOrders.filter((x) => x.id !== o.id));
                          setMsg(`${t.futuresOpenedLive} ${o.symbol}`);
                          void load();
                        },
                      });
                    }} />
                  <GhostButton
                    label={app.lang === 'ar' ? 'إلغاء الطلب' : 'Cancel order'}
                    onPress={() => persistLimitOrders(
                      limitOrders.filter((x) => x.id !== o.id))} />
                </View>
              );
            })}
            <Sub>{app.lang === 'ar'
              ? 'الطلب الحدي محفوظ على هذا الجهاز لمحفظتك، ولا يخصم الهامش إلا عند التنفيذ بمعاملة تأكيد منك عندما يصل السعر إلى حدّك.'
              : 'A limit order is saved on this device for your wallet; margin is only taken when you execute it with a confirmation transaction after the price reaches your limit.'}</Sub>
          </>)}
            </View>
            )}>
          {!!address && !!uidForAddress(address) && (
            <Sub>UID: {uidForAddress(address)}</Sub>
          )}
          <View style={{ flexDirection: 'row', backgroundColor: '#1e2329', borderRadius: 8, padding: 3 }}>
            {(['market', 'limit'] as const).map((ot) => (
              <Pressable key={ot} accessibilityRole="button"
                accessibilityState={{ selected: orderType === ot }}
                onPress={() => {
                  setOrderType(ot);
                  if (ot === 'limit' && !limitText && mark > 0) {
                    setLimitText(String(mark));
                  }
                }}
                style={({ pressed }) => ({
                  flex: 1, minWidth: 0, minHeight: 44, borderRadius: 6,
                  alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4,
                  backgroundColor: orderType === ot
                    ? (ot === 'market' ? '#0ecb81' : '#f6465d') : 'transparent',
                  opacity: pressed ? 0.82 : 1,
                })}>
                <Text style={{
                  color: orderType === ot ? '#fff' : '#848e9c', fontWeight: '900',
                  textAlign: 'center', flexShrink: 1,
                }}>{ot === 'market'
                  ? (app.lang === 'ar' ? 'طلب سوق' : 'Market')
                  : (app.lang === 'ar' ? 'طلب حدي' : 'Limit')}</Text>
              </Pressable>
            ))}
          </View>
          <View style={{ flexDirection: 'row', backgroundColor: '#1e2329', borderRadius: 8, padding: 3 }}>
            {(['long', 'short'] as const).map((d) => (
              <Pressable key={d} onPress={() => setSide(d)} accessibilityRole="button"
                accessibilityState={{ selected: side === d }}
                style={({ pressed }) => ({
                  flex: 1, minWidth: 0, minHeight: 44, borderRadius: 6,
                  alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4,
                  backgroundColor: side === d ? (d === 'long' ? '#0ecb81' : '#f6465d') : 'transparent',
                  opacity: pressed ? 0.82 : 1,
                })}>
                <Text style={{
                  color: side === d ? '#fff' : '#848e9c', fontWeight: '900',
                  textAlign: 'center', flexShrink: 1,
                }}>{d === 'long' ? t.long : t.short}</Text>
              </Pressable>
            ))}
          </View>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={{
              flex: 1, minHeight: 44, borderRadius: 8, backgroundColor: '#1e2329',
              alignItems: 'center', justifyContent: 'center',
            }}>
              <Text style={{ color: '#eaecef', fontWeight: '800' }}>
                {app.lang === 'ar' ? 'معزول' : 'Isolated'}</Text>
            </View>
            <View style={{
              flex: 1, minHeight: 44, borderRadius: 8, backgroundColor: '#1e2329',
              alignItems: 'center', justifyContent: 'center',
            }}>
              <Text style={{ color: '#eaecef', fontWeight: '800', writingDirection: 'ltr' }}>
                {leverage}x</Text>
            </View>
          </View>
          <Row>
            <Text style={[s.label, { color: '#848e9c', flex: 1 }]}>
              {app.lang === 'ar' ? 'متاح' : 'Available'}</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minWidth: 0 }}>
              <Text style={[s.value, { color: '#eaecef', writingDirection: 'ltr' }]}>
                {fmtUsd(available)} USDT</Text>
              <Pressable onPress={() => setTransferOpen((v) => !v)}
                accessibilityRole="button"
                accessibilityState={{ expanded: transferOpen }}
                accessibilityLabel={app.lang === 'ar'
                  ? 'تحويل USDT بين المحفظة والعقود الآجلة'
                  : 'Transfer USDT between wallet and Futures'}
                hitSlop={8}
                style={({ pressed }) => ({
                  width: 30, height: 30, borderRadius: 999, borderWidth: 1,
                  borderColor: '#f0b90b',
                  backgroundColor: transferOpen ? '#f0b90b' : 'rgba(240,185,11,0.14)',
                  alignItems: 'center', justifyContent: 'center',
                  opacity: pressed ? 0.82 : 1,
                })}>
                <Text style={{
                  color: transferOpen ? '#0b0e11' : '#f0b90b',
                  fontSize: 18, fontWeight: '900', lineHeight: 21,
                }}>+</Text>
              </Pressable>
            </View>
          </Row>
          {transferOpen && (
            <View style={{
              gap: 10, padding: 12, borderWidth: 1, borderColor: '#2b3139',
              borderRadius: 12, backgroundColor: '#12161c', width: '100%', minWidth: 0,
            }}>
              <Text style={{ color: '#eaecef', fontWeight: '900', fontSize: 15 }}>
                {transferToFutures
                  ? (app.lang === 'ar' ? 'تحويل من المحفظة إلى العقود الآجلة' : 'Transfer from wallet to Futures')
                  : (app.lang === 'ar' ? 'تحويل من العقود الآجلة إلى المحفظة' : 'Transfer from Futures to wallet')}
              </Text>
              <View style={{
                flexDirection: app.rtl ? 'row-reverse' : 'row',
                alignItems: 'stretch', gap: 8, width: '100%', minWidth: 0,
              }}>
                <View style={{
                  flex: 1, minWidth: 0, padding: 10, borderWidth: 1,
                  borderColor: '#2b3139', borderRadius: 10, backgroundColor: '#0b0e11', gap: 4,
                }}>
                  <Text style={{ color: '#848e9c', fontSize: 12 }}>
                    {app.lang === 'ar' ? 'من' : 'From'} · {transferToFutures
                      ? (app.lang === 'ar' ? 'محفظتي (USDT)' : 'My wallet (USDT)')
                      : t.futuresLiveBalance}
                  </Text>
                  <Text style={{ color: '#eaecef', fontWeight: '900', writingDirection: 'ltr' }}>
                    {fmtUsd(transferFromMax)} USDT
                  </Text>
                </View>
                <Pressable
                  onPress={() => setTransferDir(
                    (d) => (d === 'toFutures' ? 'toWallet' : 'toFutures'))}
                  accessibilityRole="button"
                  accessibilityLabel={app.lang === 'ar'
                    ? 'تبديل اتجاه التحويل' : 'Swap transfer direction'}
                  hitSlop={6}
                  style={({ pressed }) => ({
                    width: 36, height: 36, borderRadius: 999, borderWidth: 1,
                    borderColor: '#f0b90b', backgroundColor: 'rgba(240,185,11,0.14)',
                    alignItems: 'center', justifyContent: 'center', alignSelf: 'center',
                    opacity: pressed ? 0.82 : 1,
                  })}>
                  <Text style={{
                    color: '#f0b90b', fontSize: 18, fontWeight: '900', lineHeight: 21,
                  }}>⇄</Text>
                </Pressable>
                <View style={{
                  flex: 1, minWidth: 0, padding: 10, borderWidth: 1,
                  borderColor: '#2b3139', borderRadius: 10, backgroundColor: '#0b0e11', gap: 4,
                }}>
                  <Text style={{ color: '#848e9c', fontSize: 12 }}>
                    {app.lang === 'ar' ? 'إلى' : 'To'} · {transferToFutures
                      ? t.futuresLiveBalance
                      : (app.lang === 'ar' ? 'محفظتي (USDT)' : 'My wallet (USDT)')}
                  </Text>
                  <Text style={{ color: '#eaecef', fontWeight: '900', writingDirection: 'ltr' }}>
                    {fmtUsd(transferToFutures ? balance : (acct?.walletFusdt ?? 0))} USDT
                  </Text>
                </View>
              </View>
              <Field value={transferText} onChangeText={setTransferText}
                keyboardType="decimal-pad" placeholder={t.amount} />
              <Sub>{transferToFutures
                ? (app.lang === 'ar'
                  ? 'يُعتمد عقد العقود الآجلة ثم يُودع USDT من محفظتك في رصيد العقود الآجلة.'
                  : 'Approves the futures contract, then deposits USDT from your wallet into your futures balance.')
                : (app.lang === 'ar'
                  ? 'يُسحب USDT من رصيد العقود الآجلة إلى محفظتك مباشرة، وتدفع رسوم الشبكة فقط.'
                  : 'Withdraws USDT from your futures balance straight to your wallet; you pay network gas only.')}</Sub>
              <View style={{ flexDirection: app.rtl ? 'row-reverse' : 'row', gap: 8 }}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <GhostButton label={t.max}
                    onPress={() => setTransferText(String(
                      Math.floor(transferFromMax * 100) / 100))} />
                </View>
                <View style={{ flex: 2, minWidth: 0 }}>
                  <GoldButton
                    label={transferToFutures
                      ? (app.lang === 'ar' ? 'تحويل USDT إلى العقود الآجلة' : 'Transfer USDT to Futures')
                      : (app.lang === 'ar' ? 'سحب USDT إلى المحفظة' : 'Withdraw USDT to wallet')}
                    disabled={!address || locked || loadedFor !== address
                      || !(transferAmt > 0) || transferAmt > transferFromMax}
                    onPress={confirmTransfer} />
                </View>
              </View>
              {!address && <Sub>{t.walletRequired}</Sub>}
            </View>
          )}
          <Field value={marginText} onChangeText={setMarginText}
            keyboardType="decimal-pad" placeholder={t.margin} />
          {reserved > 0 && (
            <Sub>{app.lang === 'ar'
              ? `محجوز للطلبات الحدية المفتوحة: ${fmtUsd(reserved)} USDT`
              : `Reserved for open limit orders: ${fmtUsd(reserved)} USDT`}</Sub>
          )}
          {isLimit && (<>
            <Sub>{app.lang === 'ar' ? 'السعر الحدي (USDT)' : 'Limit price (USDT)'}</Sub>
            <Field value={limitText} onChangeText={setLimitText}
              keyboardType="decimal-pad"
              placeholder={app.lang === 'ar' ? 'السعر الحدي' : 'Limit price'} />
            <GhostButton
              label={`${app.lang === 'ar' ? 'السعر الآن' : 'Price now'}: ${fmtPrice(mark)} USDT`}
              onPress={() => setLimitText(String(mark))} />
            <Sub>{app.lang === 'ar'
              ? `يُنفَّذ الطلب عندما ${side === 'long' ? 'ينزل السعر إلى حدّك أو أقل' : 'يصعد السعر إلى حدّك أو أكثر'}، بتأكيد منك.`
              : `The order executes when the price ${side === 'long' ? 'falls to your limit or below' : 'rises to your limit or above'}, with your confirmation.`}</Sub>
          </>)}
          <Sub>{t.leverage}: {leverage}x</Sub>
          {contractMaxLev < FUTURES_MAX_LEVERAGE && (
            <Sub>{app.lang === 'ar'
              ? `العقد المنشور حاليًا حدّه ${contractMaxLev}x؛ رافعة 150x تفتح تلقائيًا بعد إعادة نشر العقد المحدّث.`
              : `The deployed contract currently caps leverage at ${contractMaxLev}x; 150x unlocks automatically after the updated contract is redeployed.`}</Sub>
          )}
          <LeverageSlider value={leverage} max={contractMaxLev} onChange={setLeverage}
            label={t.leverage} />
          <Field value={slText} onChangeText={setSlText}
            keyboardType="decimal-pad" placeholder={t.stopLoss} />
          <Field value={tpText} onChangeText={setTpText}
            keyboardType="decimal-pad" placeholder={t.takeProfit} />
          <Sub>{app.lang === 'ar'
            ? `هامش معزول · ${isLimit ? 'طلب حدي' : 'طلب سوق'} · وقف الخسارة وجني الأرباح يتعدّلان من الصفقة`
            : `Isolated margin · ${isLimit ? 'Limit order' : 'Market order'} · SL/TP editable on the position`}</Sub>
          <Sub>{app.lang === 'ar'
            ? 'من كارت الصفقة تقدر تعدّل وقف الخسارة وجني الأرباح، وتقفل ربعها أو نصفها، أو تقفلها كلها.'
            : 'From the position card you can edit stop loss / take profit, close a quarter or half, or close it all.'}</Sub>
          {row(t.notional, `${fmtUsd(notional)} USDT`)}
          {row(t.futuresFee, `${fmtUsd(openFee)} USDT`)}
          {row(t.liqPrice, `${fmtPrice(previewLiq)} USDT`)}
          {!!formError && balance > 0 && <ErrorText text={formError} />}
          <Sub>{t.futuresLiveConfirmNote}</Sub>
          <Pressable disabled={!!formError || locked}
            accessibilityRole="button" accessibilityState={{ disabled: !!formError || locked }}
            style={({ pressed }) => ({
              minHeight: 52, borderRadius: 10, alignItems: 'center', justifyContent: 'center',
              paddingHorizontal: 8, backgroundColor: side === 'long' ? '#0ecb81' : '#f6465d',
              opacity: !!formError || locked ? 0.45 : pressed ? 0.82 : 1,
            })}
            onPress={() => {
              if (!market) return;
              if (isLimit) {
                const order: LimitOrder = {
                  id: `${Date.now()}-${Math.random()}`, symbol, direction: side,
                  limitPrice, margin, leverage, stopLoss, takeProfit,
                  createdAt: Date.now(),
                };
                persistLimitOrders([order, ...limitOrders].slice(0, 50));
                setMsg(app.lang === 'ar'
                  ? 'تم وضع الطلب الحدي. سيظهر في الأوامر المفتوحة، ونفّذه عندما يصل السعر إلى حدّك.'
                  : 'Limit order placed. It is listed under Open Orders; execute it when the price reaches your limit.');
                return;
              }
              tx.confirm({
                title: t.confirmOpenPosition,
                to: CONTRACTS.futures,
                rows: [
                  [app.lang === 'ar' ? 'نوع الطلب' : 'Order type',
                    app.lang === 'ar' ? 'طلب سوق' : 'Market order'],
                  [t.coin, `${symbol}/USDT`],
                  [t.side, side === 'long' ? t.long : t.short],
                  [t.margin, `${fmtUsd(margin)} USDT`],
                  [t.leverage, `${leverage}x`],
                  [t.notional, `${fmtUsd(notional)} USDT`],
                  [app.lang === 'ar' ? 'السعر اللحظي (الدخول)' : 'Live price (entry)', `~${fmtPrice(livePrice)} USDT`],
                  [app.lang === 'ar' ? 'سعر تنفيذ العقد' : 'Contract execution price', `${fmtPrice(mark)} USDT`],
                  [t.liqPrice, `${fmtPrice(previewLiq)} USDT`],
                  ...(stopLoss !== null
                    ? [[t.stopLoss, `${fmtPrice(stopLoss)} USDT`] as [string, string]] : []),
                  ...(takeProfit !== null
                    ? [[t.takeProfit, `${fmtPrice(takeProfit)} USDT`] as [string, string]] : []),
                  [t.futuresFee, `${fmtUsd(openFee)} USDT`],
                ],
                platformFeeSoul: null, networkFee: netFee,
                total: `${fmtUsd(margin + openFee)} USDT`,
                action: async () => {
                  const [freshLive, freshMarkets] = await Promise.all([
                    fetchLivePrices([symbol]).catch(() => ({} as Record<string, number>)),
                    fetchFuturesMarkets().catch(() => [] as OnchainMarket[]),
                  ]);
                  const freshContract = freshMarkets.find((m) => m.symbol === symbol)?.price ?? mark;
                  if (!isPriceSynced(freshLive[symbol] ?? 0, freshContract)) {
                    throw new Error(app.lang === 'ar'
                      ? 'السعر اتحرك أو سعر العقد لسه ما اتزامنش مع اللحظي، فالمعاملة ما اتبعتتش. حدّث وجرّب تاني.'
                      : 'The price moved or the contract price has not synced with the live price, so the transaction was not sent. Refresh and try again.');
                  }
                  return openFuturesPositionOnChain(account(), {
                    marketId: market.id, isLong: side === 'long',
                    marginUsdt: margin, leverage, stopLoss, takeProfit,
                  });
                },
                after: () => {
                  setMsg(`${t.futuresOpenedLive} ${symbol} ${side === 'long' ? t.long : t.short}`);
                  void load();
                },
              });
            }}>
            <Text style={{ color: '#fff', fontSize: 16, fontWeight: '900', textAlign: 'center' }}>
              {isLimit
                ? (app.lang === 'ar' ? 'وضع طلب حدي' : 'Place limit order')
                : (side === 'long' ? t.long : t.short)}</Text>
          </Pressable>
          </FuturesMarket>
  );
  if (!address) {
    return (
      <Screen>
        <Title>{t.futuresTitle}</Title>
        <TestnetBadge compact />
          {marketPanel}
        <Card><Sub>{t.walletRequired}</Sub><Sub>{t.futuresLiveNote}</Sub></Card>
      </Screen>
    );
  }


  return (
    <Screen>
      {tx.element}
      <ScrollView contentContainerStyle={{ gap: 14, paddingBottom: 28 }}
        keyboardShouldPersistTaps="handled">
        <Title>{t.futuresTitle}</Title>
        <TestnetBadge compact />
        <MainnetBanner />
        {marketPanel}
        <Card>
          <Sub>{t.futuresLiveNote}</Sub>
          <Sub>{app.lang === 'ar'
            ? 'الأرصدة المعروضة هنا مقروءة مباشرة من شبكة Robinhood Chain Testnet (على السلسلة).'
            : 'Balances shown here are read directly from the Robinhood Chain Testnet (on-chain).'}</Sub>
          {row(t.futuresLiveBalance, `${fmtUsd(balance)} USDT`)}
          {row(t.futuresWalletFusdt, `${fmtUsd(acct?.walletFusdt ?? 0)} USDT`)}
          <Title>{t.futuresFaucet}</Title>
          <Sub>{t.futuresLiveFaucetNote}</Sub>
          <GoldButton
            label={waitMs > 0
              ? `${t.futuresFaucetWait} ${fmtCountdown(waitMs)}`
              : t.futuresFaucetClaim}
            disabled={waitMs > 0 || locked || loadedFor !== address}
            onPress={() => tx.confirm({
              title: t.futuresFaucet,
              to: CONTRACTS.futures,
              rows: [
                [t.futuresFaucetClaim, '+1000 USDT'],
                [t.futuresLiveBalance, `${fmtUsd(balance)} USDT`],
              ],
              platformFeeSoul: null, networkFee: netFee, total: '+1000 USDT',
              action: () => claimFuturesFaucetOnChain(account()),
              after: () => { setMsg('+1000 USDT ✓'); void load(); },
            })} />
          <Title>{app.lang === 'ar' ? 'نقل من المحفظة إلى العقود الآجلة' : 'Transfer from wallet to Futures'}</Title>
          <Sub>{app.lang === 'ar'
            ? 'انقل USDT من محفظتك إلى رصيد العقود الآجلة لتفتح به صفقات. يتم أولًا اعتماد (approve) لعقد العقود الآجلة ثم الإيداع (deposit) على السلسلة.'
            : 'Move USDT from your wallet into your futures balance to open trades with it. This first approves the futures contract, then deposits on-chain.'}</Sub>
          {row(t.futuresWalletFusdt, `${fmtUsd(acct?.walletFusdt ?? 0)} USDT`)}
          {row(t.futuresLiveBalance, `${fmtUsd(balance)} USDT`)}
          <Field value={depositText} onChangeText={setDepositText}
            keyboardType="decimal-pad" placeholder={t.amount} />
          <GoldButton
            label={app.lang === 'ar' ? 'نقل إلى العقود الآجلة' : 'Transfer to Futures'}
            disabled={locked || loadedFor !== address
              || !(parseNum(depositText) > 0)
              || parseNum(depositText) > (acct?.walletFusdt ?? 0)}
            onPress={confirmDeposit} />
          <Title>{t.futuresWithdraw}</Title>
          <View style={{ flexDirection: 'row', backgroundColor: '#1e2329', borderRadius: 8, padding: 3 }}>
            {(['uid', 'wallet'] as const).map((m) => (
              <Pressable key={m} onPress={() => setWithdrawMode(m)} accessibilityRole="button"
                accessibilityState={{ selected: withdrawMode === m }}
                style={({ pressed }) => ({
                  flex: 1, minWidth: 0, minHeight: 48, borderRadius: 6,
                  alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4,
                  backgroundColor: withdrawMode === m
                    ? (m === 'uid' ? '#0ecb81' : '#f6465d') : 'transparent',
                  opacity: pressed ? 0.82 : 1,
                })}>
                <Text style={{
                  color: withdrawMode === m ? '#fff' : '#848e9c', fontWeight: '900',
                  textAlign: 'center', flexShrink: 1,
                }}>{m === 'uid'
                  ? (app.lang === 'ar' ? 'سحب عبر UID · مجاني' : 'By UID · Free')
                  : (app.lang === 'ar' ? 'سحب إلى محفظتي' : 'To my wallet')}</Text>
              </Pressable>
            ))}
          </View>
          <Sub>{withdrawMode === 'uid'
            ? (app.lang === 'ar'
              ? 'تحويل داخلي فوري داخل المنصة بدون أي رسوم منصة، يصل رصيد العقود الآجلة للمستلم مباشرة.'
              : 'Instant internal transfer inside the platform with no platform fee; it lands in the recipient futures balance.')
            : t.futuresWithdrawNote}</Sub>
          {withdrawMode === 'uid' && (
            <Field value={withdrawUid}
              onChangeText={(v) => setWithdrawUid(v.replace(/[^0-9]/g, '').slice(0, 10))}
              keyboardType="number-pad" placeholder="UID · 1234567890" />
          )}
          {withdrawMode === 'uid' && isNumericUid(withdrawUid) && (
            <Sub>{withdrawUidAddr
              ? `${app.lang === 'ar' ? 'محفظة المستلم: ' : 'Recipient wallet: '}${withdrawUidAddr}`
              : (app.lang === 'ar'
                ? 'جارٍ البحث عن UID… إن لم يظهر فالمحفظة بلا نشاط على المنصة بعد.'
                : 'Looking up UID… if it does not resolve, that wallet has no platform activity yet.')}</Sub>
          )}
          <Field value={withdrawText} onChangeText={setWithdrawText}
            keyboardType="decimal-pad" placeholder={t.amount} />
          {row(app.lang === 'ar' ? 'المتاح' : 'Available', `${fmtUsd(balance)} USDT`)}
          {row(app.lang === 'ar' ? 'الرسوم' : 'Fee', withdrawMode === 'uid'
            ? (app.lang === 'ar' ? 'مجاني' : 'Free')
            : (app.lang === 'ar' ? 'رسوم شبكة Robinhood' : 'Robinhood network gas'))}
          <GoldButton
            label={withdrawMode === 'uid'
              ? (app.lang === 'ar' ? 'سحب عبر UID مجانًا' : 'Withdraw by UID — free')
              : t.futuresWithdraw}
            disabled={!canWithdraw}
            onPress={() => tx.confirm({
              title: withdrawMode === 'uid'
                ? (app.lang === 'ar' ? 'سحب عبر UID (مجاني)' : 'Withdraw by UID (free)')
                : t.futuresWithdraw,
              to: CONTRACTS.futures,
              rows: [
                [t.amount, `${fmtUsd(withdrawAmt)} USDT`],
                ...(withdrawMode === 'uid'
                  ? [['UID', withdrawUid.trim()] as [string, string],
                    [app.lang === 'ar' ? 'محفظة المستلم' : 'Recipient wallet',
                      withdrawUidAddr ?? ''] as [string, string],
                    [app.lang === 'ar' ? 'الرسوم' : 'Fee',
                      app.lang === 'ar' ? 'مجاني — تحويل داخلي فوري' : 'Free — instant internal transfer'] as [string, string]]
                  : [[t.futuresWalletFusdt, `${fmtUsd(acct?.walletFusdt ?? 0)} USDT`] as [string, string]]),
                [t.futuresLiveBalance, `${fmtUsd(balance)} USDT`],
              ],
              platformFeeSoul: null, networkFee: netFee,
              total: `${fmtUsd(withdrawAmt)} USDT`,
              action: () => withdrawMode === 'uid'
                ? transferFuturesBalanceOnChain(account(), withdrawUidAddr!, withdrawAmt)
                : withdrawFuturesOnChain(account(), withdrawAmt),
              after: () => { setWithdrawText(''); setMsg(t.futuresWithdrawn); void load(); },
            })} />
        </Card>
        <ErrorText text={err} />
        {!!msg && <Card><Sub>{msg}</Sub></Card>}
        {loadedFor !== address && !err && <Card><Sub>{t.loading}</Sub></Card>}

        <Card>
          <Title>{t.futuresPointsTitle}</Title>
          {row(t.futuresVolume, `${fmtUsd(cumVol)} USDT`)}
          {row(t.futuresPointsEarned, `${acct?.volumePoints ?? 0} ${t.pts}`)}
          <Text style={s.label}>
            {t.volumeProgress}: {fmtUsd(intoThreshold)} / 50,000 USDT
            {' '}→ +{FUTURES_POINTS_PER_THRESHOLD} {t.pts}
            {' '}({t.futuresNextPoints}: {fmtUsd(FUTURES_VOLUME_PER_POINTS - intoThreshold)} USDT)
          </Text>
          <View style={{
            height: 12, borderRadius: 999, backgroundColor: colors.bg2,
            borderColor: colors.border, borderWidth: 1, overflow: 'hidden',
          }}>
            <View style={{
              width: `${Math.min(100, (intoThreshold / FUTURES_VOLUME_PER_POINTS) * 100)}%`,
              height: '100%', backgroundColor: colors.gold,
            }} />
          </View>
          <Sub>{t.futuresLiveVolumeRule}</Sub>
        </Card>

      </ScrollView>
    </Screen>
  );
}

/**
 * Leverage slider (drag the bar; the value shows above it). Replaces
 * the old 1x..150x chip row — the slider is the only leverage control.
 * Physical LTR track: left = 1x, right = max, like the web range.
 */
function LeverageSlider({ value, max, onChange, label }: {
  value: number; max: number; onChange: (v: number) => void; label: string;
}) {
  const widthRef = useRef(0);
  const apply = (locationX: number) => {
    const w = widthRef.current;
    if (w <= 0 || max <= 1) return;
    const ratio = Math.min(1, Math.max(0, locationX / w));
    onChange(Math.min(max, Math.max(1, Math.round(1 + ratio * (max - 1)))));
  };
  const pan = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: (e) => apply(e.nativeEvent.locationX),
    onPanResponderMove: (e) => apply(e.nativeEvent.locationX),
    onPanResponderTerminationRequest: () => false,
  })).current;
  const ratio = max > 1 ? (value - 1) / (max - 1) : 0;
  return (
    <View accessibilityRole="adjustable" accessibilityLabel={label}
      accessibilityValue={{ min: 1, max, now: value }}
      onLayout={(e) => { widthRef.current = e.nativeEvent.layout.width; }}
      style={{ height: 44, justifyContent: 'center', width: '100%' }}
      {...pan.panHandlers}>
      <View style={{
        height: 6, borderRadius: 3, backgroundColor: '#2b3139', width: '100%',
      }} />
      <View style={{
        position: 'absolute', left: 0, height: 6, borderRadius: 3,
        backgroundColor: '#f0b90b', width: `${ratio * 100}%`,
      }} />
      <View style={{
        position: 'absolute', width: 26, height: 26, borderRadius: 13,
        backgroundColor: '#f0b90b', borderWidth: 2, borderColor: '#0b0e11',
        left: `${ratio * 100}%`, marginLeft: -13,
      }} />
    </View>
  );
}
