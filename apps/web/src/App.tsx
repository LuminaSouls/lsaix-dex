import { Suspense, lazy, useEffect, useState } from 'react';
import { LOGO_IMAGE, OFFICIAL_LINKS } from './config';

import type { MsgKey } from './i18n';
import { AppProvider, useApp, type Route } from './state/AppContext';
import { LanguageSelect, NavIcon, TestnetBadge, type NavIconName } from './components/ui';
import { WalletStartCard } from './components/WalletStart';
import { shortAddr } from './lib/format';
import { HomePage, TradePage } from './pages/HomeTrade';
// Code splitting: only Home/Swap ship in the initial bundle. Every other
// page (and its heavy data-URI images) loads on first visit, prefetched
// on nav hover/touch so taps still feel instant.
const loadPoolsStake = () => import('./pages/PoolsStake');
const loadLaunchRewards = () => import('./pages/LaunchRewards');
const loadMisc = () => import('./pages/Misc');
const loadInfo = () => import('./pages/Info');
const loadNft = () => import('./pages/NftMint');
const loadReferral = () => import('./pages/Referral');
const loadFutures = () => import('./pages/Futures');
const PoolsPage = lazy(() => loadPoolsStake().then((m) => ({ default: m.PoolsPage })));
const StakePage = lazy(() => loadPoolsStake().then((m) => ({ default: m.StakePage })));
const LaunchPage = lazy(() => loadLaunchRewards().then((m) => ({ default: m.LaunchPage })));
const RewardsPage = lazy(() => loadLaunchRewards().then((m) => ({ default: m.RewardsPage })));
const AboutPage = lazy(() => loadMisc().then((m) => ({ default: m.AboutPage })));
const AdminPage = lazy(() => loadMisc().then((m) => ({ default: m.AdminPage })));
const SettingsPage = lazy(() => loadMisc().then((m) => ({ default: m.SettingsPage })));
const WalletPage = lazy(() => loadMisc().then((m) => ({ default: m.WalletPage })));
const BannedPage = lazy(() => loadMisc().then((m) => ({ default: m.BannedPage })));
const WarnedBanner = lazy(() => loadMisc().then((m) => ({ default: m.WarnedBanner })));
const InfoPage = lazy(() => loadInfo().then((m) => ({ default: m.InfoPage })));
const NftMintPage = lazy(() => loadNft().then((m) => ({ default: m.NftMintPage })));
const ReferralPage = lazy(() => loadReferral().then((m) => ({ default: m.ReferralPage })));
const FuturesPage = lazy(() => loadFutures().then((m) => ({ default: m.FuturesPage })));
const PREFETCH: Partial<Record<Route, () => Promise<unknown>>> = {
  pools: loadPoolsStake, stake: loadPoolsStake, launch: loadLaunchRewards,
  rewards: loadLaunchRewards, wallet: loadMisc, about: loadMisc,
  admin: loadMisc, settings: loadMisc, info: loadInfo, nft: loadNft,
  referral: loadReferral, futures: loadFutures,
};
const prefetch = (r: Route) => { void PREFETCH[r]?.(); };
import { OfficialFooterLinks } from './components/OfficialLinks';
import { LegalLinks } from './components/Legal';
import { Drawer, HamburgerButton } from './components/Drawer';
import { uidForAddress } from './lib/uid';

const NAV: { route: Route; key: MsgKey; icon: NavIconName; tab?: boolean; primary?: boolean }[] = [
  { route: 'home', key: 'navHome', icon: 'home' },
  { route: 'trade', key: 'swap', icon: 'swap', tab: true, primary: true },
  { route: 'pools', key: 'navPools', icon: 'pools', tab: true, primary: true },
  { route: 'stake', key: 'navStake', icon: 'stake', tab: true, primary: true },
  { route: 'futures', key: 'navFutures', icon: 'futures', tab: true, primary: true },
  { route: 'launch', key: 'navLaunch', icon: 'launch', tab: true, primary: true },
  { route: 'rewards', key: 'navRewards', icon: 'rewards', tab: true, primary: true },
  { route: 'wallet', key: 'navWallet', icon: 'wallet' },
  { route: 'about', key: 'navAbout', icon: 'about' },
  { route: 'admin', key: 'navAdmin', icon: 'admin' },
  { route: 'settings', key: 'navSettings', icon: 'settings' },
];

function Shell() {
  const app = useApp();
  const { t, route, section, go, address, isOwner, modRecord, walletStatus } = app;
  const [gateDismissed, setGateDismissed] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [lastDrawerKey, setLastDrawerKey] = useState<string | null>(null);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  // Drawer deep-link: scroll to the targeted section after the page renders.
  useEffect(() => {
    if (!section) return undefined;
    const id = setTimeout(() => {
      document.getElementById(`sec-${section.name}`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
    return () => clearTimeout(id);
  }, [route, section]);
  const showAdmin = isOwner;
  // Wallet isolation: every page remounts when the open wallet
  // changes, so no page-local state (futures positions/history,
  // faucet countdown, points, forms, confirm dialogs, badge lists)
  // can carry over from the previous wallet.
  const walletKey = address?.toLowerCase() ?? 'guest';
  // Start screen: no saved wallet on this device -> create/recover
  // first (exploring as guest stays possible). A saved wallet opens
  // automatically on load, so it never sees this gate.
  const showGate = app.addingWallet || (!gateDismissed && (walletStatus === 'none' || walletStatus === 'error'));
  const banned = modRecord?.status === 2;
  const nav = NAV.filter((n) => n.route !== 'admin' || showAdmin);
  return (
    <div className="shell">
      <header className="header">
        <div className="header-in">
          <a className="brand" href="#/home" onClick={(e) => { e.preventDefault(); go('home'); }}>
            <img src={LOGO_IMAGE} alt="LuminaSouls DEX" width={38} height={38}
              style={{ borderRadius: '50%' }} />
            <span>LuminaSouls<small>DEX · Robinhood Chain</small></span>
          </a>
          <nav className="topnav" aria-label="main">
            {nav.filter((n) => n.primary).map((n) => (
              <a key={n.route} href={`#/${n.route}`} className={route === n.route ? 'active' : ''}
                onMouseEnter={() => prefetch(n.route)} onTouchStart={() => prefetch(n.route)} onClick={(e) => { e.preventDefault(); go(n.route); }}>{t(n.key)}</a>
            ))}
          </nav>
          <div className="header-actions">
            <span className="hide-phone"><TestnetBadge /></span>
            <span className="net-pill hide-phone"><span className="dot" />Robinhood Chain</span>
            <LanguageSelect />
            {address ? (
              <button className="btn sm" onClick={() => setSwitcherOpen(true)} title={address}
                aria-haspopup="dialog"
                aria-label={app.lang === 'ar' ? 'تبديل المحفظة' : 'Switch wallet'}>
                <span className="dot" style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--success)', display: 'inline-block' }} />
                <span className="mono">{shortAddr(address)}</span>
                <span aria-hidden style={{ color: 'var(--gold)', fontWeight: 900 }}>▾</span>
              </button>
            ) : (
              <button className="btn primary sm" onClick={() => go('settings')}>
                {t('connectWallet')}
              </button>
            )}
            <HamburgerButton onClick={() => setDrawerOpen(true)} />
          </div>
        </div>
      </header>
      <Suspense fallback={null}><WarnedBanner key={walletKey} /></Suspense>
      <main className="main">
        <Suspense fallback={<div className="page-loading" aria-busy="true" />}>
        {banned && route !== 'about' && route !== 'info' && route !== 'nft' ? <BannedPage key={walletKey} /> : <>
        {route === 'home' && <HomePage key={walletKey} />}
        {route === 'trade' && <TradePage key={walletKey} />}
        {route === 'pools' && <PoolsPage key={walletKey} />}
        {route === 'stake' && <StakePage key={walletKey} />}
        {route === 'futures' && <FuturesPage key={walletKey} />}
        {route === 'launch' && <LaunchPage key={walletKey} />}
        {route === 'rewards' && <RewardsPage key={walletKey} />}
        {route === 'wallet' && <WalletPage key={walletKey} />}
        {route === 'about' && <AboutPage key={walletKey} />}
        {route === 'admin' && <AdminPage key={walletKey} />}
        {route === 'settings' && <SettingsPage key={walletKey} />}
        {route === 'info' && <InfoPage key={walletKey} />}
        {route === 'nft' && <NftMintPage key={walletKey} />}
        {route === 'referral' && <ReferralPage key={walletKey} />}
        </>}
        </Suspense>
      </main>
      <footer className="footer">
        <div className="footer-in">
          <div>
            <b>✦ LuminaSouls DEX</b> <TestnetBadge />
            <p className="small muted" style={{ margin: '6px 0 0' }}>{t('footerNote')}</p>
          </div>
          <div className="footer-links">
            <OfficialFooterLinks />
            <LegalLinks className="footer-legal" />
          </div>
        </div>
      </footer>
      <nav className="tabbar" aria-label="mobile">
        {NAV.filter((n) => n.tab).map((n) => (
          <a key={n.route} href={`#/${n.route}`} className={route === n.route ? 'active' : ''}
            onMouseEnter={() => prefetch(n.route)} onTouchStart={() => prefetch(n.route)} onClick={(e) => { e.preventDefault(); go(n.route); }}>
            <span className="ic" aria-hidden><NavIcon name={n.icon} /></span><span className="tab-label">{t(n.key)}</span>
          </a>
        ))}
      </nav>
      {showGate && (
        <div className="wallet-gate" role="dialog" aria-modal="true" aria-label={t('loginTitle')}>
          <WalletStartCard gate onDone={() => { setGateDismissed(true); app.cancelAddWallet(); }}
            onCancel={app.addingWallet ? () => app.cancelAddWallet() : undefined} />
        </div>
      )}
      {switcherOpen && address && (
        <div className="modal-back" onClick={() => setSwitcherOpen(false)}
          style={{ alignItems: 'flex-end', paddingBottom: 'calc(36px + env(safe-area-inset-bottom, 0px))' }}>
          <div className="modal tx-modal" role="dialog" aria-modal="true"
            aria-label={app.lang === 'ar' ? 'محافظي' : 'My wallets'}
            onClick={(e) => e.stopPropagation()} style={{ maxHeight: '82dvh', overflowY: 'auto' }}>
            <h2>{app.lang === 'ar' ? 'محافظي' : 'My wallets'}</h2>
            <p className="small muted">{app.lang === 'ar'
              ? 'كل محفظة منفصلة تمامًا: رصيدها ومعاملاتها ورقمها السري. دوس على أي محفظة للتبديل إليها.'
              : 'Each wallet is fully separate: its balance, history and password. Tap a wallet to switch to it.'}</p>
            <div style={{ display: 'grid', gap: 8, margin: '12px 0' }}>
              {(app.wallets.length ? app.wallets : []).map((w) => {
                const active = address.toLowerCase() === w.address.toLowerCase();
                return (
                  <button key={w.address} type="button"
                    className={`btn${active ? ' primary' : ' ghost'} block`}
                    aria-current={active ? 'true' : undefined}
                    onClick={() => {
                      setSwitcherOpen(false);
                      void app.switchWallet(w.address)
                        .catch((e) => app.toast(app.errText(e), 'err'));
                    }}
                    style={{ textAlign: 'start', height: 'auto', padding: '10px 14px' }}>
                    <span className="mono">{active ? '✓ ' : ''}{shortAddr(w.address)}</span>
                    {!!uidForAddress(w.address) && (
                      <span className="small"> · UID: {uidForAddress(w.address)}</span>)}
                    <span className="xs mono" dir="ltr"
                      style={{ display: 'block', overflowWrap: 'anywhere', opacity: 0.75 }}>
                      {w.address}
                    </span>
                  </button>
                );
              })}
            </div>
            <button type="button" className="btn primary block"
              onClick={() => { setSwitcherOpen(false); app.startAddWallet(); }}>
              {app.lang === 'ar' ? '＋ إضافة محفظة جديدة أو استعادتها' : '＋ Add or restore a wallet'}
            </button>
            <p className="small" style={{ color: 'var(--warn, #f5c451)' }}>{app.lang === 'ar'
              ? '⚠️ لا تُدخل عبارة استرداد أو مفتاح محفظة OKX أو MetaMask أو أي محفظة أخرى. أنشئ محفظة جديدة هنا، أو استعد محفظة LuminaSouls فقط.'
              : '⚠️ Do not enter a recovery phrase or key from OKX, MetaMask or any other wallet. Create a new wallet here, or restore a LuminaSouls wallet only.'}</p>
            <button type="button" className="btn ghost block"
              onClick={() => setSwitcherOpen(false)}>{t('back')}</button>
          </div>
        </div>
      )}
      <Drawer key={walletKey} open={drawerOpen} onClose={() => setDrawerOpen(false)}
        lastKey={lastDrawerKey} onSelect={setLastDrawerKey} />
      <Toasts />
    </div>
  );
}
function Toasts() {
  const { toasts } = useApp();
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((x) => <div key={x.id} className={`toast ${x.kind}`}>{x.text}</div>)}
    </div>
  );
}
export default function App() {
  return <AppProvider><Shell /></AppProvider>;
}
