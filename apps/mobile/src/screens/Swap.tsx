import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, Text, View } from 'react-native';
import { useApp } from '../state/AppContext';
import { Card, DemoBanner, ErrorText, Field, GhostButton, GoldButton, MainnetBanner, PromoBanner, Row, Screen, Sub, TestnetBadge, Title, TokenPicker, s } from '../components/ui';
import { PriceChart, simulatedSeries } from '../components/PriceChart';
import { findPool } from '../chain/demo';
import { tokenBySymbol, type TokenSymbol } from '../config/tokens';
import { fmt, parseAmount } from '../utils/format';
import { demoQuote } from '../chain/demo';
import { onChainQuote, ensureAllowance, fetchSyncPrices } from '../chain/client';
import { CONTRACTS } from '../config/contracts';
import { colors } from '../theme';

export default function Swap() {
  const app = useApp(); const { t } = app;
  const [from, setFrom] = useState<TokenSymbol>('SOUL');
  const [to, setTo] = useState<TokenSymbol>('tUSDC');
  const [amount, setAmount] = useState('');
  const [slippage, setSlippage] = useState(0.5);
  const [busy, setBusy] = useState(false); const [approved, setApproved] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [chainOut, setChainOut] = useState<bigint>(0n);
  const [chainRoute, setChainRoute] = useState<string[]>([]);
  const [deadlineMin, setDeadlineMin] = useState('20');
  const [syncSeries, setSyncSeries] = useState<number[]>([]);
  const amountIn = parseAmount(amount, tokenBySymbol(from).decimals);
  const balance = app.balances[from] ?? 0n;
  const demoQ = useMemo(() => {
    if (!app.demoMode || !app.demo || amountIn === 0n) return null;
    if ((from === 'ETH' && to === 'WETH') || (from === 'WETH' && to === 'ETH')) return { amountOut: amountIn, priceImpactPct: 0, midPrice: 1, route: [from, to], feeAmount: 0n };
    return demoQuote(app.demo, from === 'ETH' ? 'WETH' : from, to === 'ETH' ? 'WETH' : to, amountIn);
  }, [app.demoMode, app.demo, from, to, amountIn]);
  // ETH in demo trades against WETH pools 1:1 for quoting purposes.
  useEffect(() => {
    setApproved(app.demoMode || from === 'ETH');
    if (app.demoMode || amountIn === 0n) { setChainOut(0n); return; }
    let live = true;
    onChainQuote(from, to, amountIn).then((q) => { if (live) { setChainOut(q.amountOut); setChainRoute(q.route); } }).catch((e) => { if (live) setErr(e instanceof Error ? e.message : String(e)); });
    return () => { live = false; };
  }, [app.demoMode, from, to, amountIn]);
  const amountOut = app.demoMode ? (demoQ?.amountOut ?? 0n) : chainOut;
  const minOut = amountOut * BigInt(Math.round((100 - slippage) * 100)) / 10000n;
  const impact = demoQ?.priceImpactPct;
  const price = amountIn > 0n && amountOut > 0n
    ? (Number(amountOut) / 10 ** tokenBySymbol(to).decimals) / (Number(amountIn) / 10 ** tokenBySymbol(from).decimals) : 0;
  const route = app.demoMode ? (demoQ?.route ?? [from, to]) : (chainRoute.length ? chainRoute : [from, to]);
  const feeAmount = app.demoMode ? (demoQ?.feeAmount ?? amountIn * BigInt(app.feeBps) / 10000n) : amountIn * BigInt(app.feeBps) / 10000n;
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
  const canSwap = !locked && amountIn > 0n && amountOut > 0n && !insufficient && approved;
  return (
    <Screen>
      <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 24 }}>
        <Title>♛ {t.trade}</Title>
        <PromoBanner height={120} />
        <TestnetBadge compact />
        <DemoBanner /><MainnetBanner /><ErrorText text={err ?? app.error} />
        <PriceChart title={`${from} → ${to}`} series={chartSeries}
          currentLabel={midPrice ? `1 ${from} ≈ ${midPrice.toPrecision(6)} ${to}` : `1 ${from} → ${to}`}
          source={app.demoMode ? 'demo' : 'onchain'} />
        <Card>
          <Row><Text style={s.label}>{t.youPay}</Text><Text style={s.label}>{t.balance}: {fmt(balance, tokenBySymbol(from).decimals)} {from}</Text></Row>
          <Row>
            <Field value={amount} onChangeText={setAmount} placeholder="0.0" keyboardType="decimal-pad" style={{ flex: 1, fontSize: 24, fontWeight: '800' }} />
            <TokenPicker value={from} exclude={to} onChange={setFrom} />
          </Row>
          <Row>
            {[25, 50, 100].map((p) => (
              <GhostButton key={p} label={`${p}%`} onPress={() => setAmount(fmt(balance * BigInt(p) / 100n, tokenBySymbol(from).decimals, tokenBySymbol(from).decimals))} />
            ))}
          </Row>
        </Card>
        <Pressable onPress={() => { setFrom(to); setTo(from); setAmount(''); }} style={{ alignSelf: 'center', backgroundColor: colors.card2, borderColor: colors.gold, borderWidth: 1, borderRadius: 999, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: colors.gold, fontSize: 20 }}>⇅</Text>
        </Pressable>
        <Card>
          <Row><Text style={s.label}>{t.youReceive}</Text><Text style={s.label}>{t.balance}: {fmt(app.balances[to] ?? 0n, tokenBySymbol(to).decimals)} {to}</Text></Row>
          <Row>
            <Text style={[s.bigAmount, { flex: 1 }]}>{fmt(amountOut, tokenBySymbol(to).decimals)}</Text>
            <TokenPicker value={to} exclude={from} onChange={setTo} />
          </Row>
        </Card>
        <Card>
          <Row><Text style={s.label}>{t.price}</Text><Text style={s.value}>{price ? `1 ${from} ≈ ${price.toPrecision(6)} ${to}` : '—'}</Text></Row>
          <Row><Text style={s.label}>{t.impact}</Text><Text style={[s.value, impact !== undefined && impact > 5 ? { color: colors.danger } : null]}>{impact !== undefined ? `${impact.toFixed(2)}%` : '—'}</Text></Row>
          <Row><Text style={s.label}>{t.feeToProject}</Text><Text style={s.value}>{(app.feeBps / 100).toFixed(2)}%</Text></Row>
          <Row><Text style={s.label}>{t.feeAmount}</Text><Text style={s.value}>{fmt(feeAmount, tokenBySymbol(from).decimals, 6)} {from}</Text></Row>
          <Row><Text style={s.label}>{t.route}</Text><Text style={s.value}>{route.join(' → ')}</Text></Row>
          <Row><Text style={s.label}>{t.deadline}</Text>
            <Field value={deadlineMin} onChangeText={setDeadlineMin} keyboardType="number-pad" style={{ width: 80, paddingVertical: 6 }} /></Row>
          {(from === 'SOUL' || to === 'SOUL') && <Sub>{t.soulRefPrice}. {t.soulPriceNote}</Sub>}
          {impact !== undefined && impact > 5 && <Text style={{ color: colors.danger, fontWeight: '800' }}>{t.highImpact} ({impact.toFixed(2)}%)</Text>}
          <Row><Text style={s.label}>{t.minReceived}</Text><Text style={s.value}>{fmt(minOut, tokenBySymbol(to).decimals)} {to}</Text></Row>
          <Row><Text style={s.label}>{t.slippage}</Text>
            <View style={{ flexDirection: 'row', gap: 6 }}>
              {[0.1, 0.5, 1, 3].map((v) => <GhostButton key={v} label={slippage === v ? `✓ ${v}%` : `${v}%`} onPress={() => setSlippage(v)} />)}
            </View>
          </Row>
        </Card>
        {!approved && !locked && (
          <GhostButton label={`${t.approve} ${from}`} disabled={amountIn === 0n || busy} onPress={() => {
            setBusy(true); setErr(null);
            const addr = tokenBySymbol(from).address;
            if (!app.account || !addr) { setErr('WALLET_LOCKED_OR_EXTERNAL'); setBusy(false); return; }
            ensureAllowance(app.account, addr, CONTRACTS.router, amountIn)
              .then(() => setApproved(true)).catch((e) => setErr(e instanceof Error ? e.message : String(e))).finally(() => setBusy(false));
          }} />
        )}
        <GoldButton
          busy={busy}
          disabled={!canSwap}
          label={locked ? t.mainnetLocked : insufficient ? t.insufficient : amountIn === 0n ? t.enterAmount : `${t.doSwap} ${from} → ${to}`}
          onPress={() => {
            setBusy(true); setErr(null);
            // Demo ETH uses WETH pool; settle ETH balance via WETH symbol mapping in simulator is avoided:
app.doSwap(from, to, amountIn, minOut, route, parseInt(deadlineMin, 10) || 20)
              .then(() => { Alert.alert(t.success, app.demoMode ? t.simulated : t.txSent); setAmount(''); })
              .catch((e) => setErr(e instanceof Error ? e.message : String(e)))
              .finally(() => setBusy(false));
          }}
        />
        <GhostButton label={t.refresh} onPress={() => void app.refresh()} />
        {app.demoMode && <Sub>{t.demo}</Sub>}
      </ScrollView>
    </Screen>
  );
}
