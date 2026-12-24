import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { FUTURES_COINS } from '../lib/futures';
import {
  CANDLE_INTERVALS, fetchChanges24h, fetchMarketSnapshot,
  type CandleInterval, type MarketSnapshot,
} from '../lib/marketData';

const fmt = (v: number, d: number) =>
  v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const GREEN = '#0ecb81'; const RED = '#f6465d';

/**
 * Binance USD-M futures screen layout (web):
 *   header: SYMBOLUSDT Perp ▾ + 24h change (tap ▾ = listed markets)
 *   candlestick chart ALWAYS visible directly under the header, for
 *   every coin (no candle button): live up/down candles, interval
 *   tabs, MA(7)/MA(25)/MA(99), price/time axes, volume, last tag.
 *   split under the chart: address book (localStorage) | order form
 *   positions (passed in) under the split, like Binance's tabs.
 * The chart is live public market reference data; execution stays
 * at the LuminaFutures contract price, labeled in the header.
 * There is no order book on this screen.
 */
export function FuturesMarket({ symbol, contractPrice, prices, ar, onSelect, children, positions }: {
  symbol: string; contractPrice: number;
  prices: Record<string, number>; ar: boolean;
  onSelect: (symbol: string) => void;
  /** Order form (Buy/Sell, leverage, margin, TP/SL, open button). */
  children?: ReactNode;
  /** Positions tab content, rendered under the address-book/form split. */
  positions?: ReactNode;
}) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [interval, setChartInterval] = useState<CandleInterval>('15m');
  const [snap, setSnap] = useState<MarketSnapshot | null>(null);
  const [changes, setChanges] = useState<Record<string, number>>({});
  const coin = FUTURES_COINS.find((c) => c.symbol === symbol) ?? FUTURES_COINS[0]!;

  useEffect(() => {
    let live = true;
    const load = () => {
      void fetchMarketSnapshot(symbol, interval).then((s) => { if (live && s) setSnap(s); });
    };
    setSnap(null); load();
    const id = setInterval(load, 5000);
    return () => { live = false; clearInterval(id); };
  }, [symbol, interval]);
  useEffect(() => {
    if (pickerOpen) void fetchChanges24h(FUTURES_COINS.map((c) => c.symbol)).then(setChanges);
  }, [pickerOpen]);

  const listed = useMemo(() => {
    const q = query.trim().toLowerCase();
    return FUTURES_COINS.filter((c) => !q
      || c.symbol.toLowerCase().includes(q)
      || c.nameEn.toLowerCase().includes(q) || c.nameAr.includes(q));
  }, [query]);
  const change = snap?.changePct24h ?? changes[symbol] ?? null;

  return (
    <div className="futures-market bn">
      {/* ---- header: symbol + Perp + caret, 24h change under it ---- */}
      <div className="bn-head">
        <button type="button" className="bn-symbol" aria-haspopup="dialog"
          aria-label={ar ? 'اختر عملة من العملات المدرجة' : 'Choose a listed market'}
          onClick={() => { setQuery(''); setPickerOpen(true); }}>
          <span className="bn-caret" aria-hidden="true">▾</span>
          <span className="bn-perp">Perp</span>
          <b dir="ltr">{symbol}USDT</b>
        </button>
        <span className="grow" />
        <span className="bn-exec small muted">
          {ar ? 'سعر التنفيذ (عقد Robinhood Chain)' : 'Execution price (Robinhood Chain contract)'}{' '}
          <b className="num" dir="ltr">{fmt(contractPrice, coin.decimals)} USDT</b>
        </span>
      </div>
      {/* ---- current price, big, like Binance: live market price with
           the 24h change beside it; execution price stays in header ---- */}
      <div className="bn-price-now">
        <span className="bn-price-label">{ar ? 'السعر الآن' : 'Price now'}</span>
        <b className="bn-price-value num" dir="ltr"
          style={{ color: change === null || change >= 0 ? GREEN : RED }}>
          {fmt(snap?.lastPrice ?? contractPrice, coin.decimals)}
        </b>
        <span className="bn-price-unit num" dir="ltr">USDT</span>
        {change !== null && (
          <span className="bn-change num" dir="ltr"
            style={{ color: change >= 0 ? GREEN : RED }}>
            {change >= 0 ? '+' : ''}{change.toFixed(2)}%
            <span className="bn-change-24h"> 24h</span>
          </span>
        )}
      </div>

      {/* ---- candlesticks FIRST: always visible under the header ---- */}
      <section className="bn-chart" aria-label={ar ? 'الرسم البياني' : 'Chart'}>
        <div className="bn-chart-head">
          <b dir="ltr">{symbol}USDT</b>
          <span className="bn-perp">Perp</span>
          <span>{ar ? 'الرسم البياني · الشموع' : 'Chart · Candles'}</span>
          <span className="grow" />
          <span className="xs muted">{ar
            ? 'شموع السوق الحية؛ التنفيذ بسعر عقد Robinhood Chain'
            : 'Live market candles; execution at the Robinhood Chain contract price'}</span>
        </div>
        <div className="bn-intervals" role="group"
          aria-label={ar ? 'إطار الشموع' : 'Candle interval'}>
          {CANDLE_INTERVALS.map((iv) => (
            <button key={iv} type="button"
              className={`bn-iv${interval === iv ? ' active' : ''}`}
              aria-pressed={interval === iv} onClick={() => setChartInterval(iv)}>
              {iv}
            </button>
          ))}
        </div>
        {snap
          ? <CandleChart snap={snap} decimals={coin.decimals} />
          : <p className="small muted">{ar
            ? 'جارٍ تحميل الشموع الحية… إن تعذّر الاتصال بالسوق يبقى سعر العقد ظاهرًا أعلى.'
            : 'Loading live candles… if the market feed is unreachable the contract price stays shown above.'}</p>}
      </section>

      {/* ---- split: address book | order form ---- */}
      <div className="bn-top">
        <AddressBook ar={ar} />
        <div className="bn-form">{children}</div>
      </div>

      {/* ---- positions, Binance tabs style ---- */}
      {positions}

      {pickerOpen && (
        <div className="modal-back" role="dialog" aria-modal="true"
          aria-label={ar ? 'العملات المدرجة' : 'Listed markets'}
          onClick={() => setPickerOpen(false)}>
          <div className="modal futures-picker" onClick={(e) => e.stopPropagation()}>
            <div className="row" style={{ gap: 8 }}>
              <h3 style={{ margin: 0 }}>{ar ? 'العملات المدرجة' : 'Listed markets'}</h3>
              <span className="grow" />
              <button type="button" className="btn sm" aria-label={ar ? 'إغلاق' : 'Close'}
                onClick={() => setPickerOpen(false)}>✕</button>
            </div>
            <input className="input" autoFocus value={query}
              placeholder={ar ? 'ابحث عن عملة…' : 'Search markets…'}
              aria-label={ar ? 'بحث العملات المدرجة' : 'Search listed markets'}
              onChange={(e) => setQuery(e.target.value)} />
            <div className="futures-picker-list">
              {listed.map((c) => {
                const ch = changes[c.symbol];
                return (
                  <button key={c.symbol} type="button"
                    className={`futures-picker-row${c.symbol === symbol ? ' active' : ''}`}
                    aria-pressed={c.symbol === symbol}
                    onClick={() => { onSelect(c.symbol); setPickerOpen(false); }}>
                    <span className="grow" style={{ textAlign: 'start' }}>
                      <b dir="ltr">{c.symbol}/USDT</b>{' '}
                      <span className="badge live">Perp</span>
                      <br /><span className="small muted">{ar ? c.nameAr : c.nameEn}</span>
                    </span>
                    <span style={{ textAlign: 'end' }}>
                      <b className="num" dir="ltr">
                        {fmt(prices[c.symbol] ?? c.refPrice, c.decimals)}</b>
                      {ch !== undefined && (
                        <><br /><span className="small num" dir="ltr"
                          style={{ color: ch >= 0 ? GREEN : RED }}>
                          {ch >= 0 ? '+' : ''}{ch.toFixed(2)}%</span></>
                      )}
                    </span>
                  </button>
                );
              })}
              {listed.length === 0 && (
                <p className="small muted">{ar ? 'لا توجد عملة مطابقة.' : 'No matching market.'}</p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------------- Address book (replaces the old order book) ----------------
 * Saved contacts (name + wallet address or UID) in localStorage only —
 * never sent anywhere. Tap an entry to copy it; add/delete inline. */
interface AddressEntry { id: string; name: string; value: string }
const ADDRESS_BOOK_KEY = 'lsaix.addressBook.v1';
const isAddressOrUid = (v: string): boolean =>
  /^0x[0-9a-fA-F]{40}$/.test(v) || /^\d{10}$/.test(v);
function loadAddressBook(): AddressEntry[] {
  try {
    const raw = JSON.parse(localStorage.getItem(ADDRESS_BOOK_KEY) ?? '[]') as unknown;
    if (!Array.isArray(raw)) return [];
    return raw.filter((x): x is AddressEntry => !!x && typeof x === 'object'
      && typeof (x as AddressEntry).name === 'string'
      && typeof (x as AddressEntry).value === 'string'
      && isAddressOrUid((x as AddressEntry).value.trim()))
      .map((x) => ({ id: String(x.id ?? x.value), name: x.name.slice(0, 40), value: x.value.trim() }))
      .slice(0, 100);
  } catch { return []; }
}
function AddressBook({ ar }: { ar: boolean }) {
  const [entries, setEntries] = useState<AddressEntry[]>(loadAddressBook);
  const [name, setName] = useState('');
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const [copiedId, setCopiedId] = useState('');
  const save = (next: AddressEntry[]) => {
    setEntries(next);
    try { localStorage.setItem(ADDRESS_BOOK_KEY, JSON.stringify(next)); } catch { /* ignore */ }
  };
  const add = () => {
    const n = name.trim().slice(0, 40);
    const v = value.trim();
    if (!n) { setError(ar ? 'اكتب اسمًا أولًا.' : 'Enter a name first.'); return; }
    if (!isAddressOrUid(v)) {
      setError(ar
        ? 'القيمة يجب أن تكون عنوان محفظة (0x…) أو UID من 10 أرقام.'
        : 'Value must be a wallet address (0x…) or a 10-digit UID.');
      return;
    }
    if (entries.some((e) => e.value.toLowerCase() === v.toLowerCase())) {
      setError(ar ? 'هذا العنوان/الـUID محفوظ بالفعل.' : 'That address/UID is already saved.');
      return;
    }
    save([{ id: `${Date.now()}-${Math.random()}`, name: n, value: v }, ...entries].slice(0, 100));
    setName(''); setValue(''); setError('');
  };
  const copy = (e: AddressEntry) => {
    void navigator.clipboard?.writeText(e.value).catch(() => undefined);
    setCopiedId(e.id);
    setTimeout(() => setCopiedId((cur) => (cur === e.id ? '' : cur)), 1600);
  };
  return (
    <div className="bn-addr" aria-label={ar ? 'دفتر العناوين' : 'Address book'}>
      <div className="bn-addr-head">
        <b>{ar ? 'دفتر العناوين' : 'Address book'}</b>
        <span className="xs muted">{ar ? 'دوس على أي عنوان لنسخه' : 'Tap an entry to copy it'}</span>
      </div>
      {entries.length === 0 ? (
        <p className="small muted">{ar
          ? 'لا توجد عناوين محفوظة بعد. أضف اسمًا وعنوان محفظة أو UID.'
          : 'No saved addresses yet. Add a name plus a wallet address or UID.'}</p>
      ) : (
        <div className="bn-addr-list">
          {entries.map((e) => (
            <div key={e.id} className="bn-addr-row">
              <button type="button" className="bn-addr-copy"
                aria-label={ar ? `نسخ ${e.name}` : `Copy ${e.name}`}
                onClick={() => copy(e)}>
                <span className="bn-addr-name">{e.name}</span>
                <span className="bn-addr-value mono num" dir="ltr">
                  {copiedId === e.id ? (ar ? 'تم النسخ ✓' : 'Copied ✓') : e.value}
                </span>
              </button>
              <button type="button" className="bn-addr-del"
                aria-label={ar ? `حذف ${e.name}` : `Delete ${e.name}`}
                onClick={() => save(entries.filter((x) => x.id !== e.id))}>✕</button>
            </div>
          ))}
        </div>
      )}
      <div className="bn-addr-form">
        <input className="input" value={name} maxLength={40}
          placeholder={ar ? 'الاسم' : 'Name'}
          aria-label={ar ? 'اسم جهة الاتصال' : 'Contact name'}
          onChange={(e) => setName(e.target.value)} />
        <input className="input mono" dir="ltr" value={value} maxLength={42}
          placeholder={ar ? 'عنوان 0x… أو UID' : '0x… address or UID'}
          aria-label={ar ? 'عنوان المحفظة أو UID' : 'Wallet address or UID'}
          onChange={(e) => setValue(e.target.value)} />
        {error && <p className="small danger" role="alert">{error}</p>}
        <button type="button" className="btn sm primary block" onClick={add}>
          {ar ? 'إضافة إلى دفتر العناوين' : 'Add to address book'}</button>
      </div>
    </div>
  );
}

const ma = (closes: number[], period: number): (number | null)[] =>
  closes.map((_, i) => (i + 1 < period ? null
    : closes.slice(i + 1 - period, i + 1).reduce((a, b) => a + b, 0) / period));

function CandleChart({ snap, decimals }: { snap: MarketSnapshot; decimals: number }) {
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
    <>
      <div className="bn-ma-legend num" dir="ltr">
        {mas.map((m) => {
          const v = m.values[m.values.length - 1];
          return (
            <span key={m.period} style={{ color: m.color }}>
              MA({m.period}): {v ? fmt(v, decimals) : '—'}
            </span>
          );
        })}
      </div>
      <svg className="futures-chart bn-svg" viewBox={`0 0 ${W} ${H}`} role="img"
        aria-label={`Candlestick chart, last ${fmt(snap.lastPrice, decimals)} USDT`}>
        {[0, 0.25, 0.5, 0.75, 1].map((f) => {
          const p = hi - span * f;
          return (
            <g key={f}>
              <line x1={0} x2={plotW} y1={y(p)} y2={y(p)}
                stroke="rgba(132,142,156,.16)" strokeWidth="1" />
              <text x={W - 4} y={y(p) + 4} textAnchor="end"
                fill="#848e9c" fontSize="12">{fmt(p, decimals)}</text>
            </g>
          );
        })}
        {shown.map((c, i) => {
          const x = i * step + step / 2;
          const color = c.c >= c.o ? GREEN : RED;
          const top = y(Math.max(c.o, c.c)); const bottom = y(Math.min(c.o, c.c));
          const vh = (c.v / maxVol) * (VOL - 6);
          return (
            <g key={c.t}>
              <line x1={x} x2={x} y1={y(c.h)} y2={y(c.l)} stroke={color} strokeWidth="1.3" />
              <rect x={x - bodyW / 2} y={top} width={bodyW}
                height={Math.max(1.6, bottom - top)} fill={color} rx="1" />
              <rect x={x - bodyW / 2} y={H - TIME - vh} width={bodyW} height={vh}
                fill={color} opacity="0.45" />
            </g>
          );
        })}
        {mas.map((m) => {
          const pts = shown.map((_, i) => {
            const v = m.values[offset + i];
            return v ? `${i * step + step / 2},${y(v)}` : null;
          }).filter(Boolean).join(' ');
          return pts
            ? <polyline key={m.period} points={pts} fill="none"
              stroke={m.color} strokeWidth="1.4" /> : null;
        })}
        <line x1={0} x2={plotW} y1={y(last.c)} y2={y(last.c)}
          stroke={lastUp ? GREEN : RED} strokeWidth="1" strokeDasharray="4 4" />
        <rect x={plotW + 2} y={y(last.c) - 10} width={AXIS - 4} height={20} rx={3}
          fill={lastUp ? GREEN : RED} />
        <text x={W - 4} y={y(last.c) + 4} textAnchor="end"
          fill="#fff" fontSize="12" fontWeight="700">{fmt(last.c, decimals)}</text>
        {[0, 0.33, 0.66, 0.99].map((f) => {
          const i = Math.min(shown.length - 1, Math.floor(f * shown.length));
          return (
            <text key={f} x={Math.min(plotW - 4, i * step)} y={H - 6}
              textAnchor={f > 0.9 ? 'end' : 'start'} fill="#848e9c" fontSize="11">
              {timeLabel(shown[i]!.t)}
            </text>
          );
        })}
      </svg>
    </>
  );
}
