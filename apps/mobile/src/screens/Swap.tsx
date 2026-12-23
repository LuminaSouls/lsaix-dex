import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { useApp } from '../state/AppContext';
import { ErrorText, Field, GhostButton, GoldButton, MainnetBanner, Row, Screen, Sub, Title, TokenIcon, TokenPicker, s, localizeError } from '../components/ui';
import { PriceChart, simulatedSeries } from '../components/PriceChart';
import { findPool } from '../chain/demo';
import { tokenBySymbol, type TokenSymbol } from '../config/tokens';
import { fmt, fmtCompact, parseAmount } from '../utils/format';
import { demoQuote } from '../chain/demo';
import { onChainQuote, ensureAllowance, fetchSyncPrices } from '../chain/client';
import { CONTRACTS } from '../config/contracts';
import { colors } from '../theme';
import { useTxConfirm } from '../components/TxConfirm';

export default function Swap() {
  const app = useApp(); const { t } = app;
  const [from, setFrom] = useState<TokenSymbol>('SOUL');
  const [to, setTo] = useState<TokenSymbol>('tUSDC');
  const [amount, setAmount] = useState('');
  const [slippage, setSlippage] = useState(0.5);
  const [busy, setBusy] = useState(false); const [approved, setApproved] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [chainOut, setChainOut] = useState<bigint>(0n);
  const [chainFeeSoul, setChainFeeSoul] = useState<bigint>(0n);
  const [chainImpact, setChainImpact] = useState(0);
  const [chainReserveIn, setChainReserveIn] = useState<bigint>(0n);
  const [chainRecommendedMax, setChainRecommendedMax] = useState<bigint>(0n);
  const [chainHardMax, setChainHardMax] = useState<bigint>(0n);
  const tx = useTxConfirm();
  const [chainRoute, setChainRoute] = useState<string[]>([]);
  const [quoting, setQuoting] = useState(false);
  const [deadlineMin, setDeadlineMin] = useState('20');
  const [syncSeries, setSyncSeries] = useState<number[]>([]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const amountIn = parseAmount(amount, tokenBySymbol(from).decimals);
  const balance = app.balances[from] ?? 0n;
  const demoQ = useMemo(() => {
    if (!app.demoMode || !app.demo || amountIn === 0n) return null;
    if ((from === 'ETH' && to === 'WETH') || (from === 'WETH' && to === 'ETH')) return { amountOut: amountIn, grossOut: amountIn, priceImpactPct: 0, midPrice: 1, route: [from, to], feeAmount: 0n, feeSoul: 0n };
    return demoQuote(app.demo, from === 'ETH' ? 'WETH' : from, to === 'ETH' ? 'WETH' : to, amountIn);
  }, [app.demoMode, app.demo, from, to, amountIn]);
  // ETH in demo trades against WETH pools 1:1 for quoting purposes.
  useEffect(() => {
    setApproved(app.demoMode || from === 'ETH');
    setChainOut(0n); setChainFeeSoul(0n); setChainImpact(0); setChainReserveIn(0n); setChainRecommendedMax(0n); setChainHardMax(0n); setChainRoute([]); setErr(null);
    if (app.demoMode || amountIn === 0n) { setQuoting(false); return; }
    setQuoting(true);
    let live = true;
    onChainQuote(from, to, amountIn).then((q) => { if (live) { setChainOut(q.amountOut); setChainRoute(q.route); setChainFeeSoul(q.feeSoul); setChainImpact(q.priceImpactPct); setChainReserveIn(q.reserveIn); setChainRecommendedMax(q.recommendedMaxIn); setChainHardMax(q.hardMaxIn); setErr(null); setQuoting(false); } }).catch((e) => { if (live) { setErr(localizeError(t, e instanceof Error ? e.message : String(e))); setQuoting(false); } });
    return () => { live = false; };
  }, [app.demoMode, from, to, amountIn]);
  const amountOut = app.demoMode ? (demoQ?.amountOut ?? 0n) : chainOut;
  const minOut = amountOut * BigInt(Math.round((100 - slippage) * 100)) / 10000n;
  const impact = app.demoMode ? demoQ?.priceImpactPct : chainImpact;
  const reserveIn = app.demoMode ? 0n : chainReserveIn;
  const recommendedMax = app.demoMode ? 0n : chainRecommendedMax;
  const hardMax = app.demoMode ? 0n : chainHardMax;
  const tooLargeForLiquidity = hardMax > 0n && amountIn > hardMax;
  const highImpact = (impact ?? 0) > 5;
  const price = amountIn > 0n && amountOut > 0n
    ? (Number(amountOut) / 10 ** tokenBySymbol(to).decimals) / (Number(amountIn) / 10 ** tokenBySymbol(from).decimals) : 0;
  const route = app.demoMode ? (demoQ?.route ?? [from, to]) : (chainRoute.length ? chainRoute : [from, to]);
  const feeSoul = app.demoMode ? (demoQ?.feeSoul ?? 0n) : chainFeeSoul;
  const soulBal = app.balances.SOUL ?? 0n;
  const needSoulFee = from !== 'SOUL' && to !== 'SOUL' && feeSoul > soulBal && amountIn > 0n;
  const midPrice = useMemo(() => {
    if (app.demoMode && app.demo) {
      const pool = findPool(app.demo, from === 'ETH' ? 'WETH' : from, to === 'ETH' ? 'WETH' : to);
      if (pool) {
        const fwd = pool.a === (from === 'ETH' ? 'WETH' : from);
        const rIn = Number(BigInt(fwd ? pool.reserveA : pool.reserveB)) / 10 ** tokenBySymbol(from).decimals;
        const rOut = Number(BigInt(fwd ? pool.reserveB : pool.reserveA)) / 10 ** tokenBySymbol(to).decimals;
        return rIn > 0 ? rOut / rIn : 0;
      }
      return demoQ?.midPrice ?? 0;
    }
    return 0;
  }, [app.demoMode, app.demo, from, to, demoQ]);
  useEffect(() => {
    if (app.demoMode) { setSyncSeries([]); return; }
    const pool = app.poolsOnChain.find((x) => (x.a === from && x.b === to) || (x.a === to && x.b === from));
    if (!pool) { setSyncSeries([]); return; }
    let live = true;
    fetchSyncPrices(pool.pair, pool.a === from, tokenBySymbol(from).decimals, tokenBySymbol(to).decimals)
      .then((series) => { if (live) setSyncSeries(series); }).catch(() => undefined);
    return () => { live = false; };
  }, [app.demoMode, app.poolsOnChain, from, to]);
  const chartSeries = app.demoMode ? simulatedSeries(`${from}/${to}`, midPrice) : syncSeries;
  const locked = app.chainId === 1;
  const insufficient = amountIn > balance;
  const canSwap = !locked && !quoting && amountIn > 0n && amountOut > 0n && !insufficient && approved && !needSoulFee && !tooLargeForLiquidity;
  const executeSwap = () => {
    tx.confirm({
      title: t.confirmSwap,
      rows: [
        [t.youPay, `${fmt(amountIn, tokenBySymbol(from).decimals)} ${from}`],
        [t.youReceive, `${fmt(amountOut, tokenBySymbol(to).decimals)} ${to}`],
        [t.minReceived, `${fmt(minOut, tokenBySymbol(to).decimals)} ${to}`],
        [t.route, route.join(' → ')],
        [t.impact, `${(impact ?? 0).toFixed(2)}%`],
        ...(recommendedMax > 0n ? [[t.recommendedMax, `${fmt(recommendedMax, tokenBySymbol(from).decimals)} ${from}`] as [string, string]] : []),
      ],
      platformFeeSoul: `${(app.feeBps / 100).toFixed(2)}% · ${fmt(feeSoul, 18, 6)} SOUL`,
      networkFee: app.demoMode ? '~0.0003 Sepolia ETH' : t.gasPaidInEth,
      total: `${fmt(amountIn, tokenBySymbol(from).decimals)} ${from}${from !== 'SOUL' && to !== 'SOUL' ? ` + ${fmt(feeSoul, 18, 6)} SOUL` : ''}`,
      action: async () => { await app.doSwap(from, to, amountIn, minOut, route, parseInt(deadlineMin, 10) || 20); },
      after: () => setAmount(''),
    });
  };
  const detailRow = (label: string, value: string, danger?: boolean) => (
    <Row><Text style={s.label}>{label}</Text>
      <Text style={[s.value, danger ? { color: colors.danger } : null]}>{value}</Text></Row>
  );
  const swapBox = (label: string, bal: bigint, sym: TokenSymbol, children: React.ReactNode) => (
    <View style={{
      backgroundColor: colors.surface, borderColor: colors.borderSoft, borderWidth: 1,
      borderRadius: 20, padding: 16, gap: 8,
    }}>
      <Row>
        <Text style={{ color: colors.muted, fontSize: 13, fontWeight: '700' }}>{label}</Text>
        <Text style={{ color: colors.muted, fontSize: 12.5 }}>
          {t.balance}: {fmtCompact(bal, tokenBySymbol(sym).decimals)} {sym}
        </Text>
      </Row>
      {children}
    </View>
  );
  return (
    <Screen>
      <ScrollView contentContainerStyle={{ gap: 14, paddingBottom: 28, alignItems: 'center' }}>
        <View style={{ width: '100%', maxWidth: 480, gap: 14 }}>
          <MainnetBanner /><ErrorText text={err ?? app.error} />
          {/* ---- Central swap card (Uniswap/PancakeSwap-style layout) ---- */}
          <View style={{
            backgroundColor: colors.card, borderColor: 'rgba(245,196,81,0.35)', borderWidth: 1,
            borderRadius: 28, padding: 18, gap: 6,
            shadowColor: '#050210', shadowOpacity: 0.55, shadowRadius: 22,
            shadowOffset: { width: 0, height: 10 }, elevation: 8,
          }}>
            <Row>
              <Text style={{ color: colors.text, fontSize: 20, fontWeight: '900' }}>{t.swap}</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <View style={{
                  flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 999,
                  borderWidth: 1, borderColor: 'rgba(245,196,81,0.5)', paddingVertical: 4, paddingHorizontal: 10,
                  backgroundColor: 'rgba(245,196,81,0.08)',
                }}>
                  <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: colors.gold }} />
                  <Text style={{ color: colors.gold, fontSize: 11.5, fontWeight: '800' }}>Sepolia</Text>
                </View>
                <Pressable onPress={() => setSettingsOpen(true)} accessibilityRole="button" accessibilityLabel={t.swapSettings}
                  style={({ pressed }) => ({
                    width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center',
                    backgroundColor: colors.surface, borderColor: colors.borderSoft, borderWidth: 1,
                    opacity: pressed ? 0.8 : 1,
                  })}>
                  <Text style={{ color: colors.gold, fontSize: 18 }}>⚙</Text>
                </Pressable>
              </View>
            </Row>
            <View style={{ height: 6 }} />
            {swapBox(t.youPay, balance, from, (<>
              <Row>
                <Field value={amount} onChangeText={setAmount} placeholder="0.0" keyboardType="decimal-pad"
                  style={{ flex: 1, minWidth: 0, fontSize: 30, fontWeight: '800', backgroundColor: 'transparent', borderWidth: 0, paddingHorizontal: 0, minHeight: 44 }} />
                <TokenPicker value={from} exclude={to} onChange={setFrom} />
              </Row>
              <View style={{ flexDirection: 'row', gap: 6 }}>
                {[25, 50, 100].map((pct) => (
                  <Pressable key={pct} onPress={() => setAmount(fmt(balance * BigInt(pct) / 100n, tokenBySymbol(from).decimals, tokenBySymbol(from).decimals))}
                    style={({ pressed }) => ({
                      borderRadius: 999, paddingVertical: 10, paddingHorizontal: 14, minHeight: 44, justifyContent: 'center',
                      backgroundColor: colors.card2, borderColor: colors.borderSoft, borderWidth: 1,
                      opacity: pressed ? 0.8 : 1,
                    })}>
                    <Text style={{ color: colors.gold, fontSize: 12, fontWeight: '800' }}>{pct === 100 ? t.max : `${pct}%`}</Text>
                  </Pressable>
                ))}
              </View>
            </>))}
            <View style={{ alignItems: 'center', marginVertical: -14, zIndex: 2 }}>
              <Pressable onPress={() => { setFrom(to); setTo(from); setAmount(''); }} accessibilityRole="button" accessibilityLabel={t.flip}
                style={({ pressed }) => ({
                  width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center',
                  backgroundColor: colors.card2, borderColor: colors.gold, borderWidth: 2,
                  opacity: pressed ? 0.85 : 1,
                  shadowColor: '#050210', shadowOpacity: 0.5, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 5,
                })}>
                <Text style={{ color: colors.gold, fontSize: 19, fontWeight: '900' }}>⇅</Text>
              </Pressable>
            </View>
            {swapBox(t.youReceive, app.balances[to] ?? 0n, to, (
              <Row>
                <Text style={{ flex: 1, minWidth: 0, color: amountOut > 0n ? colors.text : colors.muted2, fontSize: 30, fontWeight: '800', writingDirection: 'ltr' }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5}>
                  {amountOut > 0n ? fmt(amountOut, tokenBySymbol(to).decimals) : '0.0'}
                </Text>
                <TokenPicker value={to} exclude={from} onChange={setTo} />
              </Row>
            ))}
            {amountIn > 0n && amountOut === 0n && !app.demoMode && <Sub>{t.noRoute}</Sub>}
            {amountIn > 0n && amountOut > 0n && (tooLargeForLiquidity || highImpact || (impact ?? 0) > 1) && (
              <View style={{ gap: 6 }}>
                <Text style={{ color: tooLargeForLiquidity || highImpact ? colors.danger : colors.muted, fontWeight: '800', lineHeight: 20 }}>
                  {tooLargeForLiquidity ? t.liquidityTooLow : highImpact ? t.highPriceImpact : t.impact}
                  {' '}{(impact ?? 0).toFixed(2)}%
                  {reserveIn > 0n ? ` · ${t.poolLiquidity}: ${fmt(reserveIn, tokenBySymbol(from).decimals)} ${from}` : ''}
                  {recommendedMax > 0n ? ` · ${t.recommendedMax}: ${fmt(recommendedMax, tokenBySymbol(from).decimals)} ${from}` : ''}
                </Text>
                {recommendedMax > 0n && (
                  <GhostButton label={`${t.max}: ${fmt(recommendedMax, tokenBySymbol(from).decimals)} ${from}`}
                    onPress={() => setAmount(fmt(recommendedMax, tokenBySymbol(from).decimals, tokenBySymbol(from).decimals))} />
                )}
              </View>
            )}
            {/* Rate line + collapsible details */}
            <Pressable onPress={() => setDetailsOpen((v) => !v)} accessibilityRole="button"
              style={{ paddingVertical: 8 }}>
              <Row>
                <Text style={{ color: colors.muted, fontSize: 13 }}>
                  {price ? `1 ${from} ≈ ${price.toPrecision(6)} ${to}` : t.details}
                </Text>
                <Text style={{ color: colors.gold, fontSize: 13, fontWeight: '800' }}>{detailsOpen ? '▴' : '▾'}</Text>
              </Row>
            </Pressable>
            {detailsOpen && (
              <View style={{ gap: 6, paddingBottom: 6 }}>
                {detailRow(t.impact, impact !== undefined ? `${impact.toFixed(2)}%` : '—', impact !== undefined && impact > 5)}
                {detailRow(t.minReceived, `${fmt(minOut, tokenBySymbol(to).decimals)} ${to}`)}
                {detailRow(t.platformFeeSoul, `${(app.feeBps / 100).toFixed(2)}% · ${fmt(feeSoul, 18, 6)} SOUL`)}
                {detailRow(t.slippage, `${slippage}%`)}
                {detailRow(t.route, route.join(' → '))}
                {detailRow(t.faucetEstFee, app.demoMode ? '~0.0003 Sepolia ETH' : t.gasPaidInEth)}
                {(from === 'SOUL' || to === 'SOUL') && <Sub>{t.soulRefPrice}. {t.soulPriceNote}</Sub>}
                {impact !== undefined && impact > 5 && <Text style={{ color: colors.danger, fontWeight: '800' }}>{t.highImpact} ({impact.toFixed(2)}%)</Text>}
              </View>
            )}
            {!approved && !locked && (
              <GhostButton label={`${t.approve} ${from}`} disabled={amountIn === 0n || busy} onPress={() => {
                const addr = tokenBySymbol(from).address;
                if (!app.account || !addr) { setErr('WALLET_LOCKED_OR_EXTERNAL'); return; }
                tx.confirm({ title: `${t.approve} ${from}`,
                  rows: [[t.amount, `${fmt(amountIn, tokenBySymbol(from).decimals)} ${from}`]],
                  platformFeeSoul: null,
                  networkFee: app.demoMode ? '~0.0003 Sepolia ETH' : t.gasPaidInEth,
                  action: async () => { await ensureAllowance(app.account!, addr, CONTRACTS.router, amountIn); },
                  after: () => setApproved(true) });
              }} />
            )}
            {needSoulFee && (
              <>
                <Text style={{ color: colors.danger, fontWeight: '800' }}>{t.needSoulFee} ({fmt(feeSoul, 18, 6)} SOUL)</Text>
                <GhostButton label={t.buySoul} onPress={() => { setFrom('ETH'); setTo('SOUL'); }} />
              </>
            )}
            <GoldButton
              busy={busy}
              disabled={!canSwap}
              label={locked ? t.mainnetLocked : quoting ? t.loading : tooLargeForLiquidity ? t.liquidityTooLow : insufficient ? t.insufficient : amountIn === 0n ? t.enterAmount : t.reviewSwap}
              onPress={executeSwap}
            />
            {app.demoMode && <Sub>{t.demo}</Sub>}
          </View>
          <PriceChart title={`${from} → ${to}`} series={chartSeries}
            currentLabel={midPrice ? `1 ${from} ≈ ${midPrice.toPrecision(6)} ${to}` : `1 ${from} → ${to}`}
            source={app.demoMode ? 'demo' : 'onchain'} />
          <GhostButton label={t.refresh} onPress={() => void app.refresh()} />
        </View>
      </ScrollView>
      {tx.element}
      {/* ---- Settings modal: slippage + deadline ---- */}
      <Modal visible={settingsOpen} transparent animationType="slide" onRequestClose={() => setSettingsOpen(false)}>
        <Pressable style={s.overlay} onPress={() => setSettingsOpen(false)}>
          <Pressable style={s.sheet} onPress={() => undefined}>
            <Title>{t.swapSettings}</Title>
            <Text style={s.label}>{t.slippage}</Text>
            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
              {[0.1, 0.5, 1, 3].map((v) => (
                <Pressable key={v} onPress={() => setSlippage(v)}
                  style={{
                    borderRadius: 999, paddingVertical: 9, paddingHorizontal: 16, borderWidth: 1,
                    backgroundColor: slippage === v ? colors.gold : colors.surface,
                    borderColor: slippage === v ? colors.gold : colors.borderSoft,
                  }}>
                  <Text style={{ color: slippage === v ? colors.goldText : colors.text, fontWeight: '800' }}>{v}%</Text>
                </Pressable>
              ))}
            </View>
            <Text style={s.label}>{t.deadline}</Text>
            <Field value={deadlineMin} onChangeText={setDeadlineMin} keyboardType="number-pad" />
            <GoldButton label={t.done} onPress={() => setSettingsOpen(false)} />
          </Pressable>
        </Pressable>
      </Modal>
    </Screen>
  );
}
