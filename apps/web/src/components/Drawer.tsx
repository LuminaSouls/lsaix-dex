import { useEffect, useRef, useState } from 'react';
import { useApp, type Route } from '../state/AppContext';
import { DemoBadge, LanguageSelect, NavIcon, TestnetBadge, type NavIconName } from './ui';
import { shortAddr } from '../lib/format';
import type { InfoSection } from '../content/info';
import { useBadgeArt } from '../assets/badgeArt';

interface DrawerItem {
  key: string; icon: NavIconName; label: string; route: Route | '';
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
  const { t, lang, route, section, go, address, isOwner, isAdminEmail, deployed, googleProfile, userProfile } = app;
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
    { key: 'home', icon: 'home', label: t('navHome'), route: 'home', action: () => nav('home', 'home') },
    { key: 'trade', icon: 'swap', label: t('navTrade'), route: 'trade', action: () => nav('trade', 'trade') },
    { key: 'pools', icon: 'pools', label: t('navPools'), route: 'pools', action: () => nav('pools', 'pools') },
    { key: 'stake', icon: 'stake', label: t('navStake'), route: 'stake', action: () => nav('stake', 'stake') },
    { key: 'launch', icon: 'launch', label: t('navLaunch'), route: 'launch', action: () => nav('launch', 'launch') },
    { key: 'rewards', icon: 'rewards', label: t('navRewards'), route: 'rewards', action: () => nav('rewards', 'rewards') },
    { key: 'referral', icon: 'referral', label: lang === 'ar' ? 'دعوة صديق' : 'Invite a friend', route: 'referral', action: () => nav('referral', 'referral') },
    { key: 'badges', icon: 'badges', label: t('badges'), route: 'rewards', section: 'badges', action: () => nav('badges', 'rewards', 'badges') },
    { key: 'leaderboard', icon: 'leaderboard', label: t('leaderboard'), route: 'rewards', section: 'leaderboard', action: () => nav('leaderboard', 'rewards', 'leaderboard') },
    { key: 'checkin', icon: 'checkin', label: t('dailyCheckin'), route: 'rewards', section: 'checkin', action: () => nav('checkin', 'rewards', 'checkin') },
    { key: 'promo', icon: 'promo', label: t('promoCode'), route: 'rewards', section: 'promo', action: () => nav('promo', 'rewards', 'promo') },
    { key: 'wallet', icon: 'wallet', label: t('navWallet'), route: 'wallet', action: () => nav('wallet', 'wallet') },
    { key: 'portfolio', icon: 'portfolio', label: t('portfolio'), route: 'wallet', section: 'portfolio', action: () => nav('portfolio', 'wallet', 'portfolio') },
    { key: 'history', icon: 'history', label: t('history'), route: 'wallet', section: 'history', action: () => nav('history', 'wallet', 'history') },
    { key: 'faucet', icon: 'faucet', label: t('faucet'), route: 'wallet', section: 'faucet', action: () => nav('faucet', 'wallet', 'faucet') },
  ];
  const infoItems: DrawerItem[] = [
    { key: 'nftmint', icon: 'nft', label: lang === 'ar' ? 'سك الرموز غير القابلة للاستبدال' : 'NFT Mint', route: 'nft', action: () => nav('nftmint', 'nft') },
    { key: 'about', icon: 'about', label: t('navAbout'), route: 'about', action: () => nav('about', 'about') },
    { key: 'howto', icon: 'howto', label: t('howToUse'), route: 'info', section: 'howto', action: () => info('howto', 'howto') },
    { key: 'links', icon: 'links', label: t('projectLinks'), route: 'info', section: 'links', action: () => info('links', 'links') },
    { key: 'transparency', icon: 'transparency', label: t('transparencyFees'), route: 'info', section: 'transparency', action: () => info('transparency', 'transparency') },
    { key: 'security', icon: 'security', label: t('securityAudit'), route: 'info', section: 'security', action: () => info('security', 'security') },
  ];
  const account: DrawerItem[] = [
    { key: 'settings', icon: 'settings', label: t('navSettings'), route: 'settings', action: () => nav('settings', 'settings') },
    ...(showAdmin
      ? [{ key: 'admin', icon: 'admin' as NavIconName, label: t('navAdmin'), route: 'admin' as Route, action: () => nav('admin', 'admin') }]
      : []),
    { key: 'help', icon: 'help', label: t('helpSupport'), route: 'info', section: 'help', action: () => info('help', 'help') },
    {
      key: 'signout', icon: 'signout', label: t('signOutLock'), route: '', danger: true,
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

  // Resolve a saved badge-image path (possibly a dead legacy URL) to the
  // bundled high-quality artwork; fall back to the Google picture, then ✦.
  const savedAvatar = userProfile.avatarImage || '';
  const badgeKey = savedAvatar.match(/^badge:([a-z0-9-]+)$/i)?.[1]
    || savedAvatar.match(/badge-images\/([a-z0-9-]+)\.webp/i)?.[1]
    || (savedAvatar.includes('badges/first-day') ? 'first-day' : null);
  const badgeAvatar = useBadgeArt(badgeKey);
  const avatarCandidates = [...new Set([
    badgeKey ? badgeAvatar : savedAvatar,
    googleProfile?.picture || '',
  ].filter(Boolean))];
  const [avatarIdx, setAvatarIdx] = useState(0);
  useEffect(() => { setAvatarIdx(0); }, [userProfile.avatarImage, googleProfile?.picture]);
  const avatarSrc = avatarCandidates[avatarIdx];

  const profileName = userProfile.displayName || googleProfile?.name || (address ? shortAddr(address) : t('guestProfile'));
  const profileSub = googleProfile?.email
    || (address ? `${t('walletConnected')} · ${shortAddr(address)}` : t('guestProfile'));

  return (
    <>
      <div className={`drawer-back${open ? ' open' : ''}`} onClick={onClose} aria-hidden={!open} />
      <aside className={`drawer${open ? ' open' : ''}`} role="dialog" aria-modal="true"
        aria-label={t('menu')} aria-hidden={!open}>
        <div className="drawer-head">
          {avatarSrc ? (
            <img onError={() => setAvatarIdx((i) => i + 1)} src={avatarSrc} alt="" width={52} height={52}
              style={{ display: 'block', flex: '0 0 52px', borderRadius: '50%', objectFit: 'cover', border: '2px solid var(--gold)', background: '#160b2e' }} referrerPolicy="no-referrer" />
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
                    <span className="drawer-ic" aria-hidden><NavIcon name={item.icon} size={21} /></span>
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
