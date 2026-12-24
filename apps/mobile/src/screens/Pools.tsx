import React, { useEffect, useMemo, useState } from 'react';
import { Alert, ScrollView, Text, View } from 'react-native';
import { useApp } from '../state/AppContext';
import { useTxConfirm } from '../components/TxConfirm';
import { Card, ErrorText, Field, GhostButton, GoldButton, MainnetBanner, Row, Screen, Sub, TestnetBadge, Title, TokenBadge, TokenIcon, TokenPicker, s, localizeError } from '../components/ui';
import { PriceChart } from '../components/PriceChart';
import { fetchRecentTrades, fetchSyncPrices, type OnChainPool } from '../chain/client';
import { fetchPoolVolumes24h, poolTvlUsd, poolUsdPrices } from '../chain/poolStats';
import { tokenBySymbol, type TokenSymbol } from '../config/tokens';
import { fmt, fmtCompact, fmtUsdCompact0, parseAmount } from '../utils/format';
import { colors } from '../theme';

type PoolView = OnChainPool;
export default function Pools() {
  const app = useApp(); const { t } = app;
  const tx = useTxConfirm();
  const netFee = t.gasPaidInEth;
  const [selected, setSelected] = useState<PoolView | null>(null);
  const [mode, setMode] = useState<'list' | 'add' | 'remove' | 'create'>('list');
  const [amtA, setAmtA] = useState(''); const [amtB, setAmtB] = useState('');
  const [pct, setPct] = useState(50);
  const [newA, setNewA] = useState<TokenSymbol>('SOUL'); const [newB, setNewB] = useState<TokenSymbol>('ETH');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const [recentTrades, setRecentTrades] = useState<{ pair: string; hash: string }[]>([]);
  const [syncSeries, setSyncSeries] = useState<number[]>([]);
  useEffect(() => {
    fetchRecentTrades().then(setRecentTrades).catch(() => undefined);
  }, [app.activity.length]);
  useEffect(() => {
    if (!selected) { setSyncSeries([]); return; }
    const pool = app.poolsOnChain.find((x) => x.a === selected.a && x.b === selected.b);
    if (!pool) return;
    fetchSyncPrices(pool.pair, pool.aIsToken0, tokenBySymbol(selected.a).decimals, tokenBySymbol(selected.b).decimals)
      .then(setSyncSeries).catch(() => undefined);
  }, [selected, app.poolsOnChain]);
  // Keep the open pool detail in sync with refreshed LP/reserves.
  useEffect(() => {
    if (!selected) return;
    const fresh = app.poolsOnChain.find((x) => x.a === selected.a && x.b === selected.b);
    if (fresh && (fresh.lpMine !== selected.lpMine || fresh.reserveA !== selected.reserveA || fresh.reserveB !== selected.reserveB)) {
      setSelected(fresh);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app.poolsOnChain]);
  const pools: PoolView[] = app.poolsOnChain;
  // TVL from reserve-derived USD prices (BFS from tUSDC=$1); 24h volume
  // from Swap events, scanned once and cached 5 min in poolStats.
  // null volume map = still scanning; null value = unknown ("—").
  const prices = useMemo(() => poolUsdPrices(pools), [pools]);
  const [volumes, setVolumes] = useState<Map<string, number | null> | null>(null);
  useEffect(() => {
    if (!pools.length) return;
    let live = true;
    fetchPoolVolumes24h(pools, prices).then((v) => { if (live) setVolumes(v); });
    return () => { live = false; };
  }, [pools, prices]);
  const locked = app.chainId === 1;
  const guestLive = !app.unlocked || !app.address;
  const liquidityState = (a: TokenSymbol, b: TokenSymbol) => {
    const x = parseAmount(amtA, tokenBySymbol(a).decimals);
    const y = parseAmount(amtB, tokenBySymbol(b).decimals);
    const insufficient = (x > (app.balances[a] ?? 0n)
      || y > (app.balances[b] ?? 0n) || (app.balances.ETH ?? 0n) === 0n
      || (a === 'ETH' && x >= (app.balances.ETH ?? 0n))
      || (b === 'ETH' && y >= (app.balances.ETH ?? 0n)));
    return { empty: x <= 0n || y <= 0n, insufficient };
  };
  const run = (fn: () => Promise<void>, after?: () => void) => {
    setBusy(true); setErr(null);
    fn().then(() => { Alert.alert(t.success, t.txSent); after?.(); })
      .catch((e) => setErr(localizeError(t, e instanceof Error ? e.message : String(e)))).finally(() => setBusy(false));
  };
  const tvlNum = (p: PoolView): number | null => poolTvlUsd(p, prices);
  const tvl = (p: PoolView): string => {
    const v = tvlNum(p);
    return v === null ? '—' : fmtUsdCompact0(v);
  };
  const volume24h = (p: PoolView): string => {
    if (!volumes) return '…';
    const v = volumes.get(p.pair.toLowerCase());
    return v === null || v === undefined ? '—' : fmtUsdCompact0(v);
  };
  const trending = [...pools].sort((a, b) => (tvlNum(b) ?? -1) - (tvlNum(a) ?? -1)).slice(0, 3);
  // LP fee yield is contractually 0%: LuminaPair has no pair-level swap
  // fee; the 2.5% platform fee goes in SOUL to the project treasury.
  // See the note under the pool list — never invent an APY.
  const apy = (): string => '0.00%';
  // Existing pool: typing one side quotes the proportional other side from
  // live reserves, so amounts always match the pool ratio.
  const amountForm = (a: TokenSymbol, b: TokenSymbol) => {
    const pool = pools.find((x) => (x.a === a && x.b === b) || (x.a === b && x.b === a));
    const fwd = pool?.a === a;
    const rA = pool ? (fwd ? pool.reserveA : pool.reserveB) : 0n;
    const rB = pool ? (fwd ? pool.reserveB : pool.reserveA) : 0n;
    const onA = (v: string) => {
      setAmtA(v);
      const inA = parseAmount(v, tokenBySymbol(a).decimals);
      if (rA > 0n && rB > 0n && inA > 0n) setAmtB(fmt(inA * rB / rA, tokenBySymbol(b).decimals, 8).replace(/,/g, ''));
    };
    const onB = (v: string) => {
      setAmtB(v);
      const inB = parseAmount(v, tokenBySymbol(b).decimals);
      if (rA > 0n && rB > 0n && inB > 0n) setAmtA(fmt(inB * rA / rB, tokenBySymbol(a).decimals, 8).replace(/,/g, ''));
    };
    return (
    <>
      <Row><TokenBadge symbol={a} /><Text style={s.label}>{t.balance}: {fmt(app.balances[a] ?? 0n, tokenBySymbol(a).decimals)}</Text></Row>
      <Field value={amtA} onChangeText={onA} placeholder="0.0" keyboardType="decimal-pad" />
      <Row><TokenBadge symbol={b} /><Text style={s.label}>{t.balance}: {fmt(app.balances[b] ?? 0n, tokenBySymbol(b).decimals)}</Text></Row>
      <Field value={amtB} onChangeText={onB} placeholder="0.0" keyboardType="decimal-pad" />
    </>
    );
  };
  return (
    <Screen>
      <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 24 }}>
        <Title>✦ {t.pools}</Title>
        <TestnetBadge compact /><MainnetBanner /><ErrorText text={err ?? app.error} />
        {mode === 'list' && (
          <>
            <Card>
              <Title>🔥 {t.trendingPools}</Title>
              {trending.map((p, i) => (
                <View key={`tr-${p.a}/${p.b}`} style={{ gap: 2 }}>
                  <Text style={[s.value, { writingDirection: 'ltr' }]}>{i + 1}. {p.a}/{p.b}</Text>
                  <Text style={[s.label, { writingDirection: 'ltr' }]}>{t.tvl} {tvl(p)} · {t.volume24h} {volume24h(p)} · {t.apy} {apy()}</Text>
                </View>
              ))}
            </Card>
            {pools.length === 0 && <Card><Sub>{app.loading ? t.loading : t.noActivity}</Sub></Card>}
            {pools.map((p) => (
              <Card key={`${p.a}/${p.b}`}>
                <Row>
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <TokenIcon symbol={p.a} size={36} />
                    <View style={{ marginStart: -12 }}><TokenIcon symbol={p.b} size={36} /></View>
                    <Text style={{ color: colors.text, fontWeight: '900', fontSize: 17, marginStart: 10 }}>{p.a}/{p.b}</Text>
                  </View>
                  <View style={{
                    borderRadius: 999, paddingVertical: 4, paddingHorizontal: 10,
                    backgroundColor: 'rgba(245,196,81,0.12)', borderColor: 'rgba(245,196,81,0.45)', borderWidth: 1,
                  }}>
                    <Text style={{ color: colors.gold, fontSize: 11.5, fontWeight: '800' }}>Robinhood Chain</Text>
                  </View>
                </Row>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  {([
                    [t.tvl, tvl(p)],
                    [t.apy, apy()],
                    [t.volume24h, volume24h(p)],
                  ] as const).map(([k, v]) => (
                    <View key={k} style={{
                      flex: 1, minWidth: 0, backgroundColor: colors.surface, borderColor: colors.borderSoft, borderWidth: 1,
                      borderRadius: 16, padding: 12, gap: 2,
                    }}>
                      <Text style={{ color: colors.muted, fontSize: 11 }} numberOfLines={2}>{k}</Text>
                      <Text style={{ color: colors.text, fontWeight: '900', fontSize: 15, writingDirection: 'ltr' }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{v}</Text>
                    </View>
                  ))}
                </View>
                <Row><Text style={s.label}>{t.reserves}</Text>
                  <Text style={[s.value, { writingDirection: 'ltr', textAlign: 'right' }]}>{fmtCompact(p.reserveA, tokenBySymbol(p.a).decimals)} {p.a} · {fmtCompact(p.reserveB, tokenBySymbol(p.b).decimals)} {p.b}</Text></Row>
                <Row><Text style={s.label}>{t.yourLp}</Text>
                  <Text style={[s.value, { writingDirection: 'ltr' }]}>{p.lpMine > 0n ? `${fmt(p.lpMine, 18, 8)} LP · ${p.lpTotal > 0n ? (Number(p.lpMine * 1000000n / p.lpTotal) / 10000).toFixed(4) : '0'}%` : '—'}</Text></Row>
                <GoldButton label={t.addLiquidity} disabled={locked} onPress={() => { setSelected(p); setMode('add'); }} />
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <GhostButton grow label={t.poolDetail} onPress={() => { setSelected(p); setMode('add'); }} />
                  <GhostButton grow label={t.removeLiquidity} disabled={locked || p.lpMine === 0n} onPress={() => { setSelected(p); setMode('remove'); }} />
                </View>
              </Card>
            ))}
            {pools.length > 0 && (
              <Sub>{app.lang === 'ar'
                ? 'العائد السنوي لمزوّدي السيولة 0.00%: لا توجد رسوم مبادلة لصالح مزوّدي السيولة في عقود المسابح، ورسوم المنصة 2.5% تُحصَّل بـSOUL لصالح خزنة المشروع. القيمة المقفلة وحجم 24 ساعة مقوّمان بأسعار الاحتياطيات الحالية على السلسلة.'
                : 'LP annual yield is 0.00%: the pool contracts charge no swap fee to liquidity providers, and the 2.5% platform fee is collected in SOUL for the project treasury. TVL and 24h volume are valued at current on-chain reserve prices.'}</Sub>
            )}
            <Card>
              <Title>{t.recentTrades}</Title>
              {recentTrades.length === 0 ? <Sub>{t.noActivity}</Sub>
                : recentTrades.map((x) => (
                  <Row key={x.hash}><Text style={s.value}>{x.pair}</Text><Text style={s.label}>{x.hash.slice(0, 10)}…</Text></Row>))}
            </Card>
            <GoldButton label={t.createPool} disabled={locked} onPress={() => setMode('create')} />
            <GhostButton label={t.refresh} onPress={() => void app.refresh()} />
          </>
        )}
        {mode === 'add' && selected && (<>
          <PriceChart title={`${selected.a} → ${selected.b}`}
            series={syncSeries}
            currentLabel={`${selected.a}/${selected.b}`} source="onchain" />
          <Card>
            <Title>{t.addLiquidity}: {selected.a}/{selected.b}</Title>
            <Sub>{t.reserves}: {fmtCompact(selected.reserveA, tokenBySymbol(selected.a).decimals)} {selected.a} · {fmtCompact(selected.reserveB, tokenBySymbol(selected.b).decimals)} {selected.b}</Sub>
            <Sub>{t.tvl}: {tvl(selected)} · {t.apy}: {apy()} · {t.yourLp}: {fmt(selected.lpMine, 18)}</Sub>
            {amountForm(selected.a, selected.b)}
            <GoldButton busy={busy} disabled={locked || guestLive || liquidityState(selected.a, selected.b).empty || liquidityState(selected.a, selected.b).insufficient} label={guestLive ? t.createWallet : liquidityState(selected.a, selected.b).empty ? t.enterAmount : liquidityState(selected.a, selected.b).insufficient ? t.insufficient : t.addLiquidity} onPress={() => tx.confirm({ title: `${t.addLiquidity}: ${selected.a}/${selected.b}`, rows: [[selected.a, amtA || '0'], [selected.b, amtB || '0']], platformFeeSoul: null, networkFee: netFee, total: `${amtA || '0'} ${selected.a} + ${amtB || '0'} ${selected.b}`, action: () => app.doAdd(selected.a, selected.b, parseAmount(amtA, tokenBySymbol(selected.a).decimals), parseAmount(amtB, tokenBySymbol(selected.b).decimals)), after: () => setMode('list') })} />
            <GhostButton label={t.removeLiquidity} disabled={selected.lpMine === 0n} onPress={() => setMode('remove')} />
            <GhostButton label={t.back} onPress={() => setMode('list')} />
          </Card>
        </>)}
        {mode === 'remove' && selected && (
          <Card>
            <Title>{t.removeLiquidity}: {selected.a}/{selected.b}</Title>
            <Sub>{t.yourLp}: {fmt(selected.lpMine, 18)} LP</Sub>
            <View style={{ flexDirection: 'row', gap: 8 }}>{[25, 50, 75, 100].map((v) => <GhostButton grow key={v} label={pct === v ? `✓ ${v}%` : `${v}%`} onPress={() => setPct(v)} />)}</View>
            <Field value={String(pct)} onChangeText={(v) => setPct(Math.max(0, Math.min(100, Number(v) || 0)))} keyboardType="number-pad" placeholder={t.percent} />
            {selected.lpTotal > 0n && <Sub>≈ {fmt(selected.lpMine * BigInt(pct) / 100n * selected.reserveA / selected.lpTotal, tokenBySymbol(selected.a).decimals)} {selected.a} + {fmt(selected.lpMine * BigInt(pct) / 100n * selected.reserveB / selected.lpTotal, tokenBySymbol(selected.b).decimals)} {selected.b}</Sub>}
            <GoldButton busy={busy} disabled={locked || guestLive || pct === 0 || selected.lpMine === 0n || (app.balances.ETH ?? 0n) === 0n} label={guestLive ? t.createWallet : t.removeLiquidity} onPress={() => tx.confirm({ title: `${t.removeLiquidity}: ${selected.a}/${selected.b}`, rows: [[t.percent, `${pct}%`], [t.yourLp, `${fmt(selected.lpMine, 18)} LP`]], platformFeeSoul: null, networkFee: netFee, action: () => app.doRemove(selected.a, selected.b, pct), after: () => setMode('list') })} />
            <GhostButton label={t.back} onPress={() => setMode('list')} />
          </Card>
        )}
        {mode === 'create' && (
          <Card>
            <Title>{t.createPool}</Title>
            <Sub>{t.newPoolNote}</Sub>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}><TokenPicker value={newA} exclude={newB} onChange={setNewA} /><TokenPicker value={newB} exclude={newA} onChange={setNewB} /></View>
            {pools.some((p) => (p.a === newA && p.b === newB) || (p.a === newB && p.b === newA)) && <Sub>{t.exists}</Sub>}
            {amountForm(newA, newB)}
            <GoldButton busy={busy} disabled={locked || guestLive || liquidityState(newA, newB).empty || liquidityState(newA, newB).insufficient} label={guestLive ? t.createWallet : liquidityState(newA, newB).empty ? t.enterAmount : liquidityState(newA, newB).insufficient ? t.insufficient : t.createPool} onPress={() => tx.confirm({ title: `${t.createPool}: ${newA}/${newB}`, rows: [[newA, amtA || '0'], [newB, amtB || '0']], platformFeeSoul: null, networkFee: netFee, total: `${amtA || '0'} ${newA} + ${amtB || '0'} ${newB}`, action: () => app.doCreatePool(newA, newB, parseAmount(amtA, tokenBySymbol(newA).decimals), parseAmount(amtB, tokenBySymbol(newB).decimals)), after: () => setMode('list') })} />
            <GhostButton label={t.back} onPress={() => setMode('list')} />
          </Card>
        )}
      </ScrollView>
      {tx.element}
    </Screen>
  );
}
