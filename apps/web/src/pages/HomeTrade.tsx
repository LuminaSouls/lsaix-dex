import { useEffect, useMemo, useState } from 'react';
import { OWNER_ADDRESS, PROMO_IMAGE, type TokenSymbol } from '../config';
import { useApp } from '../state/AppContext';
import { DemoBadge, Empty, PriceChart, Stat, TestnetBadge, TokenIcon, TokenPicker, useBalance } from '../components/ui';
import { demoQuote, demoSwap, demoValueTusdc, soulPriceTusdc } from '../lib/demo';
import { fmtNum, fmtRaw, fmtUsd, parseAmount, timeAgo } from '../lib/format';
import { quoteOnchain, readFeeBps, swapOnchain } from '../lib/onchain';

export function Hero({ compact = false }: { compact?: boolean }) {
  const { t, go } = useApp();
  return (
    <section className="hero">
      <img src={PROMO_IMAGE} alt="LuminaSouls DEX — Sepolia Testnet" />
      <div className="hero-overlay">
        <div className="row wrap"><TestnetBadge /><DemoBadge /></div>
        <h1>{t('heroTitle')}</h1>
        {!compact && <p className="sub">{t('heroSub')}</p>}
        <div className="row wrap" style={{ marginTop: 8 }}>
          <button className="btn primary" onClick={() => go('trade')}>{t('startTrading')}</button>
          <button className="btn" onClick={() => go('wallet')}>{t('getTestTokens')}</button>
          <button className="btn ghost" onClick={() => go('about')}>{t('learnMore')}</button>
        </div>
      </div>
    </section>
  );
}

export function TrendingPools({ limit = 4 }: { limit?: number }) {
  const { t, demo, go } = useApp();
  const pools = [...demo.pools].sort((a, b) => b.volumeUsd24h - a.volumeUsd24h).slice(0, limit);
  return (
    <div className="card">
      <div className="row between"><h3 style={{ margin: 0 }}>{t('trendingPools')}</h3>
        <button className="btn sm ghost" onClick={() => go('pools')}>{t('viewAll')}</button></div>
      <div className="list">
        {pools.map((p) => {
          const tvl = Number(demoValueTusdc(demo, p.a, BigInt(p.reserveA)) + demoValueTusdc(demo, p.b, BigInt(p.reserveB))) / 1e6;
          return (
            <div key={`${p.a}/${p.b}`} className="list-item">
              <TokenIcon sym={p.a} size={26} /><TokenIcon sym={p.b} size={26} />
              <span className="grow"><b>{p.a}/{p.b}</b><br />
                <span className="xs muted">{t('liquidity')}: <span className="num">{fmtUsd(tvl)}</span></span></span>
              <span className="num small">{fmtUsd(p.volumeUsd24h)}<br /><span className="xs muted">24h</span></span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function RecentTrades({ limit = 6 }: { limit?: number }) {
  const { t, demo, lang } = useApp();
  return (
    <div className="card">
      <h3>{t('recentTrades')}</h3>
      {demo.trades.length === 0 ? <Empty text={t('empty')} /> : (
        <div className="list">
          {demo.trades.slice(0, limit).map((tr) => (
            <div key={tr.id} className="list-item">
              <TokenIcon sym={tr.from} size={26} />
              <span className="grow small">
                <span className="num">{tr.amountIn} {tr.from}</span> ← <span className="num">{tr.amountOut} {tr.to}</span>
                {tr.mine && <> · <span className="gold">{t('you')}</span></>}
                <br /><span className="xs muted">{tr.pair} · {timeAgo(tr.at, lang)}</span>
              </span>
            </div>
          ))}
        </div>
      )}
      <p className="xs muted" style={{ marginTop: 8 }}>{t('demoDataNote')}</p>
    </div>
  );
}

export function HomePage() {
  const { t, demo, go } = useApp();
  const tvl = demo.pools.reduce((acc, p) =>
    acc + Number(demoValueTusdc(demo, p.a, BigInt(p.reserveA)) + demoValueTusdc(demo, p.b, BigInt(p.reserveB))) / 1e6, 0);
  const vol = demo.pools.reduce((a, p) => a + p.volumeUsd24h, 0);
  const price = soulPriceTusdc(demo);
  const feats: [string, Parameters<typeof t>[0], 'trade' | 'pools' | 'stake' | 'launch' | 'rewards' | 'settings'][] = [
    ['⇄', 'featSwap', 'trade'], ['◉', 'featPools', 'pools'], ['✦', 'featStake', 'stake'],
    ['🚀', 'featLaunch', 'launch'], ['★', 'featPoints', 'rewards'], ['🛡', 'featTestnet', 'settings'],
  ];
  return (
    <>
      <Hero />
      <div className="grid cols-4 stats" style={{ marginBottom: 16 }}>
        <Stat k={t('statsSoulPrice')} v={`${fmtNum(price, 0)} tUSDC`} />
        <Stat k={t('statsTvl')} v={fmtUsd(tvl)} />
        <Stat k={`${t('statsVolume')} 24h`} v={fmtUsd(vol)} />
        <Stat k={t('statsUsers')} v={fmtNum(demo.usersBase, 0)} />
      </div>
      <div className="trade-layout">
        <div className="card glow">
          <div className="row between"><h3 style={{ margin: 0 }}>{t('priceChart')}</h3><DemoBadge /></div>
          <PriceChart data={demo.priceHistory} height={220} />
          <p className="small muted">1 SOUL = <span className="num">0.5 ETH = {fmtNum(price, 0)} tUSDC</span> · {t('demoDataNote')}</p>
        </div>
        <TrendingPools />
      </div>
      <div style={{ height: 16 }} />
      <h2>{t('features')}</h2>
      <div className="grid cols-3">
        {feats.map(([ic, key, route]) => (
          <button key={key} className="card" style={{ textAlign: 'start', color: 'inherit' }} onClick={() => go(route)}>
            <div style={{ fontSize: 26 }} aria-hidden>{ic}</div>
            <b>{t(key)}</b>
          </button>
        ))}
      </div>
      <div style={{ height: 16 }} />
      <RecentTrades />
    </>
  );
}

export function TradePage() {
  const app = useApp();
  const { t, demo, setDemo, deployed, address, connect, chainId, switchChain, slippage, setSlippage, toast, errText, addTx, refreshOnchain } = app;
  const [from, setFrom] = useState<TokenSymbol>('tUSDC');
  const [to, setTo] = useState<TokenSymbol>('SOUL');
  const [amount, setAmount] = useState('1500');
  const [picker, setPicker] = useState<'from' | 'to' | null>(null);
  const [busy, setBusy] = useState(false);
  const [review, setReview] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [chainQuote, setChainQuote] = useState<bigint | null>(null);
  const [feeBps, setFeeBps] = useState<number>(demo.rewards.feeBps);
  const fromBal = useBalance(from);
  const toBal = useBalance(to);
  const amountIn = useMemo(() => parseAmount(amount, from), [amount, from]);
  const quote = useMemo(() => (deployed ? null : demoQuote(demo, from, to, amountIn)), [deployed, demo, from, to, amountIn]);

  useEffect(() => { if (!deployed) setFeeBps(demo.rewards.feeBps); }, [deployed, demo.rewards.feeBps]);
  useEffect(() => {
    if (!deployed) return;
    readFeeBps().then((v) => setFeeBps(Number(v))).catch(() => undefined);
    if (amountIn <= 0n) { setChainQuote(null); return; }
    let live = true;
    const id = setTimeout(() => {
      quoteOnchain(from, to, amountIn).then((q) => { if (live) setChainQuote(q.amountOut); }).catch(() => { if (live) setChainQuote(null); });
    }, 350);
    return () => { live = false; clearTimeout(id); };
  }, [deployed, from, to, amountIn]);

  const amountOut = deployed ? chainQuote : (quote?.amountOut ?? null);
  const feeAmount = (amountIn * BigInt(feeBps)) / 10000n;
  const minOut = amountOut ? (amountOut * BigInt(Math.round((100 - slippage) * 100))) / 10000n : 0n;
  const insufficient = amountIn > fromBal;
  const wrongChain = !!address && chainId !== null && chainId !== 11155111;

  const doSwap = async () => {
    if (amountIn <= 0n || !amountOut) return;
    setBusy(true);
    try {
      if (deployed) {
        if (!address) { await connect(); return; }
        const hash = await swapOnchain(from, to, amountIn, minOut);
        addTx(`${t('swap')}: ${amount} ${from} → ${to}`, hash);
        toast(t('txSent'), 'ok');
        void refreshOnchain();
      } else {
        const res = demoSwap(demo, from, to, amountIn, minOut);
        const trade = {
          id: `${Date.now()}`, pair: `${from}/${to}`, from, to,
          amountIn: fmtRaw(amountIn, from, 6), amountOut: fmtRaw(res.amountOut, to, 6),
          at: Date.now(), mine: true,
        };
        setDemo({ ...res.state, trades: [trade, ...res.state.trades].slice(0, 60), txCountBase: res.state.txCountBase + 1 });
        addTx(`${t('swap')}: ${amount} ${from} → ${fmtRaw(res.amountOut, to, 6)} ${to} (${t('demoBadge')})`);
        toast(t('swapDone'), 'ok');
      }
    } catch (e) { toast(errText(e), 'err'); }
    finally { setBusy(false); }
  };

  const tokenBtn = (sym: TokenSymbol, which: 'from' | 'to') => (
    <button className="token-btn" onClick={() => setPicker(which)} aria-label={`${t('selectToken')}: ${sym}`}>
      <TokenIcon sym={sym} size={26} />{sym}<span aria-hidden>▾</span>
    </button>
  );
  return (
    <>
      <div className="page-head">
        <div className="row wrap"><h1 style={{ margin: 0 }}>{t('navTrade')}</h1><TestnetBadge /><DemoBadge /></div>
        <p>{t('mainnetNotice')}</p>
      </div>
      {wrongChain && (
        <div className="notice danger">
          {t('wrongNetwork')}{' '}
          <button className="btn sm" onClick={() => void switchChain()}>{t('switchSepolia')}</button>
        </div>
      )}
      <div className="trade-layout">
        <div className="swap-col">
          <div className="card glow">
            <div className="row between"><h2 style={{ margin: 0 }}>{t('swap')}</h2>
              <span className="row" style={{ gap: 8 }}>
                <span className="badge">{t('fee')} <span className="num">{(feeBps / 100).toFixed(2)}%</span></span>
                <button className="icon-btn" aria-label={t('swapSettings')} onClick={() => setSettingsOpen(true)}>⚙</button>
              </span></div>
            <div style={{ height: 12 }} />
            <div className="swap-box">
              <div className="top"><span>{t('youPay')}</span>
                <span>{t('balance')}: <span className="num">{fmtRaw(fromBal, from, 6)}</span>{' '}
                  <button className="btn sm ghost" style={{ minHeight: 28, padding: '0 6px' }}
                    onClick={() => setAmount(fmtRaw(fromBal / 2n, from, 8).replace(/,/g, ''))}>{t('half')}</button>
                  <button className="btn sm ghost" style={{ minHeight: 28, padding: '0 6px' }}
                    onClick={() => setAmount(fmtRaw(fromBal, from, 8).replace(/,/g, ''))}>{t('max')}</button>
                </span></div>
              <div className="row">
                <input className="amount-input grow" inputMode="decimal" dir="ltr" placeholder="0.0"
                  value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ''))} aria-label={t('youPay')} />
                {tokenBtn(from, 'from')}
              </div>
            </div>
            <div className="swap-mid">
              <button className="icon-btn" aria-label="⇅" onClick={() => { setFrom(to); setTo(from); }}>⇅</button>
            </div>
            <div className="swap-box">
              <div className="top"><span>{t('youReceive')}</span>
                <span>{t('balance')}: <span className="num">{fmtRaw(toBal, to, 6)}</span></span></div>
              <div className="row">
                <input className="amount-input grow" dir="ltr" readOnly placeholder="0.0" aria-label={t('youReceive')}
                  value={amountOut !== null && amountIn > 0n ? fmtRaw(amountOut, to, 8).replace(/,/g, '') : ''} />
                {tokenBtn(to, 'to')}
              </div>
            </div>
            <div style={{ height: 12 }} />
            {amountIn > 0n && !amountOut && <div className="notice">{t('noRoute')}</div>}
            <button className="details-toggle" aria-expanded={detailsOpen}
              onClick={() => setDetailsOpen((v) => !v)}>
              <span className="num">{amountOut && amountIn > 0n
                ? `1 ${from} \u2248 ${fmtNum((Number(amountOut) / 10 ** (to === 'tUSDC' || to === 'tUSDT' ? 6 : to === 'tWBTC' ? 8 : 18)) / (Number(amountIn) / 10 ** (from === 'tUSDC' || from === 'tUSDT' ? 6 : from === 'tWBTC' ? 8 : 18)), 6)} ${to}` : t('details')}</span>
              <span aria-hidden>{detailsOpen ? '\u25b4' : '\u25be'}</span>
            </button>
            {detailsOpen && (
            <div>
              <div className="kv"><span className="k">{t('route')}</span>
                <span className="v num">{quote ? quote.route.join(' → ') : `${from} → ${to}`}</span></div>
              <div className="kv"><span className="k">{t('fee')} ({(feeBps / 100).toFixed(2)}%)</span>
                <span className="v num">{fmtRaw(feeAmount, from, 6)} {from} · {t('feeToProject')}</span></div>
              <div className="kv"><span className="k">{t('priceImpact')}</span>
                <span className="v num">{quote ? `${quote.priceImpactPct.toFixed(2)}%` : '—'}</span></div>
              <div className="kv"><span className="k">{t('minReceived')}</span>
                <span className="v num">{amountOut ? `${fmtRaw(minOut, to, 6)} ${to}` : '—'}</span></div>
              <div className="kv"><span className="k">{t('ownerWallet')}</span>
                <span className="v mono">{OWNER_ADDRESS.slice(0, 10)}…{OWNER_ADDRESS.slice(-6)}</span></div>
            </div>
            )}
            <button className="btn primary big block" disabled={busy || amountIn <= 0n || !amountOut || insufficient}
              onClick={() => setReview(true)}>
              {busy ? t('swapping') : insufficient ? t('insufficient') : amountIn <= 0n ? t('enterAmount') : t('reviewSwap')}
            </button>
            {!deployed && <p className="xs muted" style={{ marginTop: 8 }}>{t('demoSwapNote')}</p>}
          </div>
        </div>
        <div className="grid" style={{ gap: 16 }}>
          <div className="card">
            <h3>{t('priceChart')}</h3>
            <PriceChart data={demo.priceHistory} />
          </div>
          <TrendingPools limit={3} />
          <RecentTrades limit={4} />
        </div>
      </div>
      {review && (
        <div className="modal-back" onClick={() => setReview(false)}>
          <div className="modal" role="dialog" aria-label={t('reviewSwap')} onClick={(e) => e.stopPropagation()}>
            <h2>{t('reviewSwap')}</h2>
            <div className="swap-box">
              <div className="row"><TokenIcon sym={from} size={34} />
                <span className="grow"><b className="num" style={{ fontSize: 20 }}>{fmtRaw(amountIn, from, 6)} {from}</b><br />
                <span className="xs muted">{t('youPay')}</span></span></div>
              <div style={{ textAlign: 'center', color: 'var(--gold)', fontWeight: 900 }}>↓</div>
              <div className="row"><TokenIcon sym={to} size={34} />
                <span className="grow"><b className="num" style={{ fontSize: 20 }}>{amountOut ? fmtRaw(amountOut, to, 6) : '0'} {to}</b><br />
                <span className="xs muted">{t('youReceive')}</span></span></div>
            </div>
            <div style={{ height: 10 }} />
            <div className="kv"><span className="k">{t('priceImpact')}</span>
              <span className="v num">{quote ? `${quote.priceImpactPct.toFixed(2)}%` : '—'}</span></div>
            <div className="kv"><span className="k">{t('minReceived')}</span>
              <span className="v num">{amountOut ? `${fmtRaw(minOut, to, 6)} ${to}` : '—'}</span></div>
            <div className="kv"><span className="k">{t('fee')} ({(feeBps / 100).toFixed(2)}%)</span>
              <span className="v num">{fmtRaw(feeAmount, from, 6)} {from} · {t('feeToProject')}</span></div>
            <div className="kv"><span className="k">{t('route')}</span>
              <span className="v num">{quote ? quote.route.join(' → ') : `${from} → ${to}`}</span></div>
            <div style={{ height: 14 }} />
            <button className="btn primary big block" disabled={busy}
              onClick={() => { setReview(false); void doSwap(); }}>
              {busy ? t('swapping') : t('confirmSwap')}
            </button>
            <div style={{ height: 8 }} />
            <button className="btn ghost block" onClick={() => setReview(false)}>{t('cancel')}</button>
          </div>
        </div>
      )}
      {settingsOpen && (
        <div className="modal-back" onClick={() => setSettingsOpen(false)}>
          <div className="modal" role="dialog" aria-label={t('swapSettings')} onClick={(e) => e.stopPropagation()}>
            <h2>{t('swapSettings')}</h2>
            <label className="field">
              <span>{t('slippage')} (%)</span>
              <div className="row wrap">
                {[0.1, 0.5, 1, 3].map((v) => (
                  <button key={v} className={`chip${slippage === v ? ' active' : ''}`} onClick={() => setSlippage(v)}>{v}%</button>
                ))}
                <input className="input" style={{ maxWidth: 110 }} inputMode="decimal" dir="ltr" value={slippage}
                  onChange={(e) => setSlippage(Number(e.target.value))} aria-label={t('slippage')} />
              </div>
            </label>
            <button className="btn primary block" onClick={() => setSettingsOpen(false)}>{t('close')}</button>
          </div>
        </div>
      )}
      <TokenPicker open={picker !== null} exclude={picker === 'from' ? to : from}
        onClose={() => setPicker(null)}
        onPick={(s) => { if (picker === 'from') setFrom(s); else setTo(s); }} />
    </>
  );
}
