import { useEffect, useRef, useState } from 'react';
import { useApp, type Route } from '../state/AppContext';
import { LanguageSelect, NavIcon, TestnetBadge, type NavIconName } from './ui';
import { shortAddr } from '../lib/format';
import type { InfoSection } from '../content/info';
import { useBadgeArt } from '../assets/badgeArt';
import { uidForAddress } from '../lib/uid';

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
 *  open. Admin item is owner-wallet only. */
export function Drawer({ open, onClose, lastKey, onSelect }: {
  open: boolean;
  onClose: () => void;
  lastKey: string | null;
  onSelect: (key: string) => void;
}) {
  const app = useApp();
  const { t, lang, route, section, go, address, isOwner, userProfile } = app;
  const closeRef = useRef<HTMLButtonElement>(null);
  const [showSignOut, setShowSignOut] = useState(false);
  const ar = lang === 'ar';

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
  const showAdmin = isOwner;
  const canSignOut = !!address;

  const main: DrawerItem[] = [
    { key: 'home', icon: 'home', label: t('navHome'), route: 'home', action: () => nav('home', 'home') },
    { key: 'kyc', icon: 'security', label: ar ? 'التحقق من الهوية (KYC)' : 'Identity Verification (KYC)', route: 'settings', section: 'kyc', action: () => nav('kyc', 'settings', 'kyc') },
    { key: 'trade', icon: 'swap', label: t('navTrade'), route: 'trade', action: () => nav('trade', 'trade') },
    { key: 'pools', icon: 'pools', label: t('navPools'), route: 'pools', action: () => nav('pools', 'pools') },
    { key: 'stake', icon: 'stake', label: t('navStake'), route: 'stake', action: () => nav('stake', 'stake') },
    { key: 'futures', icon: 'futures', label: t('navFutures'), route: 'futures', action: () => nav('futures', 'futures') },
    { key: 'launch', icon: 'launch', label: t('navLaunch'), route: 'launch', action: () => nav('launch', 'launch') },
    { key: 'rewards', icon: 'rewards', label: t('navRewards'), route: 'rewards', action: () => nav('rewards', 'rewards') },
    { key: 'referral', icon: 'referral', label: t('inviteFriend'), route: 'referral', action: () => nav('referral', 'referral') },
    { key: 'badges', icon: 'badges', label: t('badges'), route: 'rewards', section: 'badges', action: () => nav('badges', 'rewards', 'badges') },
    { key: 'leaderboard', icon: 'leaderboard', label: t('leaderboard'), route: 'rewards', section: 'leaderboard', action: () => nav('leaderboard', 'rewards', 'leaderboard') },
    { key: 'promo', icon: 'promo', label: t('promoCode'), route: 'rewards', section: 'promo', action: () => nav('promo', 'rewards', 'promo') },
    { key: 'wallet', icon: 'wallet', label: t('navWallet'), route: 'wallet', action: () => nav('wallet', 'wallet') },
    { key: 'portfolio', icon: 'portfolio', label: t('portfolio'), route: 'wallet', section: 'portfolio', action: () => nav('portfolio', 'wallet', 'portfolio') },
    { key: 'history', icon: 'history', label: t('history'), route: 'wallet', section: 'history', action: () => nav('history', 'wallet', 'history') },
    { key: 'faucet', icon: 'faucet', label: t('faucet'), route: 'wallet', section: 'faucet', action: () => nav('faucet', 'wallet', 'faucet') },
  ];
  const infoItems: DrawerItem[] = [
    { key: 'nftmint', icon: 'nft', label: t('nftMint'), route: 'nft', action: () => nav('nftmint', 'nft') },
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
        // Sign-out deletes the wallet from this device, so it always
        // goes through the warning first (Drive backup untouched).
        if (address) setShowSignOut(true);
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
  // bundled high-quality artwork; fall back to ✦.
  const savedAvatar = userProfile.avatarImage || '';
  const badgeKey = savedAvatar.match(/^badge:([a-z0-9-]+)$/i)?.[1]
    || savedAvatar.match(/badge-images\/([a-z0-9-]+)\.webp/i)?.[1]
    || (savedAvatar.includes('badges/first-day') ? 'first-day' : null);
  const badgeAvatar = useBadgeArt(badgeKey);
  const avatarCandidates = [...new Set([
    badgeKey ? badgeAvatar : savedAvatar,
  ].filter(Boolean))];
  const [avatarIdx, setAvatarIdx] = useState(0);
  useEffect(() => { setAvatarIdx(0); }, [userProfile.avatarImage]);
  const avatarSrc = avatarCandidates[avatarIdx];

  const profileName = userProfile.displayName || (address ? shortAddr(address) : t('guestProfile'));
  const profileSub = address
    ? `${t('walletConnected')} · ${shortAddr(address)}` : t('guestProfile');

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
            {address && uidForAddress(address) && (
              <span className="small drawer-sub">
                UID: <b className="mono num" dir="ltr">{uidForAddress(address)}</b>
              </span>
            )}
          </span>
          <button ref={closeRef} className="icon-btn" onClick={onClose} aria-label={t('closeMenu')}>✕</button>
        </div>
        <div className="row wrap" style={{ margin: '10px 0 4px' }}>
          <TestnetBadge />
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
      {showSignOut && (
        <div className="modal-back" onClick={() => setShowSignOut(false)}>
          <div className="modal tx-modal" role="alertdialog" aria-modal="true"
            aria-label={t('signOutLock')} onClick={(e) => e.stopPropagation()}>
            <h2>⚠️ {t('signOutLock')}</h2>
            <p className="small">{ar
              ? 'تسجيل الخروج يحذف المحفظة المفتوحة الآن فقط من هذا الجهاز: نسختها المشفرة وكلمة سرها وبياناتها، وباقي محافظك المحفوظة تبقى كما هي. نسخة Google Drive (إن وجدت) تبقى على Drive ولا تُمس. العودة لهذه المحفظة بعبارة الاسترداد أو المفتاح الخاص أو نسخة Drive — تأكد أنك حافظ عبارة الاسترداد قبل الخروج.'
              : 'Signing out deletes only the currently open wallet from this device: its encrypted copy, password and data. Your other saved wallets stay untouched. Your Google Drive backup (if any) stays on Drive. Return to this wallet with its recovery phrase, private key, or the Drive backup — make sure you have saved the recovery phrase before leaving.'}</p>
            <div className="tx-actions">
              <button className="btn ghost" onClick={() => setShowSignOut(false)}>{t('cancel')}</button>
              <button className="btn danger" onClick={() => {
                setShowSignOut(false);
                onClose();
                app.disconnect();
              }}>{t('signOutLock')}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
