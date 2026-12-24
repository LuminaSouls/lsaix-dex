import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../state/AppContext';
import { useTxConfirm } from '../components/TxConfirm';
import { Empty, Progress, Stat, TestnetBadge } from '../components/ui';
import { fmtNum } from '../lib/format';
import {
  FUTURES_COINS, FUTURES_FAUCET_USDT, FUTURES_MAX_LEVERAGE,
  FUTURES_VOLUME_POINTS_PER_THRESHOLD, FUTURES_VOLUME_POINTS_THRESHOLD_USDT,
  canClaimFaucet, coinOf, faucetReadyAt, feeOf,
  futuresVolumeProgress, liquidationPrice,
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

/** Futures section — LuminaFutures contract on Robinhood Chain
 *  Testnet: 20 markets incl. XAU/BTC/ETH with reference prices read
 *  from the contract (polled), balance / faucet (1,000 USDT per 24h)
 *  / positions / volume points all on-chain, and open/close/faucet/
 *  withdraw as real testnet transactions through the confirmation
 *  form. The contract fixes SL/TP at open and closes in full, so
 *  there is no SL/TP edit, add-margin or partial close; crossed
 *  SL/TP and liquidatable positions get triggerClose / liquidate
 *  buttons. Limit orders are saved on this device per wallet and
 *  execute (with confirmation) once the price reaches the limit. */
export function FuturesPage() {
  const app = useApp();
  const { t, lang, address, toast, errText, addTx, go } = app;
  const ar = lang === 'ar';
  const tx = useTxConfirm();
  const [livePrices, setLivePrices] = useState<PriceMap>({});
  const [account, setAccount] = useState<FuturesAccount | null>(null);
  const [withdrawInput, setWithdrawInput] = useState('');
  const [depositInput, setDepositInput] = useState('');
  const [transferOpen, setTransferOpen] = useState(false);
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


  // Market prices + account state from the contract, refreshed on
  // mount, every ~10s, and after every transaction.
  const refreshLive = useCallback(async () => {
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
    void refreshLive();
    const id = setInterval(() => { void refreshLive(); }, 10_000);
    const tick = setInterval(() => setNow(Date.now()), 1_000);
    return () => { clearInterval(id); clearInterval(tick); };
  }, [refreshLive]);

  const maxLeverage = contractMaxLev;
  useEffect(() => { if (leverage > maxLeverage) setLeverage(maxLeverage); }, [leverage, maxLeverage]);
  const coin = coinOf(symbol);
  const price = prices[symbol] ?? coin.refPrice;
  const limitPrice = Number(limitInput) || 0;
  const isLimit = orderType === 'limit';
  // Market order executes at the current price; a limit order is
  // priced (qty, liquidation estimate, SL/TP validity) at its limit.
  const entryPrice = isLimit && limitPrice > 0 ? limitPrice : price;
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
    && (!isLimit || limitPrice > 0);

  const livePositions = account?.positions ?? [];
  const marginUsed = livePositions.reduce((a, p) => a + p.margin, 0);
  const uPnl = livePositions.reduce((a, p) => a + p.pnl, 0);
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
  // open at the current contract price through the same confirm form.
  const openPos = (order?: LimitOrder) => {
    if (!address) { go('settings'); return; }
    const oSymbol = order?.symbol ?? symbol;
    const oCoin = coinOf(oSymbol);
    const oDirection = order?.direction ?? direction;
    const oMargin = order?.margin ?? margin;
    const oLeverage = order?.leverage ?? leverage;
    const oSl = order ? order.stopLoss : sl;
    const oTp = order ? order.takeProfit : tp;
    const oPrice = prices[oSymbol] ?? oCoin.refPrice;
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
        [t('entryPrice'), `${fmtPrice(oPrice, oCoin.decimals)} USDT`],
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
        <Stat k={t('pnlLabel')} v={address ? fmtUsdt(uPnl) : '—'} />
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
                mark={prices[pos.symbol] ?? pos.entryPrice}
                onClose={(kind) => liveClose(pos, kind)} />
            ))}
          {address && limitOrders.length > 0 && (
            <div style={{ marginTop: 14 }}>
              <h3 style={{ margin: '0 0 8px' }}>
                {ar ? 'الأوامر المفتوحة · طلبات حدية' : 'Open Orders · Limit orders'}
              </h3>
              {limitOrders.map((o) => {
                const oCoin = coinOf(o.symbol);
                const oPrice = prices[o.symbol] ?? oCoin.refPrice;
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
          <div className="row wrap">
            {[1, 5, 10, 20, 50, 75, 100, 125, 150].filter((v) => v <= maxLeverage).map((v) => (
              <button key={v} type="button" className={`chip${leverage === v ? ' active' : ''}`}
                onClick={() => setLeverage(v)}>{v}x</button>
            ))}
          </div>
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
                aria-label={ar ? 'تحويل USDT من المحفظة إلى العقود الآجلة' : 'Transfer USDT from wallet to Futures'}
                title={ar ? 'تحويل من المحفظة إلى العقود الآجلة' : 'Transfer from wallet to Futures'}
                onClick={() => (address ? setTransferOpen((v) => !v) : go('settings'))}>+</button>
            </span>
          </div>
          {transferOpen && address && (
            <div className="bn-transfer-panel">
              <b>{ar ? 'تحويل من المحفظة إلى العقود الآجلة' : 'Transfer from wallet to Futures'}</b>
              <div className="kv"><span className="k">{ar ? 'USDT في محفظتي' : 'USDT in my wallet'}</span>
                <span className="v num">{walletUsdt !== null ? fmtUsdt(walletUsdt) : '…'}</span></div>
              <div className="kv"><span className="k">{t('futuresBalance')}</span>
                <span className="v num">{fmtUsdt(balance)}</span></div>
              <label className="field"><span>{ar ? 'مبلغ التحويل (USDT)' : 'Transfer amount (USDT)'}</span>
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
                {ar ? 'تحويل USDT إلى العقود الآجلة' : 'Transfer USDT to Futures'}</button>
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
                  onClick={() => setLimitInput(String(price))}>
                  {ar ? 'السعر الآن' : 'Price now'}</button>
              </span>
              <span className="small muted">{ar
                ? `السعر الآن ${fmtPrice(price, coin.decimals)} USDT. يُنفَّذ الطلب عندما ${direction === 'long' ? 'ينزل السعر إلى حدّك أو أقل' : 'يصعد السعر إلى حدّك أو أكثر'}، بتأكيد منك.`
                : `Price now ${fmtPrice(price, coin.decimals)} USDT. The order executes when the price ${direction === 'long' ? 'falls to your limit or below' : 'rises to your limit or above'}, with your confirmation.`}</span>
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
          <div className="row wrap" style={{ gap: 6 }} role="group"
            aria-label={ar ? 'وقف الخسارة وجني الأرباح بالنسبة' : 'Stop loss / take profit by percent'}>
            {[1, 2, 5, 10].map((pct) => (
              <button key={pct} type="button" className="chip"
                onClick={() => {
                  const d = direction === 'long' ? 1 : -1;
                  setSlInput(String(+(entryPrice * (1 - d * pct / 100)).toFixed(coin.decimals)));
                  setTpInput(String(+(entryPrice * (1 + d * pct / 100)).toFixed(coin.decimals)));
                }}>
                SL/TP ±{pct}%</button>
            ))}
            <span className="small muted">{ar
              ? `هامش معزول · ${isLimit ? 'طلب حدي' : 'طلب سوق'} · TP/SL عند الفتح`
              : `Isolated margin · ${isLimit ? 'Limit order' : 'Market order'} · TP/SL at open`}</span>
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

/** On-chain position: SL/TP are fixed at open (shown read-only),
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
