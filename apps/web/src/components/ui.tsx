import React, { useMemo, useState } from 'react';
import { ALL_TOKENS, LOGO_IMAGE, tokenBySymbol, type TokenSymbol } from '../config';
import { useApp } from '../state/AppContext';
import { LANGS, isLang } from '../i18n';
import { fmtRaw } from '../lib/format';

/** Real token logos drawn as embedded SVG in official brand colors;
 *  SOUL uses the project logo. Unknown/custom tokens keep a glyph badge. */
export const TokenIcon = React.memo(function TokenIcon({ sym, size = 30 }: { sym: TokenSymbol; size?: number }) {
  const tok = tokenBySymbol(sym);
  const wrap = (node: React.ReactNode) => (
    <span className="token-icon" style={{ width: size, height: size, flexBasis: size, padding: 0, overflow: 'hidden' }} aria-hidden>
      {node}
    </span>
  );
  if (sym === 'SOUL') {
    return wrap(<img src={LOGO_IMAGE} alt="" width={size} height={size}
      style={{ width: size, height: size, borderRadius: '50%', objectFit: 'cover', display: 'block' }} />);
  }
  const ethDiamond = (bg: string) => wrap(
    <svg width={size} height={size} viewBox="0 0 32 32">
      <circle cx="16" cy="16" r="16" fill={bg} />
      <polygon points="16,4.5 9,16.5 16,20" fill="#E8ECFF" />
      <polygon points="16,4.5 23,16.5 16,20" fill="#B9C4F5" />
      <polygon points="9,18.5 16,27.5 16,22" fill="#D6DCFB" />
      <polygon points="23,18.5 16,27.5 16,22" fill="#8FA2F0" />
    </svg>);
  switch (sym) {
    case 'ETH': return ethDiamond('#627EEA');
    case 'WETH': return ethDiamond('#E75A97');
    case 'tUSDC': return wrap(
      <svg width={size} height={size} viewBox="0 0 32 32">
        <circle cx="16" cy="16" r="16" fill="#2775CA" />
        <path d="M10.5 8.5a9.5 9.5 0 0 0 0 15" stroke="#fff" strokeWidth="1.8" fill="none" strokeLinecap="round" />
        <path d="M21.5 8.5a9.5 9.5 0 0 1 0 15" stroke="#fff" strokeWidth="1.8" fill="none" strokeLinecap="round" />
        <text x="16" y="21.5" fontSize="15" fontWeight="800" fill="#fff" textAnchor="middle">$</text>
      </svg>);
    case 'tUSDT': return wrap(
      <svg width={size} height={size} viewBox="0 0 32 32">
        <circle cx="16" cy="16" r="16" fill="#26A17B" />
        <path d="M8.5 8.5h15v3.4h-5.4v3h3.6v2.9h-3.6V25h-3.4v-7.2H11v-2.9h3.7v-3H8.5z" fill="#fff" />
      </svg>);
    case 'tDAI': return wrap(
      <svg width={size} height={size} viewBox="0 0 32 32">
        <circle cx="16" cy="16" r="16" fill="#F5AC37" />
        <polygon points="16,5.5 25.5,16 16,26.5 6.5,16" fill="none" stroke="#fff" strokeWidth="2.2" />
        <polygon points="16,11 20.8,16 16,21 11.2,16" fill="#fff" />
      </svg>);
    case 'tWBTC': return wrap(
      <svg width={size} height={size} viewBox="0 0 32 32">
        <circle cx="16" cy="16" r="16" fill="#F7931A" />
        <text x="16" y="22.5" fontSize="17" fontWeight="900" fill="#fff" textAnchor="middle">₿</text>
      </svg>);
    case 'tLINK': return wrap(
      <svg width={size} height={size} viewBox="0 0 32 32">
        <circle cx="16" cy="16" r="16" fill="#2A5ADA" />
        <polygon points="16,5 25,10.5 25,21.5 16,27 7,21.5 7,10.5" fill="none" stroke="#fff" strokeWidth="2.6" />
      </svg>);
    default: return (
      <span className="token-icon" style={{ background: tok.color, width: size, height: size, flexBasis: size }} aria-hidden>
        {tok.glyph}
      </span>
    );
  }
});
export type NavIconName = 'swap' | 'pools' | 'stake' | 'launch' | 'rewards';
/** Professional bottom-nav SVG icons, one consistent stroke style. */
export const NavIcon = ({ name, size = 23 }: { name: NavIconName; size?: number }) => {
  const p = { stroke: 'currentColor', strokeWidth: 1.9, fill: 'none', strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden style={{ display: 'block' }}>
      {name === 'swap' && <>
        <path d="M4 8h12.5M13.5 4.5 17 8l-3.5 3.5" {...p} />
        <path d="M20 16H7.5M10.5 12.5 7 16l3.5 3.5" {...p} />
      </>}
      {name === 'pools' && <>
        <path d="M12 3.2c3.4 4.1 5.8 7.4 5.8 10.7a5.8 5.8 0 1 1-11.6 0C6.2 10.6 8.6 7.3 12 3.2z" {...p} />
        <path d="M9.2 14.2a2.9 2.9 0 0 0 2 3.4" {...p} />
      </>}
      {name === 'stake' && <>
        <ellipse cx="10.5" cy="5.8" rx="6.5" ry="2.7" {...p} />
        <path d="M4 5.8v5.4c0 1.5 2.9 2.7 6.5 2.7 1.1 0 2.2-.1 3.1-.3" {...p} />
        <path d="M4 11.2v5.4c0 1.5 2.9 2.7 6.5 2.7.8 0 1.5-.1 2.2-.2" {...p} />
        <path d="M15.8 14.6v-1.5a2.4 2.4 0 0 1 4.8 0v1.5" {...p} />
        <rect x="14.6" y="14.6" width="7.2" height="5.8" rx="1.6" fill="currentColor" />
        <circle cx="18.2" cy="17.5" r="1" fill="var(--bg-2, #1d0f3d)" />
      </>}
      {name === 'launch' && <>
        <path d="M12 2.8c2.9 1.9 4.4 5.2 4.4 8.7L12 15.9l-4.4-4.4C7.6 8 9.1 4.7 12 2.8z" {...p} />
        <circle cx="12" cy="8.8" r="1.7" {...p} />
        <path d="M7.6 11.5 4.4 14.7l3.2.5M16.4 11.5l3.2 3.2-3.2.5" {...p} />
        <path d="M10.1 17.6c.4 1.6 1 2.9 1.9 4 .9-1.1 1.5-2.4 1.9-4" {...p} />
      </>}
      {name === 'rewards' && (
        <path d="M12 3.4l2.6 5.3 5.8.8-4.2 4.1 1 5.8L12 16.7l-5.2 2.7 1-5.8L3.6 9.5l5.8-.8z" {...p} />
      )}
    </svg>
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
