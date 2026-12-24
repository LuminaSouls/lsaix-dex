import { keccak256, hexToBytes, bytesToHex, isAddress, type Address } from 'viem';

/** Short referral code: LS-XXXXXX (6 Crockford base32 chars = 30 bits of
 *  keccak256(address)). A 6-char code cannot encode a 20-byte address, so
 *  resolution uses an on-chain registry: the referrer activates once with
 *  a 0-SOUL transfer to the points contract (the registry sink; see
 *  rewards/onchain fetchReferralRegistry), and clients match the code
 *  against registered senders (+ referrers already in referral records).
 *  Ambiguous matches (30-bit collision) are rejected; the legacy long
 *  LSREF- code and a raw 0x address are still accepted as fallback.
 *  Live registration uses a 0-SOUL ERC20 transfer invitee -> referrer: the
 *  deployed points contract has no referral entrypoint, so the Transfer
 *  event is the on-chain claim record and the owner awards both sides via
 *  the existing awardPoints() after review in Admin. */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const REFERRAL_DEFAULTS = { referrerPoints: 20, inviteePoints: 50 } as const;
export interface ReferralRecord {
  invitee: string; referrer: string; blockNumber?: string; hash?: string; at?: number;
  status: 'pending' | 'approved'; referrerPoints: number; inviteePoints: number;
}
export function referralCodeFor(address: string): string {
  if (!isAddress(address)) return '';
  const h = hexToBytes(keccak256(hexToBytes(address as Address)));
  let out = '';
  for (let i = 0; i < 6; i++) out += ALPHABET[(h[i] ?? 0) & 31];
  return `LS-${out}`;
}
/** Legacy long code (encodes the full address); kept for old links. */
export function legacyReferralCodeFor(address: string): string {
  if (!isAddress(address)) return '';
  const body = hexToBytes(address as Address);
  const check = hexToBytes(keccak256(body))[0] ?? 0;
  const bytes = new Uint8Array([...body, check]);
  let bits = 0; let value = 0; let out = '';
  for (const b of bytes) {
    value = (value << 8) | b; bits += 8;
    while (bits >= 5) { bits -= 5; out += ALPHABET[(value >>> bits) & 31]; }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return `LSREF-${out.replace(/(.{4})/g, '$1-').replace(/-$/, '')}`;
}
/** Normalize a short LS-XXXXXX code, or null if not short-code shaped. */
export function normalizeShortReferralCode(input: string): string | null {
  const raw = (input ?? '').trim().toUpperCase().replace(/^LS-?/, '').replace(/[^0-9A-Z]/g, '')
    .replace(/O/g, '0').replace(/[IL]/g, '1');
  if (raw.length !== 6 || [...raw].some((c) => !ALPHABET.includes(c))) return null;
  return `LS-${raw}`;
}
/** Resolve a short code against candidate addresses (registry senders).
 *  Returns the unique match, or null when none/ambiguous. */
export function resolveShortReferralCode(input: string, candidates: string[]): Address | null {
  const code = normalizeShortReferralCode(input);
  if (!code) return null;
  const matches = [...new Set(candidates.map((a) => a.toLowerCase()))]
    .filter((a) => referralCodeFor(a) === code);
  return matches.length === 1 ? (matches[0] as Address) : null;
}
export const shortReferralCodeMatches = (input: string, candidates: string[]): number => {
  const code = normalizeShortReferralCode(input);
  if (!code) return 0;
  return [...new Set(candidates.map((a) => a.toLowerCase()))]
    .filter((a) => referralCodeFor(a) === code).length;
};
export function referrerFromCode(input: string): Address | null {
  const trimmed = (input ?? '').trim();
  if (isAddress(trimmed)) return trimmed as Address;
  const raw = (input ?? '').trim().toUpperCase().replace(/^LSREF-?/, '').replace(/[^0-9A-Z]/g, '')
    .replace(/O/g, '0').replace(/[IL]/g, '1');
  if (raw.length !== 34) return null;
  let bits = 0; let value = 0; const bytes: number[] = [];
  for (const ch of raw) {
    const v = ALPHABET.indexOf(ch); if (v < 0) return null;
    value = (value << 5) | v; bits += 5;
    if (bits >= 8) { bits -= 8; bytes.push((value >>> bits) & 255); }
  }
  if (bytes.length !== 21) return null;
  const body = new Uint8Array(bytes.slice(0, 20));
  if ((hexToBytes(keccak256(body))[0] ?? 0) !== bytes[20]) return null;
  const address = bytesToHex(body);
  return isAddress(address) ? address : null;
}
export const referralLinkFor = (address: string): string =>
  `https://dex.luminasouls.xyz/#/referral?ref=${encodeURIComponent(referralCodeFor(address))}`;
export const referralReason = (invitee: string, side: 'referrer' | 'invitee'): string =>
  `referral:${side}:${invitee.toLowerCase()}`;

/** Referral NFT badge tiers: at 10/50/100/500 APPROVED referrals the
 *  referrer mints a soulbound ERC1155 badge (LuminaBadges.claim) whose
 *  image is the official soulbound badge artwork (badgeArt). The deployed badges
 *  contract has no referral-count condition, so badges are created by
 *  the admin as ManualWhitelist (condition 6, threshold = tier) and the
 *  admin whitelists referrers who reached the tier (Admin > referrals);
 *  the user then mints it themselves with a Robinhood Chain Testnet transaction. */
export interface ReferralBadgeTier { threshold: number; key: string; image: string }
export const REFERRAL_BADGE_TIERS: ReferralBadgeTier[] = [10, 50, 100, 500].map((threshold) => {
  const key = `referral-${threshold}`;
  return { threshold, key, image: `https://dex.luminasouls.xyz/badge-images/${key}.webp` };
});
export const referralBadgeName = (threshold: number): string =>
  `Referral ${threshold} / شارة إحالات ${threshold}`;
export const referralBadgeMarker = (threshold: number): string => `[referral:${threshold}]`;
export const referralBadgeDescription = (threshold: number): string =>
  `${referralBadgeMarker(threshold)} Minted for ${threshold} approved referrals on LuminaSouls DEX (Robinhood Chain Testnet). / تُسك عند ${threshold} إحالة معتمدة في LuminaSouls DEX.`;
/** Find the on-chain badge for a tier by its marker/name. */
type BadgeMatch = {
  id?: number; owned?: boolean; canClaim?: boolean | null;
  eligible?: boolean | null; whitelisted?: boolean | null; active?: boolean;
};
/** Duplicate badges exist on-chain (setup ran more than once): prefer the
 *  copy the user already owns / can claim, then exact-marker, then newest. */
const pickBadge = <T extends BadgeMatch>(cands: T[], exact: (b: T) => boolean): T | undefined =>
  [...cands].sort((a, b) =>
    Number(b.owned ?? false) - Number(a.owned ?? false)
    || Number(b.canClaim === true) - Number(a.canClaim === true)
    || Number(exact(b)) - Number(exact(a))
    || Number(b.active ?? true) - Number(a.active ?? true)
    || (b.id ?? 0) - (a.id ?? 0))[0];
export function findReferralBadge<T extends { name: string; description: string } & BadgeMatch>(
  badges: T[], threshold: number,
): T | undefined {
  return pickBadge(badges.filter((b) => b.description.includes(referralBadgeMarker(threshold))
    || b.name.startsWith(`Referral ${threshold} `) || b.name === `Referral ${threshold}`),
  (b) => b.description.includes(referralBadgeMarker(threshold)));
}

/** Daily check-in NFT badges: First Day (condition 7 FirstCheckIn) +
 *  Week 1..12 (condition 1 StreakDays, threshold 7/14/.../84). The
 *  deployed LuminaBadges contract checks DailyCheckIn.currentStreak
 *  natively, so NO admin whitelist/approval is needed: mint is locked
 *  until the live streak reaches the tier, and missing a day resets the
 *  streak (eligibility must be rebuilt). Soulbound ERC1155. */
export interface CheckinBadgeTier {
  week: number; threshold: number; conditionType: 7 | 1; key: string; image: string;
}
export const CHECKIN_BADGE_TIERS: CheckinBadgeTier[] = [
  { week: 0, threshold: 1, conditionType: 7, key: 'first-day',
    image: 'https://dex.luminasouls.xyz/badge-images/first-day.webp' },
  ...Array.from({ length: 12 }, (_, i) => ({
    week: i + 1, threshold: (i + 1) * 7, conditionType: 1 as const, key: `week-${i + 1}`,
    image: `https://dex.luminasouls.xyz/badge-images/week-${i + 1}.webp`,
  })),
];
export const checkinBadgeName = (week: number): string =>
  week === 0 ? 'First Day / اليوم الأول' : `Week ${week} / شارة أسبوع ${week}`;
export const checkinBadgeMarker = (week: number): string =>
  week === 0 ? '[checkin:first-day]' : `[checkin:week${week}]`;
export const checkinBadgeDescription = (week: number): string => week === 0
  ? '[checkin:first-day] Minted for your first daily check-in on LuminaSouls DEX (Robinhood Chain Testnet). / تُسك عند أول تسجيل يومي في LuminaSouls DEX.'
  : `${checkinBadgeMarker(week)} Minted for a ${week * 7}-day daily check-in streak (Week ${week}) on LuminaSouls DEX (Robinhood Chain Testnet). / تُسك عند سلسلة تسجيل يومي ${week * 7} يومًا متصلة (أسبوع ${week}).`;
export function findCheckinBadge<T extends { name: string; description: string; conditionType?: number; threshold?: bigint } & BadgeMatch>(
  badges: T[], week: number,
): T | undefined {
  return pickBadge(badges.filter((b) => b.description.includes(checkinBadgeMarker(week))
    || (week === 0 && b.conditionType === 7)
    || (week > 0 && b.conditionType === 1 && b.threshold === BigInt(week * 7))),
  (b) => b.description.includes(checkinBadgeMarker(week)));
}

/** Display a bilingual on-chain badge name in ONE language only. */
export const badgeDisplayName = (name: string, lang: string): string => {
  const parts = name.split(' / ').map((p) => p.trim()).filter(Boolean);
  if (parts.length < 2) return name;
  const ar = parts.find((p) => /[\u0600-\u06ff]/.test(p));
  const en = parts.find((p) => !/[\u0600-\u06ff]/.test(p));
  return lang === 'ar' ? (ar ?? name) : (en ?? name);
};


/** Display a bilingual on-chain badge description in ONE language only:
 *  internal markers ([checkin:week1], [referral:10]) are stripped and the
 *  Arabic or English half is chosen by UI language. A description with no
 *  half in the UI script is hidden rather than mixed into the page. */
export const badgeDisplayDescription = (description: string, lang: string): string => {
  const clean = description.replace(/\[[a-z]+(?::[^\]]*)?\]/gi, ' ').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const parts = clean.split(' / ').map((p) => p.trim()).filter(Boolean);
  const ar = parts.find((p) => /[\u0600-\u06ff]/.test(p));
  const en = parts.find((p) => !/[\u0600-\u06ff]/.test(p));
  if (parts.length < 2) {
    const isAr = /[\u0600-\u06ff]/.test(clean);
    return (lang === 'ar') === isAr ? clean : '';
  }
  return lang === 'ar' ? (ar ?? '') : (en ?? '');
};

/** Official badge-art key for a badge (embedded art beats a broken URI). */
export const badgeArtKey = (b: { name: string; description?: string; conditionType?: number; threshold?: bigint }): string | null => {
  const d = b.description ?? '';
  const ref = d.match(/\[referral:(\d+)\]/) || b.name.match(/Referral (\d+)/);
  if (ref) return `referral-${ref[1]}`;
  if (d.includes('[checkin:first-day]') || b.conditionType === 7) return 'first-day';
  const wk = d.match(/\[checkin:week(\d+)\]/);
  if (wk) return `week-${wk[1]}`;
  if (b.conditionType === 1 && b.threshold && b.threshold % 7n === 0n) {
    const w = Number(b.threshold / 7n);
    if (w >= 1 && w <= 12) return `week-${w}`;
  }
  return null;
};

/** Referral tiers (10/50/100/500) and daily check-in tiers (First Day +
 *  Week 1..12) each have their own dedicated section on the rewards page,
 *  so the Achievement Badges grid must not repeat them: every badge is
 *  shown exactly once per page. Identification mirrors findReferralBadge /
 *  findCheckinBadge (marker, name, or condition+threshold). */
export const hasOwnBadgeSection = (b: {
  name: string; description?: string; conditionType?: number; threshold?: bigint;
}): boolean => badgeArtKey(b) !== null;

/** The setup ran more than once on-chain, so identical badges exist under
 *  several ids. Collapse duplicates so each badge shows exactly once
 *  everywhere (gallery, wallet, profile, referral/check-in tiers),
 *  preferring the copy the user owns / can claim, then active, then newest. */
export function dedupeBadges<T extends {
  id: number; name: string; description?: string; conditionType?: number;
  threshold?: bigint; owned?: boolean; canClaim?: boolean | null;
  eligible?: boolean | null; whitelisted?: boolean | null; active?: boolean;
}>(views: T[]): T[] {
  const rank = (b: T): number =>
    (b.owned ? 16 : 0) + (b.canClaim === true ? 8 : 0)
    + (b.eligible === true ? 4 : 0) + (b.whitelisted === true ? 2 : 0)
    + (b.active ? 1 : 0);
  const best = new Map<string, T>();
  const order: string[] = [];
  for (const b of views) {
    const key = badgeArtKey(b)
      ?? `${b.conditionType ?? ''}|${(b.threshold ?? 0n).toString()}|${b.name.trim().toLowerCase()}`;
    const cur = best.get(key);
    if (!cur) { best.set(key, b); order.push(key); }
    else if (rank(b) > rank(cur) || (rank(b) === rank(cur) && b.id > cur.id)) best.set(key, b);
  }
  return order.map((k) => best.get(k)!);
}
