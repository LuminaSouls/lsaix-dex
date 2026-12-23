/** On-chain layer for LuminaBadges (ERC1155 soulbound achievement badges).
 * Reads via viem public client; writes via the automatic Google wallet after
 * requireTradingWallet() asserts Sepolia (mainnet hard-locked). Claim sends
 * the EXACT claimPriceWei read from the contract. */
import { keccak256, toBytes, type Address, type Hash, type Hex } from 'viem';
import { dedupeBadges } from './referral';

export { dedupeBadges };
import { CONTRACTS, ZERO } from '../config';
import { badgesAbi } from '../abi';
import { safeHttpsUrl, sanitizeText } from './security';
import { publicClient, getWalletClient, requireTradingWallet } from './wallet';
import type { BadgeParams, DemoBadge } from './demo';

export type { BadgeParams };
export interface BadgeView {
  id: number; name: string; description: string; imageURI: string;
  conditionType: number; threshold: bigint; claimPriceWei: bigint;
  maxSupply: bigint; minted: bigint; claimStart: bigint; claimEnd: bigint;
  active: boolean; owned: boolean;
  eligible: boolean | null; canClaim: boolean | null; whitelisted: boolean | null;
  demo: boolean;
}

/** Strictly validated small raster data URI (admin may store one on-chain
 * from the uploader). SVG is excluded (scriptable); https is preferred. */
export const MAX_BADGE_DATA_URI = 20000;
export function safeBadgeImageUri(v: unknown): string {
  if (typeof v === 'string' && v.length <= MAX_BADGE_DATA_URI
    && /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(v.trim())) {
    return v.trim();
  }
  return safeHttpsUrl(v, 1024);
}

/** Metadata hash committed on-chain: keccak256 of the canonical metadata
 * JSON (name/description/image/condition/threshold). Recomputable by anyone. */
export function badgeMetadataHash(p: BadgeParams): Hex {
  return keccak256(toBytes(JSON.stringify({
    name: p.name, description: p.description, image: p.imageURI,
    conditionType: p.conditionType, threshold: p.threshold.toString(),
  })));
}

/** Threshold input decimals by condition type (human -> raw conversion). */
export const thresholdDecimals = (conditionType: number): number =>
  conditionType === 2 ? 6 : conditionType === 3 ? 18 : 0;

export const demoBadgeView = (b: DemoBadge, owned: boolean, eligible: boolean): BadgeView => ({
  id: b.id, name: sanitizeText(b.name, 120), description: sanitizeText(b.description, 400),
  imageURI: safeBadgeImageUri(b.imageURI), conditionType: b.conditionType,
  threshold: BigInt(b.threshold || '0'), claimPriceWei: BigInt(b.claimPriceWei || '0'),
  maxSupply: BigInt(b.maxSupply || '0'), minted: BigInt(b.minted),
  claimStart: BigInt(b.claimStart), claimEnd: BigInt(b.claimEnd),
  active: b.active, owned, eligible, canClaim: null,
  whitelisted: null, demo: true,
});

const read = <T>(functionName: string, args: unknown[] = []): Promise<T> =>
  publicClient.readContract({
    address: CONTRACTS.badges, abi: badgesAbi as never, functionName, args,
  } as never) as Promise<T>;

async function write(functionName: string, args: unknown[], value?: bigint): Promise<Hash> {
  if (CONTRACTS.badges === ZERO) throw new Error('BADGES_NOT_DEPLOYED');
  await requireTradingWallet();
  // Omit `account`: passing the address string makes viem use
  // eth_sendTransaction (node-managed) instead of local signing +
  // eth_sendRawTransaction; the client already carries the local account.
  return getWalletClient().writeContract({
    address: CONTRACTS.badges, abi: badgesAbi as never, functionName, args, value,
  } as never);
}


/** getBadge returns a Badge struct: viem decodes it as a named object.
 *  Normalize to the positional tuple (tolerating an array shape too). */
const badgeTuple = (raw: unknown): unknown[] => {
  if (Array.isArray(raw)) return raw;
  const o = (raw ?? {}) as Record<string, unknown>;
  return [o.name, o.description, o.imageURI, o.metadataHash, o.conditionType,
    o.threshold, o.claimPriceWei, o.maxSupply, o.minted, o.claimStart,
    o.claimEnd, o.active];
};



const MAX_BADGES = 200;
export async function fetchBadges(user: Address | null): Promise<BadgeView[]> {
  if (CONTRACTS.badges === ZERO) throw new Error('BADGES_NOT_DEPLOYED');
  const count = Number(await read<bigint>('badgeCount'));
  const n = Math.min(Number.isFinite(count) ? count : 0, MAX_BADGES);
  const ids = Array.from({ length: n }, (_, i) => i + 1);
  const views = await Promise.all(ids.map(async (id): Promise<BadgeView | null> => {
    try {
      const b = badgeTuple(await read<unknown>('getBadge', [BigInt(id)]));
      const [owned, eligible, canClaim, whitelisted] = user
        ? await Promise.all([
          read<boolean>('hasClaimed', [user, BigInt(id)]).catch(() => false),
          read<boolean>('isEligible', [user, BigInt(id)]).catch(() => null),
          read<boolean>('canClaim', [user, BigInt(id)]).catch(() => null),
          read<boolean>('whitelisted', [BigInt(id), user]).catch(() => null),
        ])
        : [false, null, null, null];
      const balance = user && !owned
        ? await read<bigint>('balanceOf', [user, BigInt(id)]).catch(() => 0n) : 0n;
      return {
        id,
        name: sanitizeText(b[0], 120) || `Badge #${id}`,
        description: sanitizeText(b[1], 400),
        imageURI: safeBadgeImageUri(b[2]),
        conditionType: Math.min(7, Math.max(0, Number(b[4]) || 0)),
        threshold: BigInt(b[5] as bigint), claimPriceWei: BigInt(b[6] as bigint),
        maxSupply: BigInt(b[7] as bigint), minted: BigInt(b[8] as bigint),
        claimStart: BigInt(b[9] as bigint), claimEnd: BigInt(b[10] as bigint),
        active: b[11] === true,
        owned: owned === true || BigInt(balance as bigint) > 0n,
        eligible: typeof eligible === 'boolean' ? eligible : null,
        canClaim: typeof canClaim === 'boolean' ? canClaim : null,
        whitelisted: typeof whitelisted === 'boolean' ? whitelisted : null,
        demo: false,
      };
    } catch { return null; }
  }));
  return dedupeBadges(views.filter((v): v is BadgeView => v !== null));
}

export const claimBadgeOnchain = (id: number, priceWei: bigint) =>
  write('claim', [BigInt(id)], priceWei);

const badgeArgs = (p: BadgeParams): unknown[] => [
  p.name, p.description, p.imageURI, badgeMetadataHash(p), p.conditionType,
  p.threshold, p.claimPriceWei, p.maxSupply, p.claimStart, p.claimEnd, p.active,
];
export const createBadgeOnchain = (p: BadgeParams) => write('createBadge', badgeArgs(p));
export const updateBadgeOnchain = (id: number, p: BadgeParams) =>
  write('updateBadge', [BigInt(id), ...badgeArgs(p)]);
export const setBadgeActiveOnchain = (id: number, active: boolean) =>
  write('setBadgeActive', [BigInt(id), active]);
export const setBadgeWhitelistOnchain = (id: number, users: Address[], allowed: boolean) =>
  write('setWhitelist', [BigInt(id), users, allowed]);
