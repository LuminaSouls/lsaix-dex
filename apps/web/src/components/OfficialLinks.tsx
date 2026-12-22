import { useApp } from '../state/AppContext';
import { OFFICIAL_LINKS, SUPPORT_EMAIL } from '../config';

/** Every official LuminaSouls ecosystem link, in one place.
 *  Used by the drawer, About, Info and the footer. */
export function officialLinkItems(ar: boolean): [string, string][] {
  const L = OFFICIAL_LINKS;
  return [
    [ar ? 'الموقع الرسمي' : 'Official website', L.website],
    [ar ? 'منصة التداول DEX' : 'DEX platform', L.dex],
    ['X — @LuminaSoulsNFT', L.x],
    [ar ? 'إنستجرام — @luminasoulsnft' : 'Instagram — @luminasoulsnft', L.instagram],
    [ar ? 'ديسكورد' : 'Discord', L.discord],
    ['LuminaSouls AI', L.ai],
    [ar ? 'بوت تيليجرام' : 'Telegram bot', L.telegramBot],
    [ar ? 'LS Chat (ويب)' : 'LS Chat (web)', L.lsChat],
    [ar ? 'LS Chat أندرويد (APK)' : 'LS Chat Android (APK)', L.lsChatApk],
    ['LS AI X', L.lsAiXChat],
    ['OpenSea', L.opensea],
    ['GitHub', L.github],
    [`${ar ? 'الدعم' : 'Support'}: ${SUPPORT_EMAIL}`, `mailto:${SUPPORT_EMAIL}`],
    [ar ? 'صفحة الدعم' : 'Support page', L.supportPage],
  ];
}

export function OfficialLinksList({ onOpen }: { onOpen?: () => void }) {
  const { lang } = useApp();
  const items = officialLinkItems(lang === 'ar');
  return (
    <div>
      {items.map(([label, url]) => (
        <a key={url} href={url} target="_blank" rel="noreferrer" onClick={onOpen}
          style={{ display: 'block', padding: '8px 0', borderBottom: '1px solid var(--border)', textDecoration: 'none' }}>
          <span className="row between">
            <b style={{ color: 'var(--text)' }}>{label}</b>
            <span style={{ color: 'var(--gold)', fontWeight: 700 }}>↗</span>
          </span>
          <span className="small muted mono" dir="ltr" style={{ display: 'block', overflowWrap: 'anywhere' }}>
            {url.replace('mailto:', '')}
          </span>
        </a>
      ))}
    </div>
  );
}

/** Compact footer variant: label-only links, wrapping. */
export function OfficialFooterLinks() {
  const { lang } = useApp();
  const items = officialLinkItems(lang === 'ar');
  return (
    <>
      {items.map(([label, url]) => (
        <a key={url} href={url} target="_blank" rel="noreferrer">{label}</a>
      ))}
    </>
  );
}
