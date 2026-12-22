import { Suspense, lazy, useEffect, useState } from 'react';
import { LOGO_IMAGE, OFFICIAL_LINKS } from './config';

import type { MsgKey } from './i18n';
import { AppProvider, useApp, type Route } from './state/AppContext';
import { DemoBadge, LanguageSelect, NavIcon, TestnetBadge, type NavIconName } from './components/ui';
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
const PREFETCH: Partial<Record<Route, () => Promise<unknown>>> = {
  pools: loadPoolsStake, stake: loadPoolsStake, launch: loadLaunchRewards,
  rewards: loadLaunchRewards, wallet: loadMisc, about: loadMisc,
  admin: loadMisc, settings: loadMisc, info: loadInfo, nft: loadNft,
  referral: loadReferral,
};
const prefetch = (r: Route) => { void PREFETCH[r]?.(); };
import { OfficialFooterLinks } from './components/OfficialLinks';
import { Drawer, HamburgerButton } from './components/Drawer';

const NAV: { route: Route; key: MsgKey; icon: NavIconName | string; tab?: boolean; primary?: boolean }[] = [
  { route: 'home', key: 'navHome', icon: '⌂' },
  { route: 'trade', key: 'swap', icon: 'swap', tab: true, primary: true },
  { route: 'pools', key: 'navPools', icon: 'pools', tab: true, primary: true },
  { route: 'stake', key: 'navStake', icon: 'stake', tab: true, primary: true },
  { route: 'launch', key: 'navLaunch', icon: 'launch', tab: true, primary: true },
  { route: 'rewards', key: 'navRewards', icon: 'rewards', tab: true, primary: true },
  { route: 'wallet', key: 'navWallet', icon: '⬢' },
  { route: 'about', key: 'navAbout', icon: 'ℹ' },
  { route: 'admin', key: 'navAdmin', icon: '🛡' },
  { route: 'settings', key: 'navSettings', icon: '⚙' },
];

function Shell() {
  const { t, route, section, go, address, chainId, googleProfile, isOwner, isAdminEmail, deployed, modRecord, demo, onchainBalances } = useApp();
  const [legal, setLegal] = useState<'terms' | 'privacy' | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [lastDrawerKey, setLastDrawerKey] = useState<string | null>(null);
  // Drawer deep-link: scroll to the targeted section after the page renders.
  useEffect(() => {
    if (!section) return undefined;
    const id = setTimeout(() => {
      document.getElementById(`sec-${section.name}`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
    return () => clearTimeout(id);
  }, [route, section]);
  const showAdmin = isOwner || isAdminEmail || !deployed;
  const banned = modRecord?.status === 2;
  const nav = NAV.filter((n) => n.route !== 'admin' || showAdmin);
  return (
    <div className="shell">
      <header className="header">
        <div className="header-in">
          <a className="brand" href="#/home" onClick={(e) => { e.preventDefault(); go('home'); }}>
            <img src={LOGO_IMAGE} alt="LuminaSouls DEX" width={38} height={38}
              style={{ borderRadius: '50%' }} />
            <span>LuminaSouls<small>DEX · Sepolia</small></span>
          </a>
          <nav className="topnav" aria-label="main">
            {nav.filter((n) => n.primary).map((n) => (
              <a key={n.route} href={`#/${n.route}`} className={route === n.route ? 'active' : ''}
                onMouseEnter={() => prefetch(n.route)} onTouchStart={() => prefetch(n.route)} onClick={(e) => { e.preventDefault(); go(n.route); }}>{t(n.key)}</a>
            ))}
          </nav>
          <div className="header-actions">
            <span className="hide-phone"><TestnetBadge /></span>
            <span className="hide-phone"><DemoBadge /></span>
            <span className="net-pill hide-phone"><span className="dot" />Sepolia</span>
            <LanguageSelect />
            {address ? (
              <button className="btn sm" onClick={() => go('wallet')} title={address}>
                <span className="dot" style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--success)', display: 'inline-block' }} />
                <span className="mono">{shortAddr(address)}</span>
              </button>
            ) : (
              <button className="btn primary sm" onClick={() => go('settings')}>
                G&nbsp;{t('googleSignIn')}
              </button>
            )}
            <HamburgerButton onClick={() => setDrawerOpen(true)} />
          </div>
        </div>
      </header>
      <Suspense fallback={null}><WarnedBanner /></Suspense>
      <main className="main">
        <Suspense fallback={<div className="page-loading" aria-busy="true" />}>
        {banned && route !== 'about' && route !== 'info' && route !== 'nft' ? <BannedPage /> : <>
        {route === 'home' && <HomePage />}
        {route === 'trade' && <TradePage />}
        {route === 'pools' && <PoolsPage />}
        {route === 'stake' && <StakePage />}
        {route === 'launch' && <LaunchPage />}
        {route === 'rewards' && <RewardsPage />}
        {route === 'wallet' && <WalletPage />}
        {route === 'about' && <AboutPage />}
        {route === 'admin' && <AdminPage />}
        {route === 'settings' && <SettingsPage />}
        {route === 'info' && <InfoPage />}
        {route === 'nft' && <NftMintPage />}
        {route === 'referral' && <ReferralPage />}
        </>}
        </Suspense>
      </main>
      <footer className="footer">
        <div className="footer-in">
          <div>
            <b>✦ LuminaSouls DEX</b> <TestnetBadge /> <DemoBadge />
            <p className="small muted" style={{ margin: '6px 0 0' }}>{t('footerNote')}</p>
          </div>
          <div className="footer-links">
            <OfficialFooterLinks />
            <a href="#terms" onClick={(e) => { e.preventDefault(); setLegal('terms'); }}>{t('termsTitle')}</a>
            <a href="#privacy" onClick={(e) => { e.preventDefault(); setLegal('privacy'); }}>{t('privacyTitle')}</a>
          </div>
        </div>
      </footer>
      <nav className="tabbar" aria-label="mobile">
        {NAV.filter((n) => n.tab).map((n) => (
          <a key={n.route} href={`#/${n.route}`} className={route === n.route ? 'active' : ''}
            onMouseEnter={() => prefetch(n.route)} onTouchStart={() => prefetch(n.route)} onClick={(e) => { e.preventDefault(); go(n.route); }}>
            <span className="ic" aria-hidden><NavIcon name={n.icon as NavIconName} /></span>{t(n.key)}
          </a>
        ))}
      </nav>
      {legal && (
        <div className="wallet-modal-backdrop" onClick={() => setLegal(null)}>
          <div className="wallet-modal" onClick={(e) => e.stopPropagation()} role="dialog">
            <h2>{legal === 'terms' ? t('termsTitle') : t('privacyTitle')}</h2>
            <p className="muted" style={{ lineHeight: 1.8 }}>
              {legal === 'terms' ? t('termsBody') : t('privacyBody')}
            </p>
            <button className="btn ghost block" onClick={() => setLegal(null)}>{t('close')}</button>
          </div>
        </div>
      )}
      <Drawer open={drawerOpen} onClose={() => setDrawerOpen(false)}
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
