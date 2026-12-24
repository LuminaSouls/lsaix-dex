import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { useApp } from '../state/AppContext';
import {
  Card, ConfirmPair, ErrorText, Field, GhostButton, GoldButton, MainnetBanner,
  Row, Screen, Sub, TestnetBadge, Title, localizeError, s,
} from '../components/ui';
import { useTxConfirm } from '../components/TxConfirm';
import { futuresDeployed, CONTRACTS } from '../config/contracts';
import {
  FUTURES_FEE_RATE, FUTURES_MAX_LEVERAGE, FUTURES_POINTS_PER_THRESHOLD,
  FUTURES_VOLUME_PER_POINTS, claimFuturesFaucetOnChain,
  closeFuturesPositionOnChain, fetchFuturesAccount, fetchFuturesMarkets,
  fetchFuturesMaxLeverage, fetchFuturesPositions, futuresFaucetWaitMs, futuresTriggerState,
  liquidateFuturesOnChain, openFuturesPositionOnChain,
  triggerCloseFuturesOnChain, withdrawFuturesOnChain,
  type OnchainFuturesAccount, type OnchainMarket, type OnchainPosition,
} from '../futures/onchain';
import {
  FUTURES_COINS, MAX_LEVERAGE, applyTriggers, claimFuturesFaucet, closePosition,
  emptyFuturesState, faucetWaitMs, feeFor, futuresVolumeProgress,
  liquidationPrice, markPrice,
  notionalOf, openPosition, pnlAt, slTpError,
  type FuturesPosition, type FuturesSide, type FuturesState,
} from '../futures/engine';
import { loadFuturesState, saveFuturesState } from '../futures/store';
import { fmtCountdown } from '../utils/format';
import { colors } from '../theme';
import { FuturesMarket } from '../components/FuturesMarket';
import { uidForAddress } from '../wallet/uid';

const fmtUsd = (v: number): string =>
  `${v < 0 ? '-' : ''}${Math.abs(v).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
const fmtPrice = (v: number): string =>
  v >= 100 ? v.toLocaleString('en-US', { maximumFractionDigits: 2 })
    : v >= 1 ? v.toFixed(3) : v.toFixed(4);
const parseNum = (v: string): number => {
  const n = Number(v.replace(',', '.'));
  return Number.isFinite(n) ? n : NaN;
};

/**
 * Futures testnet section. LuminaFutures is deployed on Sepolia, so the
 * live screen below reads/writes the contract (prices, faucet, balance,
 * positions, points) and every action is a real testnet transaction
 * through the equal accept/reject confirmation form. The clearly
 * labeled LOCAL simulation further down is only the fallback for when
 * no futures address is configured (futuresDeployed=false).
 */
export default function Futures() {
  return futuresDeployed ? <FuturesLive /> : <FuturesSim />;
}

function FuturesSim() {
  const app = useApp(); const { t } = app;
  const address = app.address;
  const [state, setState] = useState<FuturesState>(emptyFuturesState());
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [symbol, setSymbol] = useState('BTC');
  const [side, setSide] = useState<FuturesSide>('long');
  const [marginText, setMarginText] = useState('100');
  const [leverage, setLeverage] = useState(5);
  const [slText, setSlText] = useState('');
  const [tpText, setTpText] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmClose, setConfirmClose] = useState<FuturesPosition | null>(null);
  const stateRef = useRef(state); stateRef.current = state;

  const persist = useCallback(async (next: FuturesState) => {
    setState(next);
    if (address) await saveFuturesState(address, next);
  }, [address]);

  useEffect(() => {
    // Wallet switch: clear the previous wallet's futures state before
    // loading this wallet's, so positions/balance/points never leak
    // across wallets even for one frame.
    setState(emptyFuturesState()); setLoadedFor(null); setMsg(null); setErr(null);
    if (!address) return;
    let live = true;
    void loadFuturesState(address).then(async (loaded) => {
      if (!live) return;
      const { state: after, fired } = applyTriggers(loaded);
      setState(after); setLoadedFor(address);
      if (fired.length) {
        await saveFuturesState(address, after);
        setMsg(fired.map((f) => `${f.position.symbol}: ${
          f.kind === 'liquidation' ? t.liquidated
            : f.kind === 'stopLoss' ? t.stopLossHit : t.takeProfitHit
        } (${fmtUsd(f.pnl)} USDT)`).join('\n'));
      }
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [address]);

  // 1s tick: faucet countdown + live PnL + SL/TP/liquidation triggers.
  useEffect(() => {
    const id = setInterval(() => {
      const tick = Date.now();
      setNow(tick);
      if (!address || loadedFor !== address) return;
      const { state: after, fired } = applyTriggers(stateRef.current, tick);
      if (fired.length) {
        void persist(after);
        setMsg(fired.map((f) => `${f.position.symbol}: ${
          f.kind === 'liquidation' ? t.liquidated
            : f.kind === 'stopLoss' ? t.stopLossHit : t.takeProfitHit
        } (${fmtUsd(f.pnl)} USDT)`).join('\n'));
      }
    }, 1000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [address, loadedFor, persist]);

  const mark = markPrice(symbol, now);
  const margin = parseNum(marginText);
  const stopLoss = slText.trim() ? parseNum(slText) : null;
  const takeProfit = tpText.trim() ? parseNum(tpText) : null;
  const notional = Number.isFinite(margin) && margin > 0 ? margin * leverage : 0;
  const openFee = feeFor(notional);
  const previewLiq = liquidationPrice({ side, entryPrice: mark, leverage });
  const formError = useMemo(() => {
    if (!Number.isFinite(margin) || margin <= 0) return t.invalidMargin;
    if (leverage < 1 || leverage > MAX_LEVERAGE) return t.invalidLeverage;
    if ((stopLoss !== null && !Number.isFinite(stopLoss))
      || (takeProfit !== null && !Number.isFinite(takeProfit))) return t.slTpInvalid;
    if (slTpError(side, mark, stopLoss, takeProfit)) return t.slTpInvalid;
    if (state.balance < margin + openFee) return t.insufficientUsdt;
    return null;
  }, [margin, leverage, stopLoss, takeProfit, side, mark, state.balance, openFee, t]);

  const waitMs = faucetWaitMs(state, now);
  const vol = futuresVolumeProgress(state);
  const run = (fn: () => Promise<void>) => {
    setErr(null);
    fn().catch((e) => setErr(localizeError(t, e instanceof Error ? e.message : String(e))));
  };

  if (!address || loadedFor !== address) {
    return (
      <Screen>
        <Title>{t.futuresTitle}</Title>
        <TestnetBadge compact />
        <Card><Sub>{t.walletRequired}</Sub><Sub>{t.futuresLocalNote}</Sub></Card>
      </Screen>
    );
  }

  const chip = (label: string, active: boolean, onPress: () => void) => (
    <Pressable key={label} onPress={onPress} accessibilityRole="button"
      accessibilityState={{ selected: active }}
      style={({ pressed }) => ({
        minHeight: 44, maxWidth: '100%', flexShrink: 1, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 10,
        borderWidth: 1.5, borderColor: active ? colors.gold : colors.border,
        backgroundColor: active ? 'rgba(245,196,81,0.16)' : colors.bg2,
        opacity: pressed ? 0.8 : 1,
      })}>
      <Text style={{ color: active ? colors.gold : colors.text, fontWeight: '800', fontSize: 14, flexShrink: 1, minWidth: 0 }}>{label}</Text>
    </Pressable>
  );
  const confirmRow = (k: string, v: string) => (
    <Row key={k}>
      <Text style={[s.label, { flex: 1 }]}>{k}</Text>
      <Text style={[s.value, { maxWidth: '62%', textAlign: app.rtl ? 'left' : 'right' }]}>{v}</Text>
    </Row>
  );
  const closeMark = confirmClose ? markPrice(confirmClose.symbol, now) : 0;
  const closePnl = confirmClose ? pnlAt(confirmClose, closeMark) : 0;
  const closeFee = confirmClose ? feeFor(notionalOf(confirmClose)) : 0;

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ gap: 14, paddingBottom: 28 }}
        keyboardShouldPersistTaps="handled">
        <Title>{t.futuresTitle}</Title>
        <TestnetBadge compact />
        <Card>
          <Sub>⚠️ {t.futuresLocalNote}</Sub>
          <Row>
            <Text style={s.label}>{t.futuresBalance}</Text>
            <Text style={s.value}>{fmtUsd(state.balance)} USDT</Text>
          </Row>
          <Title>{t.futuresFaucet}</Title>
          <Sub>{t.futuresFaucetNote}</Sub>
          <GoldButton
            label={waitMs > 0
              ? `${t.futuresFaucetWait} ${fmtCountdown(waitMs)}`
              : t.futuresFaucetClaim}
            disabled={waitMs > 0}
            onPress={() => run(async () => {
              await persist(claimFuturesFaucet(stateRef.current));
              setMsg(`+1000 USDT ✓`);
            })} />
        </Card>
        <ErrorText text={err} />
        {!!msg && <Card><Sub>{msg}</Sub></Card>}

        <Card>
          <Title>{t.futuresPointsTitle}</Title>
          <Row>
            <Text style={s.label}>{t.futuresVolume}</Text>
            <Text style={s.value}>{fmtUsd(vol.cumulativeVolume)} USDT</Text>
          </Row>
          <Row>
            <Text style={s.label}>{t.futuresPointsEarned}</Text>
            <Text style={s.value}>{vol.futuresPoints} {t.pts}</Text>
          </Row>
          <Text style={s.label}>
            {t.volumeProgress}: {fmtUsd(vol.intoThreshold)} / 50,000 USDT
            {' '}→ +10 {t.pts} ({t.futuresNextPoints}: {fmtUsd(vol.remaining)} USDT)
          </Text>
          <View style={{
            height: 12, borderRadius: 999, backgroundColor: colors.bg2,
            borderColor: colors.border, borderWidth: 1, overflow: 'hidden',
          }}>
            <View style={{
              width: `${Math.min(100, vol.progress01 * 100)}%`, height: '100%',
              backgroundColor: colors.gold,
            }} />
          </View>
          <Sub>{t.futuresVolumeRule}</Sub>
        </Card>

        <Card>
          <Title>{t.openPosition}</Title>
          <FuturesMarket symbol={symbol} contractPrice={mark} ar={app.lang === 'ar'} rtl={app.rtl}
            coins={FUTURES_COINS.map((c) => ({
              symbol: c.symbol, name: c.symbol === 'XAU' ? `${c.name} 🥇` : c.name,
              price: markPrice(c.symbol, now),
            }))}
            onSelect={setSymbol} />
          <View style={{ flexDirection: app.rtl ? 'row-reverse' : 'row', gap: 10 }}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <GoldButton fill label={t.long} disabled={side === 'long'}
                onPress={() => setSide('long')} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <GoldButton fill danger label={t.short} disabled={side === 'short'}
                onPress={() => setSide('short')} />
            </View>
          </View>
          <Field value={marginText} onChangeText={setMarginText}
            keyboardType="decimal-pad" placeholder={t.margin} />
          <Sub>{t.leverage}: {leverage}x</Sub>
          <View style={{
            flexDirection: app.rtl ? 'row-reverse' : 'row', flexWrap: 'wrap', gap: 8,
          }}>
            {[1, 5, 10, 20, 50, 75, 100, 125, 150].map((l) => chip(`${l}x`, leverage === l, () => setLeverage(l)))}
          </View>
          <Field value={slText} onChangeText={setSlText}
            keyboardType="decimal-pad" placeholder={t.stopLoss} />
          <Field value={tpText} onChangeText={setTpText}
            keyboardType="decimal-pad" placeholder={t.takeProfit} />
          <View style={{ flexDirection: app.rtl ? 'row-reverse' : 'row', flexWrap: 'wrap', gap: 8 }}>
            {[1, 2, 5, 10].map((pct) => chip(`SL/TP ±${pct}%`, false, () => {
              const d = side === 'long' ? 1 : -1;
              setSlText(String(+(mark * (1 - d * pct / 100)).toFixed(4)));
              setTpText(String(+(mark * (1 + d * pct / 100)).toFixed(4)));
            }))}
          </View>
          <Sub>{app.lang === 'ar'
            ? 'هامش معزول · أمر سوق · وقف خسارة وجني أرباح عند الفتح'
            : 'Isolated margin · Market order · Stop loss / take profit at open'}</Sub>
          {confirmRow(t.notional, `${fmtUsd(notional)} USDT`)}
          {confirmRow(t.futuresFee, `${fmtUsd(openFee)} USDT`)}
          {confirmRow(t.liqPrice, `${fmtPrice(previewLiq)} USDT`)}
          {!!formError && state.balance > 0 && <ErrorText text={formError} />}
          <GoldButton label={t.openPosition} disabled={!!formError}
            onPress={() => setConfirmOpen(true)} />
        </Card>

        <Card>
          <Title>{t.futuresPositions} ({state.positions.length})</Title>
          {state.positions.length === 0 && <Sub>{t.noFuturesPositions}</Sub>}
          {state.positions.map((p) => {
            const pMark = markPrice(p.symbol, now);
            const pnl = pnlAt(p, pMark);
            return (
              <View key={p.id} style={{
                backgroundColor: colors.bg2, borderColor: colors.border, borderWidth: 1,
                borderRadius: 16, padding: 14, gap: 6,
              }}>
                <Row>
                  <Text style={s.value}>
                    {p.symbol}/USDT · {p.side === 'long' ? t.long : t.short} · {p.leverage}x
                  </Text>
                  <Text style={{
                    color: pnl >= 0 ? colors.success : colors.danger, fontWeight: '900',
                    flexShrink: 1, minWidth: 0, textAlign: app.rtl ? 'left' : 'right',
                  }}>
                    {pnl >= 0 ? '+' : ''}{fmtUsd(pnl)} USDT
                  </Text>
                </Row>
                {confirmRow(t.margin, `${fmtUsd(p.margin)} USDT`)}
                {confirmRow(t.notional, `${fmtUsd(notionalOf(p))} USDT`)}
                {confirmRow(t.entryPrice, `${fmtPrice(p.entryPrice)} USDT`)}
                {confirmRow(t.futuresMark, `${fmtPrice(pMark)} USDT`)}
                {confirmRow(t.liqPrice, `${fmtPrice(liquidationPrice(p))} USDT`)}
                {p.stopLoss !== null && confirmRow(t.stopLoss, `${fmtPrice(p.stopLoss)} USDT`)}
                {p.takeProfit !== null && confirmRow(t.takeProfit, `${fmtPrice(p.takeProfit)} USDT`)}
                {confirmRow(t.pnl, `${pnl >= 0 ? '+' : ''}${fmtUsd(pnl)} USDT`)}
                <GhostButton label={t.closePosition}
                  onPress={() => setConfirmClose(p)} />
              </View>
            );
          })}
        </Card>

        <Card>
          <Title>{t.futuresHistory}</Title>
          {(state.history ?? []).length === 0 && <Sub>{t.noFuturesHistory}</Sub>}
          {(state.history ?? []).slice(0, 20).map((h) => (
            <Row key={h.id}>
              <Text style={s.label}>
                {h.kind === 'open' ? t.positionOpened
                  : h.kind === 'close' ? t.positionClosed
                  : h.kind === 'faucet' ? t.futuresFaucet
                  : t.futuresPointsEarned}
                {h.symbol ? ` ${h.symbol}` : ''}
                {h.side ? ` · ${h.side === 'long' ? t.long : t.short}` : ''}
              </Text>
              <Text style={s.value}>
                {h.kind === 'points' ? `+${h.points ?? 0} ${t.pts}`
                  : h.kind === 'close'
                    ? `${(h.pnl ?? 0) >= 0 ? '+' : ''}${fmtUsd(h.pnl ?? 0)} USDT`
                    : `${fmtUsd(h.notional ?? 0)} USDT`}
              </Text>
            </Row>
          ))}
        </Card>
      </ScrollView>

      {/* Open confirmation form (local testnet transaction form) */}
      <Modal visible={confirmOpen} transparent animationType="slide"
        onRequestClose={() => setConfirmOpen(false)}>
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(10,4,24,0.72)' }}
          onPress={() => setConfirmOpen(false)} />
        <View style={{
          backgroundColor: colors.bg2, borderTopColor: colors.goldDark, borderTopWidth: 1,
          borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 22, gap: 12,
          width: '100%', maxWidth: 560, alignSelf: 'center', maxHeight: '92%',
        }}>
          <Title>{t.confirmOpenPosition}</Title>
          <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ gap: 12 }}
            keyboardShouldPersistTaps="handled">
          <Sub>{t.futuresConfirmNote}</Sub>
          {confirmRow(t.coin, `${symbol}/USDT`)}
          {confirmRow(t.side, side === 'long' ? t.long : t.short)}
          {confirmRow(t.margin, `${fmtUsd(margin)} USDT`)}
          {confirmRow(t.leverage, `${leverage}x`)}
          {confirmRow(t.notional, `${fmtUsd(notional)} USDT`)}
          {confirmRow(t.entryPrice, `~${fmtPrice(mark)} USDT`)}
          {confirmRow(t.liqPrice, `${fmtPrice(previewLiq)} USDT`)}
          {stopLoss !== null && confirmRow(t.stopLoss, `${fmtPrice(stopLoss)} USDT`)}
          {takeProfit !== null && confirmRow(t.takeProfit, `${fmtPrice(takeProfit)} USDT`)}
          {confirmRow(t.futuresFee, `${fmtUsd(openFee)} USDT`)}
          </ScrollView>
          <ConfirmPair rejectLabel={t.reject} onReject={() => setConfirmOpen(false)}
            confirmLabel={t.confirm} disabled={!!formError}
            onConfirm={() => run(async () => {
              const r = openPosition(stateRef.current, {
                symbol, side, margin, leverage, stopLoss, takeProfit,
              });
              await persist(r.state);
              setConfirmOpen(false);
              setMsg(`${t.positionOpened} ${symbol} ${side === 'long' ? t.long : t.short}${
                r.pointsGranted > 0 ? ` · +${r.pointsGranted} ${t.pts}` : ''}`);
            })} />
        </View>
      </Modal>

      {/* Close confirmation form */}
      <Modal visible={!!confirmClose} transparent animationType="slide"
        onRequestClose={() => setConfirmClose(null)}>
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(10,4,24,0.72)' }}
          onPress={() => setConfirmClose(null)} />
        <View style={{
          backgroundColor: colors.bg2, borderTopColor: colors.goldDark, borderTopWidth: 1,
          borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 22, gap: 12,
          width: '100%', maxWidth: 560, alignSelf: 'center', maxHeight: '92%',
        }}>
          <Title>{t.confirmClosePosition}</Title>
          <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ gap: 12 }}
            keyboardShouldPersistTaps="handled">
          <Sub>{t.futuresConfirmNote}</Sub>
          {!!confirmClose && (<>
            {confirmRow(t.coin, `${confirmClose.symbol}/USDT`)}
            {confirmRow(t.side, confirmClose.side === 'long' ? t.long : t.short)}
            {confirmRow(t.margin, `${fmtUsd(confirmClose.margin)} USDT`)}
            {confirmRow(t.entryPrice, `${fmtPrice(confirmClose.entryPrice)} USDT`)}
            {confirmRow(t.futuresMark, `${fmtPrice(closeMark)} USDT`)}
            {confirmRow(t.pnl, `${closePnl >= 0 ? '+' : ''}${fmtUsd(closePnl)} USDT`)}
            {confirmRow(t.futuresFee, `${fmtUsd(closeFee)} USDT`)}
          </>)}
          </ScrollView>
          <ConfirmPair rejectLabel={t.reject} onReject={() => setConfirmClose(null)}
            confirmLabel={t.closePosition}
            onConfirm={() => run(async () => {
              if (!confirmClose) return;
              const r = closePosition(stateRef.current, confirmClose.id);
              await persist(r.state);
              setConfirmClose(null);
              setMsg(`${t.positionClosed} ${confirmClose.symbol} · ${t.pnl} ${
                r.pnl >= 0 ? '+' : ''}${fmtUsd(r.pnl)} USDT${
                r.pointsGranted > 0 ? ` · +${r.pointsGranted} ${t.pts}` : ''}`);
            })} />
        </View>
      </Modal>
    </Screen>
  );
}

/**
 * Live LuminaFutures screen: everything comes from the Sepolia contract
 * — 20 market prices polled every ~10s (no simulated drift), balance /
 * faucet countdown / volume points, open positions with on-chain PnL
 * and liquidation price. Open/close/trigger/liquidate/withdraw/claim
 * are real transactions through the TxConfirm accept/reject form.
 * The contract fixes SL/TP at open only, so there is no SL/TP editing,
 * no add-margin and no partial close here.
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
  const [withdrawText, setWithdrawText] = useState('');
  const [contractMaxLev, setContractMaxLev] = useState(50);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());

  const load = useCallback(async () => {
    if (!address) return;
    try {
      setContractMaxLev(await fetchFuturesMaxLeverage().catch(() => 50));
      const mk = await fetchFuturesMarkets();
      const [a, pos] = await Promise.all([
        fetchFuturesAccount(address), fetchFuturesPositions(address, mk),
      ]);
      setMarkets(mk); setAcct(a); setPositions(pos); setLoadedFor(address);
      setErr(null);
    } catch (e) {
      setErr(localizeError(t, e instanceof Error ? e.message : String(e)));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [address]);

  useEffect(() => {
    // Wallet switch: never show the previous wallet's balance/positions.
    setAcct(null); setPositions([]); setLoadedFor(null); setMsg(null); setErr(null);
    void load();
    const poll = setInterval(() => { void load(); }, 10_000);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => { clearInterval(poll); clearInterval(tick); };
  }, [load]);

  const market = markets.find((m) => m.symbol === symbol) ?? markets[0];
  const mark = market?.price ?? 0;
  const markOf = (sym: string): number =>
    markets.find((m) => m.symbol === sym)?.price ?? 0;
  const balance = acct?.balance ?? 0;
  const margin = parseNum(marginText);
  const stopLoss = slText.trim() ? parseNum(slText) : null;
  const takeProfit = tpText.trim() ? parseNum(tpText) : null;
  const notional = Number.isFinite(margin) && margin > 0 ? margin * leverage : 0;
  const openFee = notional * FUTURES_FEE_RATE;
  const previewLiq = mark > 0
    ? liquidationPrice({ side, entryPrice: mark, leverage }) : 0;
  const formError = useMemo(() => {
    if (!market || mark <= 0) return t.loading;
    if (!Number.isFinite(margin) || margin <= 0) return t.invalidMargin;
    if (leverage < 1 || leverage > contractMaxLev) return t.futuresInvalidLeverageLive;
    if ((stopLoss !== null && !Number.isFinite(stopLoss))
      || (takeProfit !== null && !Number.isFinite(takeProfit))) return t.slTpInvalid;
    if (slTpError(side, mark, stopLoss, takeProfit)) return t.slTpInvalid;
    if (balance < margin + openFee) return t.insufficientUsdt;
    return null;
  }, [market, mark, margin, leverage, contractMaxLev, stopLoss, takeProfit, side, balance, openFee, t]);

  const waitMs = acct ? futuresFaucetWaitMs(acct.lastFaucetAtMs, now) : 0;
  const cumVol = acct?.cumulativeVolume ?? 0;
  const intoThreshold = cumVol % FUTURES_VOLUME_PER_POINTS;
  const withdrawAmt = parseNum(withdrawText);
  const canWithdraw = Number.isFinite(withdrawAmt) && withdrawAmt > 0
    && withdrawAmt <= balance && !locked;
  const account = () => {
    if (!app.account) throw new Error('WALLET_REQUIRED');
    return app.account;
  };

  if (!address) {
    return (
      <Screen>
        <Title>{t.futuresTitle}</Title>
        <TestnetBadge compact />
        <Card><Sub>{t.walletRequired}</Sub><Sub>{t.futuresLiveNote}</Sub></Card>
      </Screen>
    );
  }

  const chip = (label: string, active: boolean, onPress: () => void) => (
    <Pressable key={label} onPress={onPress} accessibilityRole="button"
      accessibilityState={{ selected: active }}
      style={({ pressed }) => ({
        minHeight: 44, maxWidth: '100%', flexShrink: 1, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 10,
        borderWidth: 1.5, borderColor: active ? colors.gold : colors.border,
        backgroundColor: active ? 'rgba(245,196,81,0.16)' : colors.bg2,
        opacity: pressed ? 0.8 : 1,
      })}>
      <Text style={{ color: active ? colors.gold : colors.text, fontWeight: '800', fontSize: 14, flexShrink: 1, minWidth: 0 }}>{label}</Text>
    </Pressable>
  );
  const row = (k: string, v: string) => (
    <Row key={k}>
      <Text style={[s.label, { flex: 1 }]}>{k}</Text>
      <Text style={[s.value, { maxWidth: '62%', textAlign: app.rtl ? 'left' : 'right' }]}>{v}</Text>
    </Row>
  );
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
      [t.pnl, `${p.pnl >= 0 ? '+' : ''}${fmtUsd(p.pnl)} USDT`],
      [t.futuresFee, `${fmtUsd(closeFee)} USDT`],
    ];
  };

  return (
    <Screen>
      {tx.element}
      <ScrollView contentContainerStyle={{ gap: 14, paddingBottom: 28 }}
        keyboardShouldPersistTaps="handled">
        <Title>{t.futuresTitle}</Title>
        <TestnetBadge compact />
        <MainnetBanner />
        <Card>
          <Sub>{t.futuresLiveNote}</Sub>
          {row(t.futuresLiveBalance, `${fmtUsd(balance)} USDT`)}
          {row(t.futuresWalletFusdt, `${fmtUsd(acct?.walletFusdt ?? 0)} fUSDT`)}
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
          <Title>{t.futuresWithdraw}</Title>
          <Sub>{t.futuresWithdrawNote}</Sub>
          <Field value={withdrawText} onChangeText={setWithdrawText}
            keyboardType="decimal-pad" placeholder={t.amount} />
          <GhostButton label={t.futuresWithdraw} disabled={!canWithdraw}
            onPress={() => tx.confirm({
              title: t.futuresWithdraw,
              to: CONTRACTS.futures,
              rows: [
                [t.amount, `${fmtUsd(withdrawAmt)} USDT`],
                [t.futuresLiveBalance, `${fmtUsd(balance)} USDT`],
                [t.futuresWalletFusdt, `${fmtUsd(acct?.walletFusdt ?? 0)} fUSDT`],
              ],
              platformFeeSoul: null, networkFee: netFee,
              total: `${fmtUsd(withdrawAmt)} fUSDT`,
              action: () => withdrawFuturesOnChain(account(), withdrawAmt),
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

        <Card>
          <Title>{t.openPosition}</Title>
          <FuturesMarket symbol={symbol} contractPrice={mark} ar={app.lang === 'ar'} rtl={app.rtl}
            coins={(markets.length ? markets : FUTURES_COINS.map((c, id) => ({
              id, symbol: c.symbol, price: 0,
            }))).map((m) => ({
              symbol: m.symbol, name: m.symbol === 'XAU' ? 'Gold 🥇' : m.symbol, price: m.price,
            }))}
            onSelect={setSymbol} />
          {!!address && !!uidForAddress(address) && (
            <Sub>UID: {uidForAddress(address)}</Sub>
          )}
          <View style={{ flexDirection: app.rtl ? 'row-reverse' : 'row', gap: 10 }}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <GoldButton fill label={t.long} disabled={side === 'long'}
                onPress={() => setSide('long')} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <GoldButton fill danger label={t.short} disabled={side === 'short'}
                onPress={() => setSide('short')} />
            </View>
          </View>
          <Field value={marginText} onChangeText={setMarginText}
            keyboardType="decimal-pad" placeholder={t.margin} />
          <Sub>{t.leverage}: {leverage}x</Sub>
          {contractMaxLev < FUTURES_MAX_LEVERAGE && (
            <Sub>{app.lang === 'ar'
              ? `العقد المنشور حاليًا حدّه ${contractMaxLev}x؛ رافعة 150x تفتح تلقائيًا بعد إعادة نشر العقد المحدّث.`
              : `The deployed contract currently caps leverage at ${contractMaxLev}x; 150x unlocks automatically after the updated contract is redeployed.`}</Sub>
          )}
          <View style={{
            flexDirection: app.rtl ? 'row-reverse' : 'row', flexWrap: 'wrap', gap: 8,
          }}>
            {[1, 5, 10, 20, 50, 75, 100, 125, 150].filter((l) => l <= contractMaxLev).map((l) => chip(`${l}x`, leverage === l, () => setLeverage(l)))}
          </View>
          <Field value={slText} onChangeText={setSlText}
            keyboardType="decimal-pad" placeholder={t.stopLoss} />
          <Field value={tpText} onChangeText={setTpText}
            keyboardType="decimal-pad" placeholder={t.takeProfit} />
          <View style={{ flexDirection: app.rtl ? 'row-reverse' : 'row', flexWrap: 'wrap', gap: 8 }}>
            {[1, 2, 5, 10].map((pct) => chip(`SL/TP ±${pct}%`, false, () => {
              const d = side === 'long' ? 1 : -1;
              setSlText(String(+(mark * (1 - d * pct / 100)).toFixed(4)));
              setTpText(String(+(mark * (1 + d * pct / 100)).toFixed(4)));
            }))}
          </View>
          <Sub>{app.lang === 'ar'
            ? 'هامش معزول · أمر سوق · وقف خسارة وجني أرباح عند الفتح'
            : 'Isolated margin · Market order · Stop loss / take profit at open'}</Sub>
          <Sub>{t.futuresSlTpAtOpenNote}</Sub>
          {row(t.notional, `${fmtUsd(notional)} USDT`)}
          {row(t.futuresFee, `${fmtUsd(openFee)} USDT`)}
          {row(t.liqPrice, `${fmtPrice(previewLiq)} USDT`)}
          {!!formError && balance > 0 && <ErrorText text={formError} />}
          <Sub>{t.futuresLiveConfirmNote}</Sub>
          <GoldButton label={t.openPosition} disabled={!!formError || locked}
            onPress={() => {
              if (!market) return;
              tx.confirm({
                title: t.confirmOpenPosition,
                to: CONTRACTS.futures,
                rows: [
                  [t.coin, `${symbol}/USDT`],
                  [t.side, side === 'long' ? t.long : t.short],
                  [t.margin, `${fmtUsd(margin)} USDT`],
                  [t.leverage, `${leverage}x`],
                  [t.notional, `${fmtUsd(notional)} USDT`],
                  [t.entryPrice, `~${fmtPrice(mark)} USDT`],
                  [t.liqPrice, `${fmtPrice(previewLiq)} USDT`],
                  ...(stopLoss !== null
                    ? [[t.stopLoss, `${fmtPrice(stopLoss)} USDT`] as [string, string]] : []),
                  ...(takeProfit !== null
                    ? [[t.takeProfit, `${fmtPrice(takeProfit)} USDT`] as [string, string]] : []),
                  [t.futuresFee, `${fmtUsd(openFee)} USDT`],
                ],
                platformFeeSoul: null, networkFee: netFee,
                total: `${fmtUsd(margin + openFee)} USDT`,
                action: () => openFuturesPositionOnChain(account(), {
                  marketId: market.id, isLong: side === 'long',
                  marginUsdt: margin, leverage, stopLoss, takeProfit,
                }),
                after: () => {
                  setMsg(`${t.futuresOpenedLive} ${symbol} ${side === 'long' ? t.long : t.short}`);
                  void load();
                },
              });
            }} />
        </Card>

        <Card>
          <Title>{t.futuresPositions} ({positions.length})</Title>
          {positions.length === 0 && <Sub>{t.noFuturesPositions}</Sub>}
          {positions.map((p) => {
            const pMark = markOf(p.symbol);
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
                    color: p.pnl >= 0 ? colors.success : colors.danger, fontWeight: '900',
                    flexShrink: 1, minWidth: 0, textAlign: app.rtl ? 'left' : 'right',
                  }}>
                    {p.pnl >= 0 ? '+' : ''}{fmtUsd(p.pnl)} USDT
                  </Text>
                </Row>
                {row(t.margin, `${fmtUsd(p.margin)} USDT`)}
                {row(t.notional, `${fmtUsd(p.margin * p.leverage)} USDT`)}
                {row(t.entryPrice, `${fmtPrice(p.entryPrice)} USDT`)}
                {row(t.futuresLiveMark, `${fmtPrice(pMark)} USDT`)}
                {row(t.liqPrice, `${fmtPrice(p.liquidationPrice)} USDT`)}
                {p.stopLoss !== null && row(t.stopLoss, `${fmtPrice(p.stopLoss)} USDT`)}
                {p.takeProfit !== null && row(t.takeProfit, `${fmtPrice(p.takeProfit)} USDT`)}
                {row(t.pnl, `${p.pnl >= 0 ? '+' : ''}${fmtUsd(p.pnl)} USDT`)}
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
        </Card>
      </ScrollView>
    </Screen>
  );
}
