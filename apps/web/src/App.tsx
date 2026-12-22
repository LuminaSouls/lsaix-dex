import { useEffect, useState } from 'react';
import { LOGO_IMAGE, OFFICIAL_LINKS } from './config';
import { BannedPage, WarnedBanner } from './pages/Misc';
import type { MsgKey } from './i18n';
import { AppProvider, useApp, type Route } from './state/AppContext';
import { DemoBadge, LanguageSelect, TestnetBadge } from './components/ui';
import { shortAddr } from './lib/format';
import { HomePage, TradePage } from './pages/HomeTrade';
import { PoolsPage, StakePage } from './pages/PoolsStake';
import { LaunchPage, RewardsPage } from './pages/LaunchRewards';
import { AboutPage, AdminPage, SettingsPage, WalletPage } from './pages/Misc';
import { InfoPage } from './pages/Info';
import { Drawer, HamburgerButton } from './components/Drawer';

const NAV: { route: Route; key: MsgKey; icon: string; tab?: boolean; primary?: boolean }[] = [
  { route: 'home', key: 'navHome', icon: '⌂' },
  { route: 'trade', key: 'swap', icon: '⇄', tab: true, primary: true },
  { route: 'pools', key: 'navPools', icon: '◉', tab: true, primary: true },
  { route: 'stake', key: 'navStake', icon: '♛', tab: true, primary: true },
  { route: 'launch', key: 'navLaunch', icon: '↗', tab: true, primary: true },
  { route: 'rewards', key: 'navRewards', icon: '★', tab: true, primary: true },
  { route: 'wallet', key: 'navWallet', icon: '⬢' },
  { route: 'about', key: 'navAbout', icon: 'ℹ' },
  { route: 'admin', key: 'navAdmin', icon: '🛡' },
  { route: 'settings', key: 'navSettings', icon: '⚙' },
];

function Shell() {
  const { t, route, section, go, address, chainId, connect, connecting, disconnect, isOwner, isAdminEmail, deployed, modRecord } = useApp();
  const [walletOpen, setWalletOpen] = useState(false);
  const [agreed, setAgreed] = useState(false);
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
                onClick={(e) => { e.preventDefault(); go(n.route); }}>{t(n.key)}</a>
            ))}
          </nav>
          <div className="header-actions">
            <span className="hide-phone"><TestnetBadge /></span>
            <span className="hide-phone"><DemoBadge /></span>
            <span className="net-pill hide-phone"><span className="dot" />Sepolia</span>
            <LanguageSelect />
            {address ? (
              <button className="btn sm" onClick={() => setWalletOpen(true)}>
                <span className="dot" style={{ width: 8, height: 8, borderRadius: '50%', background: chainId === 11155111 ? 'var(--success)' : 'var(--danger)', display: 'inline-block' }} />
                <span className="mono">{shortAddr(address)}</span>
              </button>
            ) : (
              <button className="btn primary sm" disabled={connecting} onClick={() => setWalletOpen(true)}>
                {connecting ? t('loading') : t('connectWallet')}
              </button>
            )}
            <HamburgerButton onClick={() => setDrawerOpen(true)} />
          </div>
        </div>
      </header>
      <WarnedBanner />
      <main className="main">
        {banned && route !== 'about' && route !== 'info' ? <BannedPage /> : <>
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
        </>}
      </main>
      <footer className="footer">
        <div className="footer-in">
          <div>
            <b>✦ LuminaSouls DEX</b> <TestnetBadge /> <DemoBadge />
            <p className="small muted" style={{ margin: '6px 0 0' }}>{t('footerNote')}</p>
          </div>
          <div className="footer-links">
            <a href={OFFICIAL_LINKS.website} target="_blank" rel="noreferrer">{t('website')}</a>
            <a href={OFFICIAL_LINKS.lsAiXChat} target="_blank" rel="noreferrer">{t('chatApp')}</a>
            <a href={OFFICIAL_LINKS.x} target="_blank" rel="noreferrer">X</a>
            <a href={OFFICIAL_LINKS.discord} target="_blank" rel="noreferrer">{t('discord')}</a>
            <a href={OFFICIAL_LINKS.github} target="_blank" rel="noreferrer">{t('github')}</a>
            <a href="#terms" onClick={(e) => { e.preventDefault(); setLegal('terms'); }}>{t('termsTitle')}</a>
            <a href="#privacy" onClick={(e) => { e.preventDefault(); setLegal('privacy'); }}>{t('privacyTitle')}</a>
          </div>
        </div>
      </footer>
      <nav className="tabbar" aria-label="mobile">
        {NAV.filter((n) => n.tab).map((n) => (
          <a key={n.route} href={`#/${n.route}`} className={route === n.route ? 'active' : ''}
            onClick={(e) => { e.preventDefault(); go(n.route); }}>
            <span className="ic" aria-hidden>{n.icon}</span>{t(n.key)}
          </a>
        ))}
      </nav>
      {walletOpen && (
        <div className="wallet-modal-backdrop" onClick={() => setWalletOpen(false)}>
          <div className="wallet-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={t('connectWallet')}>
            <h2 style={{ textAlign: 'center' }}>{t('connectWallet')}</h2>
            {!address && (
              <label style={{ display: 'flex', gap: 10, alignItems: 'center', cursor: 'pointer' }}>
                <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)}
                  style={{ width: 20, height: 20, accentColor: 'var(--gold)' }} />
                <span>{t('agreeTerms')}</span>
              </label>
            )}
            <div style={{ display: 'flex', gap: 16, justifyContent: 'center' }}>
              <button className="btn ghost sm" onClick={() => setLegal('terms')}>{t('termsTitle')}</button>
              <button className="btn ghost sm" onClick={() => setLegal('privacy')}>{t('privacyTitle')}</button>
            </div>
            {address ? (<>
              <p className="muted" style={{ textAlign: 'center' }}>{t('connected')} · <span className="mono">{address}</span></p>
              <button className="btn block" onClick={() => { disconnect(); setWalletOpen(false); }}>{t('disconnect')}</button>
            </>) : (<>
              {[
                ['🦊', 'MetaMask', 'https://metamask.io/download/'],
                ['⬛', 'OKX Wallet', 'https://www.okx.com/web3'],
                ['🛡', 'Trust Wallet', 'https://trustwallet.com/download'],
                ['🔵', 'Coinbase Wallet', 'https://www.coinbase.com/wallet'],
                ['◆', 'Binance Wallet', 'https://www.binance.com/en/web3wallet'],
              ].map(([glyph, name, url]) => (
                <button key={name} className="wallet-row" disabled={connecting || !agreed}
                  onClick={() => { void connect().then(() => setWalletOpen(false)).catch(() => window.open(url, '_blank')); }}>
                  <span style={{ fontSize: 24 }}>{glyph}</span><b>{name}</b>
                  <span className="muted small">{t('walletInjectedNote')}</span>
                </button>
              ))}
              <div className="wallet-row disabled">
                <span style={{ fontSize: 24 }}>◈</span><b>WalletConnect</b>
                <span className="muted small">{t('walletConnectSoon')}</span>
              </div>
            </>)}
            <button className="btn ghost block" onClick={() => setWalletOpen(false)}>{t('close')}</button>
          </div>
        </div>
      )}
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
