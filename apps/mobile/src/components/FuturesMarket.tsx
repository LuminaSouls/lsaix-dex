import React, { useEffect, useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Clipboard from 'expo-clipboard';
import Svg, { Line, Polyline, Rect, Text as SvgText } from 'react-native-svg';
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
const GREEN = '#0ecb81'; const RED = '#f6465d'; const PANEL = '#0b0e11';
const LINE = '#1e2329'; const MUTED = '#848e9c'; const TEXT = '#eaecef';

/**
 * Futures screen layout (mobile):
 *   header: SYMBOLUSDT Perp ▾ + 24h change (tap ▾ = listed markets)
 *   candlestick chart DIRECTLY under the header, always visible for
 *   every coin (live up/down candles, interval tabs, MA(7)/MA(25)/
 *   MA(99), price axis, time axis, volume, last-price tag)
 *   split under the chart: saved address book | order form
 *   positions (passed in) under the split
 * There is NO live order book. Candles are live public market
 * reference data; execution stays at the LuminaFutures contract
 * price, labeled in the header.
 */
export function FuturesMarket({ symbol, contractPrice, coins, ar, rtl, onSelect, children, positions }: {
  symbol: string; contractPrice: number; coins: MarketCoin[];
  ar: boolean; rtl: boolean; onSelect: (symbol: string) => void;
  children?: React.ReactNode;
  positions?: React.ReactNode;
}) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [query, setQuery] = useState('');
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
  const dir = rtl ? 'row-reverse' : 'row';

  return (
    <View style={{
      gap: 8, width: '100%', maxWidth: '100%', backgroundColor: PANEL,
      borderRadius: 16, borderWidth: 1, borderColor: LINE, padding: 12,
    }}>
      {/* header */}
      <View style={{ flexDirection: dir, alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <Pressable onPress={() => { setQuery(''); setPickerOpen(true); }}
          accessibilityRole="button"
          accessibilityLabel={ar ? 'اختر عملة من العملات المدرجة' : 'Choose a listed market'}
          style={({ pressed }) => ({
            flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48,
            maxWidth: '100%', flexShrink: 1, paddingVertical: 6,
            opacity: pressed ? 0.82 : 1,
          })}>
          <Text style={{ color: MUTED, fontSize: 15, fontWeight: '900' }}>▾</Text>
          <View style={{ borderRadius: 4, paddingHorizontal: 6, paddingVertical: 2, backgroundColor: '#2b3139' }}>
            <Text style={{ color: TEXT, fontSize: 12, fontWeight: '800' }}>Perp</Text>
          </View>
          <Text style={{ color: TEXT, fontSize: 20, fontWeight: '900', flexShrink: 1, writingDirection: 'ltr' }}>
            {symbol}USDT
          </Text>
        </Pressable>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{
            color: MUTED, fontSize: 12, writingDirection: 'ltr',
            textAlign: rtl ? 'left' : 'right',
          }}>
            {ar ? 'تنفيذ Robinhood Chain' : 'Robinhood exec.'}: {contractPrice > 0 ? fmt(contractPrice) : '—'}
          </Text>
        </View>
      </View>
      {/* current price, big, like Binance: live market price + 24h change */}
      <View style={{
        flexDirection: dir, alignItems: 'baseline', gap: 8, flexWrap: 'wrap',
        marginTop: -4, minWidth: 0,
      }}>
        <Text style={{ color: MUTED, fontSize: 13, fontWeight: '700' }}>
          {ar ? 'السعر الآن' : 'Price now'}
        </Text>
        <Text style={{
          color: change === null || change >= 0 ? GREEN : RED,
          fontSize: 30, fontWeight: '900', writingDirection: 'ltr', flexShrink: 1,
        }}>
          {fmt(snap?.lastPrice ?? contractPrice)}
        </Text>
        <Text style={{ color: MUTED, fontSize: 13, fontWeight: '700', writingDirection: 'ltr' }}>
          USDT
        </Text>
        {change !== null && (
          <Text style={{
            color: change >= 0 ? GREEN : RED, fontWeight: '800', fontSize: 14,
            writingDirection: 'ltr',
          }}>
            {change >= 0 ? '+' : ''}{change.toFixed(2)}%
            <Text style={{ color: MUTED, fontSize: 12 }}> 24h</Text>
          </Text>
        )}
      </View>

      {/* candlesticks: directly under the header, always visible, moving with the market */}
      <View style={{ borderTopWidth: 1, borderTopColor: LINE, paddingTop: 12, gap: 8 }}
        accessibilityLabel={ar ? 'الرسم البياني' : 'Chart'}>
        <View style={{ flexDirection: dir, alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <Text style={{ color: TEXT, fontWeight: '900', writingDirection: 'ltr' }}>
            {symbol}USDT</Text>
          <View style={{ borderRadius: 4, paddingHorizontal: 6, paddingVertical: 2, backgroundColor: '#2b3139' }}>
            <Text style={{ color: TEXT, fontSize: 12, fontWeight: '800' }}>Perp</Text>
          </View>
          <Text style={{ color: TEXT, fontWeight: '800' }}>
            {ar ? 'الرسم البياني · الشموع' : 'Chart · Candles'}</Text>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 4, flexDirection: 'row' }}>
          {CANDLE_INTERVALS.map((iv) => (
            <Pressable key={iv} onPress={() => setChartInterval(iv)}
              accessibilityRole="button" accessibilityState={{ selected: interval === iv }}
              style={({ pressed }) => ({
                minHeight: 40, justifyContent: 'center', paddingHorizontal: 12,
                borderRadius: 6, backgroundColor: interval === iv ? LINE : 'transparent',
                opacity: pressed ? 0.82 : 1,
              })}>
              <Text style={{
                color: interval === iv ? TEXT : MUTED, fontWeight: '800',
              }}>{iv}</Text>
            </Pressable>
          ))}
        </ScrollView>
        {snap ? <CandleChart snap={snap} /> : (
          <Text style={{ color: MUTED, fontSize: 13 }}>
            {ar
              ? 'جارٍ تحميل الشموع الحية… إن تعذّر الاتصال بالسوق يبقى سعر العقد ظاهرًا أعلى.'
              : 'Loading live candles… if the market feed is unreachable the contract price stays shown above.'}
          </Text>
        )}
        <Text style={{ color: MUTED, fontSize: 11 }}>
          {ar
            ? 'شموع السوق الحية مرجعية؛ التنفيذ بسعر عقد Robinhood Chain.'
            : 'Live market candles are reference data; execution uses the Robinhood Chain contract price.'}
        </Text>
      </View>

      {/* split under the chart: saved address book | order form */}
      <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start', width: '100%' }}>
        <View style={{ flex: 40, minWidth: 0 }}>
          <AddressBook ar={ar} rtl={rtl} />
        </View>
        <View style={{ flex: 60, minWidth: 0, gap: 10 }}>{children}</View>
      </View>

      {/* positions */}
      {positions}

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
                        color: ch >= 0 ? GREEN : RED,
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

interface AddressEntry { name: string; value: string }
const ADDRESS_BOOK_KEY = 'lsaix.addressBook.v1';
const isValidEntryValue = (v: string): boolean =>
  /^0x[0-9a-fA-F]{40}$/.test(v) || /^\d{10}$/.test(v);

/**
 * Saved address book (replaces the old live order book): name +
 * wallet address or 10-digit UID, stored ONLY on this device
 * (AsyncStorage). Add / copy / delete; no market data at all.
 */
function AddressBook({ ar, rtl }: { ar: boolean; rtl: boolean }) {
  const [entries, setEntries] = useState<AddressEntry[]>([]);
  const [name, setName] = useState('');
  const [value, setValue] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    AsyncStorage.getItem(ADDRESS_BOOK_KEY).then((raw) => {
      if (!live || !raw) return;
      try {
        const list = (JSON.parse(raw) as AddressEntry[]).filter((e) =>
          e && typeof e.name === 'string' && typeof e.value === 'string'
          && isValidEntryValue(e.value.trim())).slice(0, 100);
        setEntries(list);
      } catch { /* corrupted local copy: start empty */ }
    }).catch(() => undefined);
    return () => { live = false; };
  }, []);
  const persist = (next: AddressEntry[]) => {
    setEntries(next);
    void AsyncStorage.setItem(ADDRESS_BOOK_KEY, JSON.stringify(next));
  };
  const add = () => {
    const n = name.trim().slice(0, 40);
    const v = value.trim();
    if (!n || !isValidEntryValue(v)) {
      setErr(ar
        ? 'اكتب اسمًا وعنوان محفظة صحيحًا أو UID من 10 أرقام.'
        : 'Enter a name and a valid wallet address or 10-digit UID.');
      return;
    }
    if (entries.some((e) => e.value.toLowerCase() === v.toLowerCase())) {
      setErr(ar ? 'هذا العنوان/الـUID محفوظ بالفعل.' : 'That address/UID is already saved.');
      return;
    }
    setErr(null); setName(''); setValue('');
    persist([...entries, { name: n, value: v }]);
  };
  const smallBtn = (label: string, onPress: () => void, danger = false) => (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label}
      style={({ pressed }) => ({
        minHeight: 44, justifyContent: 'center', paddingHorizontal: 10,
        borderRadius: 8, borderWidth: 1, borderColor: LINE, backgroundColor: '#1e2329',
        opacity: pressed ? 0.82 : 1,
      })}>
      <Text style={{ color: danger ? RED : TEXT, fontSize: 12, fontWeight: '800' }}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={{ gap: 8, minWidth: 0 }}
      accessibilityLabel={ar ? 'دفتر العناوين' : 'Address book'}>
      <Text style={{ color: TEXT, fontWeight: '900', fontSize: 14, textAlign: rtl ? 'right' : 'left' }}>
        {ar ? 'دفتر العناوين' : 'Address book'}
      </Text>
      <Text style={{ color: MUTED, fontSize: 11, textAlign: rtl ? 'right' : 'left' }}>
        {ar ? 'محفوظ على هذا الجهاز فقط.' : 'Saved on this device only.'}
      </Text>
      <Field value={name} onChangeText={setName} maxLength={40}
        placeholder={ar ? 'الاسم' : 'Name'} />
      <Field value={value} onChangeText={setValue} autoCapitalize="none" autoCorrect={false}
        placeholder={ar ? 'العنوان أو UID' : 'Address or UID'} />
      {!!err && <Text style={{ color: RED, fontSize: 12 }}>{err}</Text>}
      {smallBtn(ar ? 'إضافة' : 'Add', add)}
      {entries.length === 0 && (
        <Text style={{ color: MUTED, fontSize: 12 }}>
          {ar ? 'لا عناوين محفوظة بعد.' : 'No saved addresses yet.'}
        </Text>
      )}
      {entries.map((e) => (
        <View key={e.value.toLowerCase()} style={{
          gap: 4, borderWidth: 1, borderColor: LINE, borderRadius: 10, padding: 8, minWidth: 0,
        }}>
          <Text style={{ color: TEXT, fontWeight: '800', fontSize: 13 }} numberOfLines={1}>
            {e.name}
          </Text>
          <Text selectable style={{
            color: MUTED, fontSize: 11, writingDirection: 'ltr',
          }} numberOfLines={1}>
            {/^\d{10}$/.test(e.value) ? `UID ${e.value}` : e.value}
          </Text>
          <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
            {smallBtn(copied === e.value
              ? (ar ? 'تم النسخ ✓' : 'Copied ✓')
              : (ar ? 'نسخ' : 'Copy'), () => {
              void Clipboard.setStringAsync(e.value).then(() => setCopied(e.value));
            })}
            {smallBtn(ar ? 'حذف' : 'Delete',
              () => persist(entries.filter((x) => x.value !== e.value)), true)}
          </View>
        </View>
      ))}
    </View>
  );
}

const ma = (closes: number[], period: number): (number | null)[] =>
  closes.map((_, i) => (i + 1 < period ? null
    : closes.slice(i + 1 - period, i + 1).reduce((a, b) => a + b, 0) / period));

function CandleChart({ snap }: { snap: MarketSnapshot }) {
  const all = snap.candles;
  const shown = all.slice(-60);
  const offset = all.length - shown.length;
  const closes = all.map((c) => c.c);
  const mas = [
    { period: 7, color: '#f0b90b', values: ma(closes, 7) },
    { period: 25, color: '#e91e9c', values: ma(closes, 25) },
    { period: 99, color: '#9b6bff', values: ma(closes, 99) },
  ];
  const W = 720; const H = 340; const AXIS = 64; const TIME = 22; const VOL = 44;
  const plotW = W - AXIS; const plotH = H - TIME - VOL;
  const hi = Math.max(...shown.map((c) => c.h));
  const lo = Math.min(...shown.map((c) => c.l));
  const span = Math.max(hi - lo, hi * 1e-6);
  const pad = span * 0.08;
  const y = (p: number) => 8 + ((hi + pad - p) / (span + pad * 2)) * (plotH - 16);
  const step = plotW / shown.length;
  const bodyW = Math.max(2, step * 0.62);
  const maxVol = Math.max(1e-9, ...shown.map((c) => c.v));
  const last = shown[shown.length - 1]!;
  const lastUp = last.c >= last.o;
  const timeLabel = (t: number) => {
    const d = new Date(t);
    return `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${
      String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };
  return (
    <View style={{ width: '100%', maxWidth: '100%', gap: 4 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
        {mas.map((m) => {
          const v = m.values[m.values.length - 1];
          return (
            <Text key={m.period} style={{ color: m.color, fontSize: 11, writingDirection: 'ltr' }}>
              MA({m.period}): {v ? fmt(v) : '—'}
            </Text>
          );
        })}
      </View>
      <Svg width="100%" height={260} viewBox={`0 0 ${W} ${H}`}>
        {[0, 0.25, 0.5, 0.75, 1].map((f) => {
          const p = hi - span * f;
          return (
            <React.Fragment key={f}>
              <Line x1={0} x2={plotW} y1={y(p)} y2={y(p)}
                stroke="rgba(132,142,156,0.16)" strokeWidth={1} />
              <SvgText x={W - 4} y={y(p) + 4} textAnchor="end"
                fill={MUTED} fontSize={12}>{fmt(p)}</SvgText>
            </React.Fragment>
          );
        })}
        {shown.map((c, i) => {
          const x = i * step + step / 2;
          const color = c.c >= c.o ? GREEN : RED;
          const top = y(Math.max(c.o, c.c));
          const bottom = y(Math.min(c.o, c.c));
          const vh = (c.v / maxVol) * (VOL - 6);
          return (
            <React.Fragment key={c.t}>
              <Line x1={x} x2={x} y1={y(c.h)} y2={y(c.l)} stroke={color} strokeWidth={1.3} />
              <Rect x={x - bodyW / 2} y={top} width={bodyW}
                height={Math.max(1.6, bottom - top)} fill={color} rx={1} />
              <Rect x={x - bodyW / 2} y={H - TIME - vh} width={bodyW} height={vh}
                fill={color} opacity={0.45} />
            </React.Fragment>
          );
        })}
        {mas.map((m) => {
          const pts = shown.map((_, i) => {
            const v = m.values[offset + i];
            return v ? `${i * step + step / 2},${y(v)}` : null;
          }).filter(Boolean).join(' ');
          return pts
            ? <Polyline key={m.period} points={pts} fill="none"
              stroke={m.color} strokeWidth={1.4} /> : null;
        })}
        <Line x1={0} x2={plotW} y1={y(last.c)} y2={y(last.c)}
          stroke={lastUp ? GREEN : RED} strokeWidth={1} strokeDasharray="4 4" />
        <Rect x={plotW + 2} y={y(last.c) - 10} width={AXIS - 4} height={20} rx={3}
          fill={lastUp ? GREEN : RED} />
        <SvgText x={W - 4} y={y(last.c) + 4} textAnchor="end"
          fill="#fff" fontSize={12} fontWeight="700">{fmt(last.c)}</SvgText>
        {[0, 0.33, 0.66, 0.99].map((f) => {
          const i = Math.min(shown.length - 1, Math.floor(f * shown.length));
          return (
            <SvgText key={f} x={Math.min(plotW - 4, i * step)} y={H - 6}
              textAnchor={f > 0.9 ? 'end' : 'start'} fill={MUTED} fontSize={11}>
              {timeLabel(shown[i]!.t)}
            </SvgText>
          );
        })}
      </Svg>
    </View>
  );
}
