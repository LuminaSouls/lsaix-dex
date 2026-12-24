import { useEffect, useMemo, useState } from 'react';
import { FUTURES_COINS } from '../lib/futures';
import {
  CANDLE_INTERVALS, fetchChanges24h, fetchMarketSnapshot,
  type CandleInterval, type MarketSnapshot,
} from '../lib/marketData';

const fmt = (v: number, d: number) =>
  v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const fmtQty = (v: number) =>
  v >= 1000 ? `${(v / 1000).toFixed(2)}K` : v.toLocaleString('en-US', { maximumFractionDigits: 3 });

/**
 * Binance-style futures market header: symbol with a small ▼ that
 * opens a searchable list of the 20 listed markets, a live candlestick
 * chart (tap the candle button / price to show-hide) and a live order
 * book. Chart/book data is live public market reference data; the
 * execution price stays the LuminaFutures contract price, labeled
 * separately by the parent.
 */
export function FuturesMarket({ symbol, contractPrice, prices, ar, onSelect }: {
  symbol: string; contractPrice: number;
  prices: Record<string, number>; ar: boolean;
  onSelect: (symbol: string) => void;
}) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [chartOpen, setChartOpen] = useState(true);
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
  const maxQty = Math.max(1e-9,
    ...(snap?.bids.map((b) => b.qty) ?? []), ...(snap?.asks.map((a) => a.qty) ?? []));

  return (
    <div className="futures-market">
      <div className="row wrap" style={{ gap: 8, alignItems: 'center' }}>
        <button type="button" className="futures-symbol-btn" aria-haspopup="dialog"
          aria-label={ar ? 'اختر عملة من العملات المدرجة' : 'Choose a listed market'}
          onClick={() => { setQuery(''); setPickerOpen(true); }}>
          <b dir="ltr">{symbol}USDT</b>
          <span className="badge live">Perp</span>
          <span aria-hidden="true" className="futures-caret">▾</span>
        </button>
        <button type="button" className="btn sm" aria-pressed={chartOpen}
          aria-label={ar ? 'الشموع الحية' : 'Live candles'}
          onClick={() => setChartOpen((v) => !v)}>
          🕯 {ar ? 'الشموع' : 'Candles'}
        </button>
        <span className="grow" />
        {change !== null && (
          <b className="num" dir="ltr"
            style={{ color: change >= 0 ? 'var(--success)' : 'var(--danger)' }}>
            {change >= 0 ? '+' : ''}{change.toFixed(2)}%
          </b>
        )}
      </div>
      <p className="small muted" style={{ margin: '6px 0 0' }}>
        {ar ? coin.nameAr : coin.nameEn} · {ar
          ? 'سعر التنفيذ من عقد Sepolia' : 'Execution price from the Sepolia contract'}
      </p>
      <button type="button" className="futures-price-btn" onClick={() => setChartOpen((v) => !v)}
        aria-label={ar ? 'إظهار أو إخفاء الشموع الحية' : 'Toggle live candles'}>
        <span className="num futures-price" dir="ltr">
          {fmt(contractPrice, coin.decimals)} <span className="small muted">USDT</span>
        </span>
        {snap && (
          <span className="small muted num" dir="ltr">
            {ar ? 'السوق الحي' : 'Live market'}: {fmt(snap.lastPrice, coin.decimals)}
          </span>
        )}
      </button>

      {chartOpen && (
        <>
          <div className="row wrap" style={{ gap: 6, marginTop: 8 }} role="group"
            aria-label={ar ? 'إطار الشموع' : 'Candle interval'}>
            {CANDLE_INTERVALS.map((iv) => (
              <button key={iv} type="button"
                className={`chip${interval === iv ? ' active' : ''}`}
                aria-pressed={interval === iv} onClick={() => setChartInterval(iv)}>
                {iv}
              </button>
            ))}
          </div>
          {snap ? <CandleChart snap={snap} decimals={coin.decimals} />
            : <p className="small muted">{ar
              ? 'جارٍ تحميل الشموع الحية… إن تعذّر الاتصال بالسوق يبقى سعر العقد ظاهرًا.'
              : 'Loading live candles… if the market feed is unreachable the contract price stays shown.'}</p>}
          {snap && (snap.bids.length > 0 || snap.asks.length > 0) && (
            <div className="futures-book" dir="ltr" aria-label={ar ? 'دفتر الأوامر' : 'Order book'}>
              <div className="futures-book-head">
                <span>{ar ? 'السعر (USDT)' : 'Price (USDT)'}</span>
                <span>{ar ? 'الكمية' : 'Amount'}</span>
              </div>
              {[...snap.asks].reverse().map((a, i) => (
                <div key={`a${i}`} className="futures-book-row ask">
                  <span className="futures-book-bar"
                    style={{ width: `${(a.qty / maxQty) * 100}%` }} />
                  <span className="num">{fmt(a.price, coin.decimals)}</span>
                  <span className="num">{fmtQty(a.qty)}</span>
                </div>
              ))}
              <div className="futures-book-mid num">{fmt(snap.lastPrice, coin.decimals)}</div>
              {snap.bids.map((b, i) => (
                <div key={`b${i}`} className="futures-book-row bid">
                  <span className="futures-book-bar"
                    style={{ width: `${(b.qty / maxQty) * 100}%` }} />
                  <span className="num">{fmt(b.price, coin.decimals)}</span>
                  <span className="num">{fmtQty(b.qty)}</span>
                </div>
              ))}
              <p className="xs muted" style={{ marginTop: 6 }}>
                {ar
                  ? 'الشموع ودفتر الأوامر بيانات سوق حية مرجعية؛ التنفيذ بسعر عقد Sepolia الظاهر أعلى.'
                  : 'Candles and order book are live market reference data; execution uses the Sepolia contract price above.'}
              </p>
            </div>
          )}
        </>
      )}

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
                          style={{ color: ch >= 0 ? 'var(--success)' : 'var(--danger)' }}>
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

function CandleChart({ snap, decimals }: { snap: MarketSnapshot; decimals: number }) {
  const candles = snap.candles;
  const W = 640; const H = 240; const PAD = 8;
  const hi = Math.max(...candles.map((c) => c.h));
  const lo = Math.min(...candles.map((c) => c.l));
  const span = Math.max(hi - lo, hi * 1e-6);
  const y = (p: number) => PAD + ((hi - p) / span) * (H - PAD * 2);
  const step = (W - PAD * 2) / candles.length;
  const bodyW = Math.max(2, step * 0.62);
  return (
    <svg className="futures-chart" viewBox={`0 0 ${W} ${H}`} role="img"
      aria-label={`Candlestick chart, last ${fmt(snap.lastPrice, decimals)} USDT`}>
      {[0.25, 0.5, 0.75].map((f) => (
        <line key={f} x1={PAD} x2={W - PAD} y1={H * f} y2={H * f}
          stroke="rgba(155,107,255,.18)" strokeWidth="1" />
      ))}
      {candles.map((c, i) => {
        const x = PAD + i * step + step / 2;
        const up = c.c >= c.o;
        const color = up ? '#2ebd85' : '#f6465d';
        const top = y(Math.max(c.o, c.c)); const bottom = y(Math.min(c.o, c.c));
        return (
          <g key={c.t}>
            <line x1={x} x2={x} y1={y(c.h)} y2={y(c.l)} stroke={color} strokeWidth="1.4" />
            <rect x={x - bodyW / 2} y={top} width={bodyW}
              height={Math.max(1.6, bottom - top)} fill={color} rx="1" />
          </g>
        );
      })}
      <text x={W - PAD} y={14} textAnchor="end" fill="rgba(245,238,221,.75)" fontSize="13">
        {fmt(hi, decimals)}
      </text>
      <text x={W - PAD} y={H - 6} textAnchor="end" fill="rgba(245,238,221,.75)" fontSize="13">
        {fmt(lo, decimals)}
      </text>
    </svg>
  );
}
