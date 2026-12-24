import React, { useEffect, useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import Svg, { Line, Rect } from 'react-native-svg';
import { Field, GhostButton, Row, Sub, s } from './ui';
import { colors } from '../theme';
import {
  CANDLE_INTERVALS, fetchChanges24h, fetchMarketSnapshot,
  type CandleInterval, type MarketSnapshot,
} from '../futures/marketData';

export interface MarketCoin { symbol: string; name: string; price: number }
const fmt = (v: number) => v >= 100
  ? v.toLocaleString('en-US', { maximumFractionDigits: 2 })
  : v >= 1 ? v.toFixed(3) : v.toFixed(4);
const fmtQty = (v: number) => v >= 1000
  ? `${(v / 1000).toFixed(2)}K`
  : v.toLocaleString('en-US', { maximumFractionDigits: 3 });

/**
 * Binance-style futures market header (mobile): symbol with a small ▼
 * opening a searchable list of the listed markets, live candlesticks
 * (tap the candle button / price) and a live order book. Chart/book
 * are live public market reference data; execution stays at the
 * LuminaFutures contract price shown by the parent.
 */
export function FuturesMarket({ symbol, contractPrice, coins, ar, rtl, onSelect }: {
  symbol: string; contractPrice: number; coins: MarketCoin[];
  ar: boolean; rtl: boolean; onSelect: (symbol: string) => void;
}) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [chartOpen, setChartOpen] = useState(true);
  const [interval, setChartInterval] = useState<CandleInterval>('15m');
  const [snap, setSnap] = useState<MarketSnapshot | null>(null);
  const [changes, setChanges] = useState<Record<string, number>>({});

  useEffect(() => {
    let live = true;
    const load = () => {
      void fetchMarketSnapshot(symbol, interval).then((x) => { if (live && x) setSnap(x); });
    };
    setSnap(null); load();
    const id = setInterval(load, 5000);
    return () => { live = false; clearInterval(id); };
  }, [symbol, interval]);
  useEffect(() => {
    if (pickerOpen) {
      void fetchChanges24h(coins.map((c) => c.symbol)).then(setChanges);
    }
  }, [pickerOpen, coins]);

  const listed = useMemo(() => {
    const q = query.trim().toLowerCase();
    return coins.filter((c) => !q || c.symbol.toLowerCase().includes(q)
      || c.name.toLowerCase().includes(q));
  }, [coins, query]);
  const change = snap?.changePct24h ?? changes[symbol] ?? null;
  const maxQty = Math.max(1e-9,
    ...(snap?.bids.map((b) => b.qty) ?? []), ...(snap?.asks.map((a) => a.qty) ?? []));
  const dir = rtl ? 'row-reverse' : 'row';

  return (
    <View style={{ gap: 8, width: '100%', maxWidth: '100%' }}>
      <View style={{ flexDirection: dir, alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <Pressable onPress={() => { setQuery(''); setPickerOpen(true); }}
          accessibilityRole="button"
          accessibilityLabel={ar ? 'اختر عملة من العملات المدرجة' : 'Choose a listed market'}
          style={({ pressed }) => ({
            flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48,
            maxWidth: '100%', flexShrink: 1, paddingHorizontal: 12, paddingVertical: 8,
            borderRadius: 14, borderWidth: 1, borderColor: colors.border,
            backgroundColor: colors.bg2, opacity: pressed ? 0.82 : 1,
          })}>
          <Text style={{ color: colors.text, fontSize: 20, fontWeight: '900', flexShrink: 1 }}>
            {symbol}USDT
          </Text>
          <View style={{
            borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2,
            backgroundColor: 'rgba(46,189,133,0.16)',
          }}>
            <Text style={{ color: colors.success, fontSize: 12, fontWeight: '800' }}>Perp</Text>
          </View>
          <Text style={{ color: colors.gold, fontSize: 16, fontWeight: '900' }}>▾</Text>
        </Pressable>
        <Pressable onPress={() => setChartOpen((v) => !v)} accessibilityRole="button"
          accessibilityState={{ selected: chartOpen }}
          accessibilityLabel={ar ? 'الشموع الحية' : 'Live candles'}
          style={({ pressed }) => ({
            minHeight: 48, justifyContent: 'center', paddingHorizontal: 12,
            borderRadius: 14, borderWidth: 1,
            borderColor: chartOpen ? colors.gold : colors.border,
            backgroundColor: colors.bg2, opacity: pressed ? 0.82 : 1,
          })}>
          <Text style={{ color: colors.text, fontWeight: '800' }}>
            🕯 {ar ? 'الشموع' : 'Candles'}
          </Text>
        </Pressable>
        {change !== null && (
          <Text style={{
            color: change >= 0 ? colors.success : colors.danger,
            fontWeight: '900', writingDirection: 'ltr',
          }}>
            {change >= 0 ? '+' : ''}{change.toFixed(2)}%
          </Text>
        )}
      </View>
      <Sub>{ar
        ? 'سعر التنفيذ من عقد Sepolia؛ الشموع ودفتر الأوامر بيانات سوق حية مرجعية.'
        : 'Execution price from the Sepolia contract; candles and order book are live market reference data.'}</Sub>
      <Pressable onPress={() => setChartOpen((v) => !v)} accessibilityRole="button"
        accessibilityLabel={ar ? 'إظهار أو إخفاء الشموع الحية' : 'Toggle live candles'}
        style={({ pressed }) => ({
          padding: 12, borderRadius: 14, borderWidth: 1, borderColor: colors.border,
          backgroundColor: colors.bg2, opacity: pressed ? 0.82 : 1, gap: 2,
        })}>
        <Text style={{
          color: colors.text, fontSize: 26, fontWeight: '900', writingDirection: 'ltr',
          textAlign: rtl ? 'right' : 'left',
        }}>
          {contractPrice > 0 ? fmt(contractPrice) : '—'} USDT
        </Text>
        {!!snap && (
          <Text style={{ color: colors.muted, writingDirection: 'ltr', textAlign: rtl ? 'right' : 'left' }}>
            {ar ? 'السوق الحي' : 'Live market'}: {fmt(snap.lastPrice)} USDT
          </Text>
        )}
      </Pressable>

      {chartOpen && (
        <>
          <View style={{ flexDirection: dir, flexWrap: 'wrap', gap: 6 }}>
            {CANDLE_INTERVALS.map((iv) => (
              <Pressable key={iv} onPress={() => setChartInterval(iv)}
                accessibilityRole="button" accessibilityState={{ selected: interval === iv }}
                style={({ pressed }) => ({
                  minHeight: 44, justifyContent: 'center', paddingHorizontal: 12,
                  borderRadius: 999, borderWidth: 1.5,
                  borderColor: interval === iv ? colors.gold : colors.border,
                  backgroundColor: interval === iv ? 'rgba(245,196,81,0.16)' : colors.bg2,
                  opacity: pressed ? 0.82 : 1,
                })}>
                <Text style={{
                  color: interval === iv ? colors.gold : colors.text, fontWeight: '800',
                }}>{iv}</Text>
              </Pressable>
            ))}
          </View>
          {snap ? <CandleChart snap={snap} /> : (
            <Sub>{ar
              ? 'جارٍ تحميل الشموع الحية… إن تعذّر الاتصال بالسوق يبقى سعر العقد ظاهرًا.'
              : 'Loading live candles… if the market feed is unreachable the contract price stays shown.'}</Sub>
          )}
          {!!snap && (snap.bids.length > 0 || snap.asks.length > 0) && (
            <View style={{ gap: 2, width: '100%', maxWidth: '100%' }}
              accessibilityLabel={ar ? 'دفتر الأوامر' : 'Order book'}>
              <Row>
                <Text style={s.label}>{ar ? 'السعر (USDT)' : 'Price (USDT)'}</Text>
                <Text style={s.label}>{ar ? 'الكمية' : 'Amount'}</Text>
              </Row>
              {[...snap.asks].reverse().map((a, i) => (
                <BookRow key={`a${i}`} price={a.price} qty={a.qty}
                  maxQty={maxQty} ask />
              ))}
              <Text style={{
                color: colors.text, fontSize: 16, fontWeight: '900',
                writingDirection: 'ltr', paddingVertical: 4,
              }}>{fmt(snap.lastPrice)}</Text>
              {snap.bids.map((b, i) => (
                <BookRow key={`b${i}`} price={b.price} qty={b.qty}
                  maxQty={maxQty} ask={false} />
              ))}
            </View>
          )}
        </>
      )}

      <Modal visible={pickerOpen} transparent animationType="slide"
        onRequestClose={() => setPickerOpen(false)}>
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(10,4,24,0.72)' }}
          onPress={() => setPickerOpen(false)} />
        <View style={{
          backgroundColor: colors.bg2, borderTopColor: colors.goldDark, borderTopWidth: 1,
          borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, gap: 12,
          width: '100%', maxWidth: 560, alignSelf: 'center', maxHeight: '92%',
        }}>
          <Row>
            <Text style={{ color: colors.text, fontSize: 20, fontWeight: '900' }}>
              {ar ? 'العملات المدرجة' : 'Listed markets'}
            </Text>
            <Pressable onPress={() => setPickerOpen(false)} accessibilityRole="button"
              accessibilityLabel={ar ? 'إغلاق' : 'Close'}
              style={{ minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ color: colors.text, fontSize: 20, fontWeight: '900' }}>✕</Text>
            </Pressable>
          </Row>
          <Field value={query} onChangeText={setQuery} autoCapitalize="none" autoCorrect={false}
            placeholder={ar ? 'ابحث عن عملة…' : 'Search markets…'} />
          <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ gap: 6 }}
            keyboardShouldPersistTaps="handled">
            {listed.map((c) => {
              const ch = changes[c.symbol];
              return (
                <Pressable key={c.symbol}
                  onPress={() => { onSelect(c.symbol); setPickerOpen(false); }}
                  accessibilityRole="button" accessibilityState={{ selected: c.symbol === symbol }}
                  style={({ pressed }) => ({
                    flexDirection: dir, alignItems: 'center', gap: 12, minHeight: 56,
                    width: '100%', maxWidth: '100%', padding: 12, borderRadius: 14,
                    borderWidth: c.symbol === symbol ? 2 : 1,
                    borderColor: c.symbol === symbol ? colors.gold : colors.border,
                    backgroundColor: colors.card, opacity: pressed ? 0.82 : 1,
                  })}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={{ color: colors.text, fontWeight: '900', writingDirection: 'ltr', textAlign: rtl ? 'right' : 'left' }}>
                      {c.symbol}/USDT · Perp
                    </Text>
                    <Text style={{ color: colors.muted }}>{c.name}</Text>
                  </View>
                  <View style={{ alignItems: rtl ? 'flex-start' : 'flex-end' }}>
                    <Text style={{ color: colors.text, fontWeight: '800', writingDirection: 'ltr' }}>
                      {c.price > 0 ? fmt(c.price) : '—'}
                    </Text>
                    {ch !== undefined && (
                      <Text style={{
                        color: ch >= 0 ? colors.success : colors.danger,
                        fontWeight: '800', writingDirection: 'ltr',
                      }}>
                        {ch >= 0 ? '+' : ''}{ch.toFixed(2)}%
                      </Text>
                    )}
                  </View>
                </Pressable>
              );
            })}
            {listed.length === 0 && (
              <Sub>{ar ? 'لا توجد عملة مطابقة.' : 'No matching market.'}</Sub>
            )}
          </ScrollView>
          <GhostButton label={ar ? 'إغلاق' : 'Close'} onPress={() => setPickerOpen(false)} />
        </View>
      </Modal>
    </View>
  );
}

function BookRow({ price, qty, maxQty, ask }: {
  price: number; qty: number; maxQty: number; ask: boolean;
}) {
  return (
    <View style={{
      position: 'relative', flexDirection: 'row', justifyContent: 'space-between',
      gap: 12, paddingVertical: 3, paddingHorizontal: 8, overflow: 'hidden',
      width: '100%', maxWidth: '100%',
    }}>
      <View style={{
        position: 'absolute', top: 0, bottom: 0, right: 0,
        width: `${Math.min(100, (qty / maxQty) * 100)}%`,
        backgroundColor: ask ? 'rgba(246,70,93,0.14)' : 'rgba(46,189,133,0.14)',
      }} />
      <Text style={{
        color: ask ? colors.danger : colors.success, fontWeight: '700',
        writingDirection: 'ltr', flexShrink: 1, minWidth: 0,
      }}>{fmt(price)}</Text>
      <Text style={{
        color: colors.text, writingDirection: 'ltr', flexShrink: 1, minWidth: 0,
      }}>{fmtQty(qty)}</Text>
    </View>
  );
}

function CandleChart({ snap }: { snap: MarketSnapshot }) {
  const candles = snap.candles;
  const W = 640; const H = 240; const PAD = 8;
  const hi = Math.max(...candles.map((c) => c.h));
  const lo = Math.min(...candles.map((c) => c.l));
  const span = Math.max(hi - lo, hi * 1e-6);
  const y = (p: number) => PAD + ((hi - p) / span) * (H - PAD * 2);
  const step = (W - PAD * 2) / candles.length;
  const bodyW = Math.max(2, step * 0.62);
  return (
    <View style={{
      width: '100%', maxWidth: '100%', borderRadius: 14, borderWidth: 1,
      borderColor: colors.border, backgroundColor: 'rgba(10,4,24,0.45)', overflow: 'hidden',
    }}>
      <Svg width="100%" height={200} viewBox={`0 0 ${W} ${H}`}>
        {[0.25, 0.5, 0.75].map((f) => (
          <Line key={f} x1={PAD} x2={W - PAD} y1={H * f} y2={H * f}
            stroke="rgba(155,107,255,0.18)" strokeWidth={1} />
        ))}
        {candles.map((c, i) => {
          const x = PAD + i * step + step / 2;
          const color = c.c >= c.o ? '#2ebd85' : '#f6465d';
          const top = y(Math.max(c.o, c.c));
          const bottom = y(Math.min(c.o, c.c));
          return (
            <React.Fragment key={c.t}>
              <Line x1={x} x2={x} y1={y(c.h)} y2={y(c.l)} stroke={color} strokeWidth={1.4} />
              <Rect x={x - bodyW / 2} y={top} width={bodyW}
                height={Math.max(1.6, bottom - top)} fill={color} rx={1} />
            </React.Fragment>
          );
        })}
      </Svg>
    </View>
  );
}
