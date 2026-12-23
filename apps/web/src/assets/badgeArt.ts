// Soulbound badge artwork cropped from the official LuminaSouls DEX badge
// sheet (First Day, Week 1..11, Referral 10/50/100/500) + Week 12 made
// in the same style.
//
// The high-quality 768px art is embedded as data URIs in per-badge modules
// under ./badgeArtHq/, each loaded with a dynamic import only when that
// badge is actually shown. Everything ships as text inside lazy JS chunks,
// so no separate binary image files need to be deployed (the previous
// ./badge-images/*.webp static files never reached the domain, which made
// every badge image disappear), and first paint stays fast.
import { useEffect, useState } from 'react';

const LOADERS: Record<string, () => Promise<{ default: string }>> = {
  'first-day': () => import('./badgeArtHq/first-day'),
  'week-1': () => import('./badgeArtHq/week-1'),
  'week-2': () => import('./badgeArtHq/week-2'),
  'week-3': () => import('./badgeArtHq/week-3'),
  'week-4': () => import('./badgeArtHq/week-4'),
  'week-5': () => import('./badgeArtHq/week-5'),
  'week-6': () => import('./badgeArtHq/week-6'),
  'week-7': () => import('./badgeArtHq/week-7'),
  'week-8': () => import('./badgeArtHq/week-8'),
  'week-9': () => import('./badgeArtHq/week-9'),
  'week-10': () => import('./badgeArtHq/week-10'),
  'week-11': () => import('./badgeArtHq/week-11'),
  'week-12': () => import('./badgeArtHq/week-12'),
  'referral-10': () => import('./badgeArtHq/referral-10'),
  'referral-50': () => import('./badgeArtHq/referral-50'),
  'referral-100': () => import('./badgeArtHq/referral-100'),
  'referral-500': () => import('./badgeArtHq/referral-500'),
};

export const isBadgeArtKey = (key: string | null | undefined): key is string =>
  !!key && key in LOADERS;

const cache = new Map<string, string>();

/** Load the high-quality data URI for a badge-art key (cached). */
export function loadBadgeArt(key: string | null | undefined): Promise<string> {
  if (!isBadgeArtKey(key)) return Promise.resolve('');
  const hit = cache.get(key);
  if (hit) return Promise.resolve(hit);
  return LOADERS[key]!()
    .then((m) => { cache.set(key, m.default); return m.default; })
    .catch(() => '');
}

/** React hook: '' until the badge's HQ art chunk arrives, then its data URI.
 *  Pass `enabled=false` to defer loading until the badge is near the viewport. */
export function useBadgeArt(key: string | null | undefined, enabled = true): string {
  const [src, setSrc] = useState(() => (isBadgeArtKey(key) ? cache.get(key) ?? '' : ''));
  useEffect(() => {
    if (!enabled || !isBadgeArtKey(key)) return;
    let live = true;
    void loadBadgeArt(key).then((uri) => { if (live && uri) setSrc(uri); });
    return () => { live = false; };
  }, [key, enabled]);
  return isBadgeArtKey(key) ? (cache.get(key) ?? src) : '';
}
