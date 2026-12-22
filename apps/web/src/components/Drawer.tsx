import { useEffect, useRef } from 'react';
import { useApp, type Route } from '../state/AppContext';
import { DemoBadge, LanguageSelect, TestnetBadge } from './ui';
import { shortAddr } from '../lib/format';
import type { InfoSection } from '../content/info';
import { OFFICIAL_LINKS } from '../config';
import { OfficialLinksList } from './OfficialLinks';

interface DrawerItem {
  key: string; icon: string; label: string; route: Route | '';
  section?: string; action: () => void; danger?: boolean; disabled?: boolean;
}

/** Three-line hamburger glyph drawn with spans (not an emoji). */
export function HamburgerButton({ onClick }: { onClick: () => void }) {
  const { t } = useApp();
  return (
    <button className="hamburger" onClick={onClick} aria-label={t('openMenu')} aria-haspopup="dialog">
      <span /><span /><span />
    </button>
  );
}

/** Right-side drawer (slides from the physical right in RTL and LTR alike).
 *  Closes on item tap, backdrop click, and Escape; locks body scroll while
 *  open. Admin item follows the existing nav gating (owner, or the labeled
 *  demo preview before deployment) — never weakened here. */
export function Drawer({ open, onClose, lastKey, onSelect }: {
  open: boolean;
  onClose: () => void;
  lastKey: string | null;
  onSelect: (key: string) => void;
}) {
  const app = useApp();
  const { t, lang, route, section, go, address, isOwner, isAdminEmail, deployed, googleProfile } = app;
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    closeRef.current?.focus();
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', onKey);
      closeRef.current?.blur();
    };
  }, [open, onClose]);

  const nav = (key: string, r: Route, sec?: string) => {
    onSelect(key);
    onClose();
    go(r, sec);
  };
  const info = (key: string, sec: InfoSection) => nav(key, 'info', sec);
  const showAdmin = isOwner || isAdminEmail || !deployed;
  const canSignOut = !!googleProfile || !!address;

  const main: DrawerItem[] = [
    { key: 'home', icon: '⌂', label: t('navHome'), route: 'home', action: () => nav('home', 'home') },
    { key: 'trade', icon: '⇄', label: t('navTrade'), route: 'trade', action: () => nav('trade', 'trade') },
    { key: 'pools', icon: '◉', label: t('navPools'), route: 'pools', action: () => nav('pools', 'pools') },
    { key: 'stake', icon: '♛', label: t('navStake'), route: 'stake', action: () => nav('stake', 'stake') },
    { key: 'launch', icon: '↗', label: `${t('navLaunch')} / ${t('presales')}`, route: 'launch', action: () => nav('launch', 'launch') },
    { key: 'rewards', icon: '★', label: t('navRewards'), route: 'rewards', action: () => nav('rewards', 'rewards') },
    { key: 'referral', icon: '🎁', label: lang === 'ar' ? 'دعوة صديق' : 'Invite a friend', route: 'referral', action: () => nav('referral', 'referral') },
    { key: 'badges', icon: '⬟', label: t('badges'), route: 'rewards', section: 'badges', action: () => nav('badges', 'rewards', 'badges') },
    { key: 'leaderboard', icon: '♜', label: t('leaderboard'), route: 'rewards', section: 'leaderboard', action: () => nav('leaderboard', 'rewards', 'leaderboard') },
    { key: 'checkin', icon: '✓', label: t('dailyCheckin'), route: 'rewards', section: 'checkin', action: () => nav('checkin', 'rewards', 'checkin') },
    { key: 'promo', icon: '◆', label: t('promoCode'), route: 'rewards', section: 'promo', action: () => nav('promo', 'rewards', 'promo') },
    { key: 'wallet', icon: '⬢', label: t('navWallet'), route: 'wallet', action: () => nav('wallet', 'wallet') },
    { key: 'portfolio', icon: '◈', label: t('portfolio'), route: 'wallet', section: 'portfolio', action: () => nav('portfolio', 'wallet', 'portfolio') },
    { key: 'history', icon: '↺', label: t('history'), route: 'wallet', section: 'history', action: () => nav('history', 'wallet', 'history') },
    { key: 'faucet', icon: '≋', label: t('faucet'), route: 'wallet', section: 'faucet', action: () => nav('faucet', 'wallet', 'faucet') },
  ];
  const infoItems: DrawerItem[] = [
    { key: 'nftmint', icon: '♛', label: lang === 'ar' ? 'سك الـNFT' : 'NFT Mint', route: 'nft', action: () => nav('nftmint', 'nft') },
    { key: 'about', icon: '✦', label: t('navAbout'), route: 'about', action: () => nav('about', 'about') },
    { key: 'howto', icon: '◎', label: t('howToUse'), route: 'info', section: 'howto', action: () => info('howto', 'howto') },
    { key: 'links', icon: '⬡', label: t('projectLinks'), route: 'info', section: 'links', action: () => info('links', 'links') },
    { key: 'transparency', icon: '◐', label: t('transparencyFees'), route: 'info', section: 'transparency', action: () => info('transparency', 'transparency') },
    { key: 'security', icon: '⛨', label: t('securityAudit'), route: 'info', section: 'security', action: () => info('security', 'security') },
  ];
  const account: DrawerItem[] = [
    { key: 'settings', icon: '⚙', label: t('navSettings'), route: 'settings', action: () => nav('settings', 'settings') },
    ...(showAdmin
      ? [{ key: 'admin', icon: '⚑', label: t('navAdmin'), route: 'admin' as Route, action: () => nav('admin', 'admin') }]
      : []),
    { key: 'help', icon: '✉', label: t('helpSupport'), route: 'info', section: 'help', action: () => info('help', 'help') },
    {
      key: 'signout', icon: '⏻', label: t('signOutLock'), route: '', danger: true,
      disabled: !canSignOut,
      action: () => {
        onClose();
        if (googleProfile) app.googleSignOut();
        if (address) app.disconnect();
      },
    },
  ];
  const groups: [string, DrawerItem[]][] = [
    [t('drawerMain'), main], [t('drawerInfo'), infoItems], [t('drawerAccount'), account],
  ];
  const isActive = (item: DrawerItem): boolean => {
    if (!item.route || item.route !== route) return false;
    if (item.section) return section?.name === item.section;
    // Primary page item: active unless a section of the same page is targeted.
    return !section || lastKey === item.key;
  };

  const profileName = googleProfile?.name || (address ? shortAddr(address) : t('guestProfile'));
  const profileSub = googleProfile?.email
    || (address ? `${t('walletConnected')} · ${shortAddr(address)}` : t('guestProfile'));

  return (
    <>
      <div className={`drawer-back${open ? ' open' : ''}`} onClick={onClose} aria-hidden={!open} />
      <aside className={`drawer${open ? ' open' : ''}`} role="dialog" aria-modal="true"
        aria-label={t('menu')} aria-hidden={!open}>
        <div className="drawer-head">
          {googleProfile?.picture ? (
            <img onError={(e) => { e.currentTarget.style.display = 'none'; }} src={googleProfile.picture} alt="" width={52} height={52}
              style={{ borderRadius: '50%' }} referrerPolicy="no-referrer" />
          ) : (
            <span className="drawer-avatar" aria-hidden>✦</span>
          )}
          <span className="grow" style={{ minWidth: 0 }}>
            <b className="drawer-name">{profileName}</b>
            <span className="small muted drawer-sub">{profileSub}</span>
          </span>
          <button ref={closeRef} className="icon-btn" onClick={onClose} aria-label={t('closeMenu')}>✕</button>
        </div>
        <div className="row wrap" style={{ margin: '10px 0 4px' }}>
          <TestnetBadge /><DemoBadge />
        </div>
        <div style={{ margin: '8px 0 2px' }}><LanguageSelect /></div>
        <a href={OFFICIAL_LINKS.lsAiXChat} target="_blank" rel="noreferrer" onClick={onClose}
          style={{ display: 'block', marginTop: 12, padding: 14, borderRadius: 16,
            background: 'rgba(245,196,81,0.10)', border: '1px solid var(--gold)', textDecoration: 'none' }}>
          <b style={{ color: 'var(--gold)', fontSize: 16 }}>💬 {t('chatApp')} ↗</b>
          <span className="small muted" style={{ display: 'block', marginTop: 4, lineHeight: 1.6 }}>{t('aboutChatText')}</span>
          <span className="small mono" dir="ltr" style={{ display: 'block', marginTop: 4, color: 'var(--gold)', fontWeight: 700 }}>
            {OFFICIAL_LINKS.lsAiXChat}
          </span>
        </a>
        <div className="drawer-group">{t('officialLinks')}</div>
        <OfficialLinksList onOpen={onClose} />
        <nav aria-label={t('menu')}>
          {groups.map(([title, items]) => (
            <div key={title}>
              <div className="drawer-group">{title}</div>
              {items.map((item) => {
                const active = isActive(item);
                return (
                  <button key={item.key} className={`drawer-item${active ? ' active' : ''}${item.danger ? ' danger' : ''}`}
                    onClick={item.action} disabled={item.disabled}
                    aria-current={active ? 'page' : undefined}>
                    <span className="drawer-ic" aria-hidden>{item.icon}</span>
                    <span className="grow">{item.label}</span>
                    {active && <span className="drawer-dot" aria-hidden>●</span>}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>
      </aside>
    </>
  );
}
