import React, { useMemo, useState } from 'react';
import { ALL_TOKENS, tokenBySymbol, type TokenSymbol } from '../config';
import { useApp } from '../state/AppContext';
import { LANGS, isLang } from '../i18n';
import { fmtRaw } from '../lib/format';

export const TokenIcon = ({ sym, size = 30 }: { sym: TokenSymbol; size?: number }) => {
  const tok = tokenBySymbol(sym);
  return (
    <span className="token-icon" style={{ background: tok.color, width: size, height: size, flexBasis: size }} aria-hidden>
      {tok.glyph}
    </span>
  );
};
export const DemoBadge = () => {
  const { t, deployed } = useApp();
  return deployed
    ? <span className="badge live"><span className="dot" />{t('liveBadge')}</span>
    : <span className="badge demo"><span className="dot" />{t('demoBadge')}</span>;
};
export const TestnetBadge = () => {
  const { t } = useApp();
  return <span className="badge testnet">✦ {t('testnetBadge')}</span>;
};
export const Stat = ({ k, v }: { k: string; v: React.ReactNode }) => (
  <div className="card stat"><div className="v num">{v}</div><div className="k">{k}</div></div>
);
export const Empty = ({ text }: { text: string }) => <div className="empty">{text}</div>;
export const Loading = () => {
  const { t } = useApp();
  return <div className="loading-box"><div className="spinner" />{t('loading')}</div>;
};
export const ErrorBox = ({ text, onRetry }: { text: string; onRetry?: () => void }) => {
  const { t } = useApp();
  return (
    <div className="error-box">
      <p>{text}</p>
      {onRetry && <button className="btn sm" onClick={onRetry}>{t('retry')}</button>}
    </div>
  );
};
/** Balance for a symbol: on-chain when deployed+connected, else demo ledger. */
export function useBalance(sym: TokenSymbol): bigint {
  const { demo, deployed, onchainBalances } = useApp();
  if (deployed) return onchainBalances?.[sym] ?? 0n; // never demo balances live
  return BigInt(demo.balances[sym] ?? '0');
}
export function SafeImg({ src, alt, style, className }: {
  src?: string; alt: string; style?: React.CSSProperties; className?: string;
}) {
  const [bad, setBad] = useState(false);
  if (!src || bad) return (
    <span className={className} style={{ display: 'grid', placeItems: 'center', background: 'var(--card-3)',
      color: 'var(--gold)', fontWeight: 900, ...style }} aria-label={alt}>✦</span>);
  return <img src={src} alt={alt} className={className} style={{ objectFit: 'cover', ...style }}
    loading="lazy" referrerPolicy="no-referrer" onError={() => setBad(true)} />;
}
export function TokenPicker({ open, onClose, onPick, exclude }: {
  open: boolean; onClose: () => void; onPick: (s: TokenSymbol) => void; exclude?: TokenSymbol;
}) {
  const { t, favorites, toggleFavorite, demo, deployed, onchainBalances } = useApp();
  const [q, setQ] = useState('');
  const list = useMemo(() => {
    const extra = demo.launch.tokens
      .filter((x) => !ALL_TOKENS.some((y) => y.symbol === x.symbol))
      .map((x) => ({ symbol: x.symbol, name: x.name, decimals: 18, address: null, color: '#ff7ac0', glyph: '✦' }));
    const all = [...ALL_TOKENS, ...extra];
    const s = q.trim().toLowerCase();
    const filtered = all.filter((x) => x.symbol !== exclude && (!s || x.symbol.toLowerCase().includes(s) || x.name.toLowerCase().includes(s)));
    return filtered.sort((a, b) => Number(favorites.includes(b.symbol)) - Number(favorites.includes(a.symbol)));
  }, [q, exclude, favorites, demo.launch.tokens]);
  if (!open) return null;
  return (
    <div className="modal-back" onClick={onClose} role="dialog" aria-modal="true" aria-label={t('selectToken')}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="row between"><h3 style={{ margin: 0 }}>{t('selectToken')}</h3>
          <button className="icon-btn" onClick={onClose} aria-label={t('close')}>✕</button></div>
        <div style={{ height: 12 }} />
        <input className="input" placeholder={t('searchToken')} value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
        <div style={{ height: 8 }} />
        {list.length === 0 && <Empty text={t('empty')} />}
        <div className="list">
          {list.map((tok) => (
            <div key={tok.symbol} className="row" style={{ minWidth: 0 }}>
              <button className="token-row grow" onClick={() => { onPick(tok.symbol); onClose(); }}>
                <TokenIcon sym={tok.symbol} />
                <span className="grow">
                  <b>{tok.symbol}</b><br /><span className="small muted">{tok.name}</span>
                </span>
                <span className="num small muted">{deployed ? fmtRaw(onchainBalances?.[tok.symbol] ?? 0n, tok.symbol, 4) : fmtRaw(demo.balances[tok.symbol] ?? '0', tok.symbol, 4)}</span>
              </button>
              <button className={`fav-btn${favorites.includes(tok.symbol) ? ' on' : ''}`}
                aria-label={`${t('favorites')} ${tok.symbol}`} onClick={() => toggleFavorite(tok.symbol)}>★</button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
/** Lightweight SVG area chart (no chart dependency). */
export function PriceChart({ data, height = 180 }: { data: number[]; height?: number }) {
  const w = 640, h = height, pad = 8;
  if (data.length < 2) return <Empty text="—" />;
  const min = Math.min(...data), max = Math.max(...data), span = max - min || 1;
  const pts = data.map((v, i) => [
    pad + (i / (data.length - 1)) * (w - pad * 2),
    h - pad - ((v - min) / span) * (h - pad * 2),
  ] as const);
  const line = pts.map((p) => p.join(',')).join(' ');
  const area = `${pad},${h - pad} ${line} ${w - pad},${h - pad}`;
  const up = data[data.length - 1]! >= data[0]!;
  const color = up ? '#7be3a8' : '#ff7a7a';
  return (
    <div className="chart-wrap" dir="ltr">
      <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label="price chart">
        <defs>
          <linearGradient id="chartFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#F5C451" stopOpacity="0.45" />
            <stop offset="100%" stopColor="#7c4dff" stopOpacity="0.05" />
          </linearGradient>
        </defs>
        <polygon points={area} fill="url(#chartFill)" />
        <polyline points={line} fill="none" stroke={color} strokeWidth="2.5" strokeLinejoin="round" />
        <circle cx={pts[pts.length - 1]![0]} cy={pts[pts.length - 1]![1]} r="4" fill="#F5C451" />
        <text x={pad} y={14} fill="#C9B8E8" fontSize="12">{max.toLocaleString('en-US')}</text>
        <text x={pad} y={h - 2} fill="#C9B8E8" fontSize="12">{min.toLocaleString('en-US')}</text>
      </svg>
    </div>
  );
}
export const Progress = ({ pct }: { pct: number }) => (
  <div className="progress" role="progressbar" aria-valuenow={Math.round(Math.min(100, Math.max(0, pct)))}>
    <div style={{ width: `${Math.min(100, Math.max(0, pct))}%` }} />
  </div>
);

/** Language picker: native-name select with all 12 languages. */
export function LanguageSelect({ className = '' }: { className?: string }) {
  const { t, lang, setLang } = useApp();
  return (
    <label className={`lang-select ${className}`}>
      <span aria-hidden>🌐</span>
      <select value={lang} aria-label={t('language')}
        onChange={(e) => { if (isLang(e.target.value)) setLang(e.target.value); }}>
        {LANGS.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
      </select>
    </label>
  );
}
