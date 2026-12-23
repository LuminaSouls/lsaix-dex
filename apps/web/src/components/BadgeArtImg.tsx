import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useBadgeArt } from '../assets/badgeArt';
import { BADGE_ART_DATA } from '../assets/badgeArtData';

/** Official badge artwork image: the small embedded copy paints instantly,
 *  then swaps to the high-quality 768px art (lazy chunk, loaded only when
 *  the badge nears the viewport). Falls back to `fallbackSrc` (e.g. the
 *  on-chain imageURI) for badges without official art. */
export function BadgeArtImg({ artKey, fallbackSrc = '', alt, style, width, height, eager = false }: {
  artKey: string | null | undefined;
  fallbackSrc?: string;
  alt: string;
  style?: CSSProperties;
  width?: number;
  height?: number;
  eager?: boolean;
}) {
  const ref = useRef<HTMLImageElement>(null);
  const [near, setNear] = useState(eager);
  useEffect(() => {
    if (near || !ref.current || typeof IntersectionObserver === 'undefined') {
      if (!near && typeof IntersectionObserver === 'undefined') setNear(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => { if (entries.some((e) => e.isIntersecting)) { setNear(true); io.disconnect(); } },
      { rootMargin: '400px' },
    );
    io.observe(ref.current);
    return () => io.disconnect();
  }, [near]);
  const hq = useBadgeArt(artKey, near);
  const [failed, setFailed] = useState(false);
  const src = hq || (artKey ? BADGE_ART_DATA[artKey] : '') || fallbackSrc;
  if (!src || failed) return null;
  return (
    <img ref={ref} src={src} alt={alt} width={width} height={height}
      loading={eager ? 'eager' : 'lazy'} decoding="async" referrerPolicy="no-referrer"
      style={style} onError={() => setFailed(true)} />
  );
}
