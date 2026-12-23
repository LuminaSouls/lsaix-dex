import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { useApp } from '../state/AppContext';
import {
  Card, ConfirmPair, ErrorText, Field, GhostButton, GoldButton, Row, Screen,
  Sub, TestnetBadge, Title, localizeError, s,
} from '../components/ui';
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
 * Futures testnet section. No futures contract is deployed on-chain, so
 * this is a clearly labeled LOCAL simulation: balance, daily 1000 USDT
 * faucet and positions are stored on-device per wallet; prices are
 * simulated local reference prices. Open/close go through a
 * confirmation form with fees, margin, leverage, liquidation price,
 * stop loss / take profit and PnL — nothing is sent on-chain.
 */
export default function Futures() {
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
        minHeight: 44, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 10,
        borderWidth: 1.5, borderColor: active ? colors.gold : colors.border,
        backgroundColor: active ? 'rgba(245,196,81,0.16)' : colors.bg2,
        opacity: pressed ? 0.8 : 1,
      })}>
      <Text style={{ color: active ? colors.gold : colors.text, fontWeight: '800', fontSize: 14 }}>{label}</Text>
    </Pressable>
  );
  const confirmRow = (k: string, v: string) => (
    <Row key={k}><Text style={s.label}>{k}</Text><Text style={s.value}>{v}</Text></Row>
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
          <Sub>{t.coin} (20)</Sub>
          <View style={{
            flexDirection: app.rtl ? 'row-reverse' : 'row', flexWrap: 'wrap', gap: 8,
            width: '100%', maxWidth: '100%',
          }}>
            {FUTURES_COINS.map((c) => chip(
              c.symbol === 'XAU' ? 'XAU 🥇' : c.symbol,
              symbol === c.symbol,
              () => setSymbol(c.symbol),
            ))}
          </View>
          <Row>
            <Text style={s.label}>{symbol}/USDT · {t.futuresMark}</Text>
            <Text style={s.value}>{fmtPrice(mark)} USDT</Text>
          </Row>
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
            {[1, 2, 5, 10, 20].map((l) => chip(`${l}x`, leverage === l, () => setLeverage(l)))}
          </View>
          <Field value={slText} onChangeText={setSlText}
            keyboardType="decimal-pad" placeholder={t.stopLoss} />
          <Field value={tpText} onChangeText={setTpText}
            keyboardType="decimal-pad" placeholder={t.takeProfit} />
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
          width: '100%', maxWidth: 560, alignSelf: 'center',
        }}>
          <Title>{t.confirmOpenPosition}</Title>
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
          width: '100%', maxWidth: 560, alignSelf: 'center',
        }}>
          <Title>{t.confirmClosePosition}</Title>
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
