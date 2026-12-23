import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Image, Pressable, Text, View } from 'react-native';
import { isAddress, type Address } from 'viem';
import { useApp } from '../state/AppContext';
import { useTxConfirm } from './TxConfirm';
import { Card, ErrorText, Field, GhostButton, GoldButton, Row, Sub, Title, s } from './ui';
import { colors } from '../theme';
import { fmt, fmtDate, parseAmount } from '../utils/format';
import { boundedInt, sanitizeText } from '../utils/security';
import { badgesDeployed } from '../config/contracts';
import * as ImagePicker from 'expo-image-picker';
import {
  demoBadgeView, fetchBadges, safeBadgeImageUri, thresholdDecimals,
  type BadgeParams, type BadgeView,
} from '../chain/badges';
import { demoBadgeEligible, demoBadgeProgress } from '../chain/demo';
import type { Dict } from '../i18n';
import { CheckinBadges, ReferralBadges } from './Referral';
import { badgeArtKey, badgeDisplayDescription, badgeDisplayName, hasOwnBadgeSection } from '../chain/referral';
import { BADGE_ART } from './badgeArt';
import { useGridLayout } from './useGridLayout';

export interface BadgeStats {
  points: bigint; streak: number; totalCheckIns: number; volumeRaw: bigint;
}

const condLabels = (t: Dict): string[] => [
  t.condPoints, t.condStreak, t.condVolume, t.condStake,
  t.condPresale, t.condLeaderboard, t.condManual, t.condFirstCheckin,
];
const condUnits = (t: Dict): string[] => [
  t.pts, t.day, 'tUSDC', 'SOUL', '', '', '', '',
];
const condHints = (t: Dict): string[] => [
  t.badgeThresholdHintPoints, t.badgeThresholdHintDays, t.badgeThresholdHintVolume,
  t.badgeThresholdHintStake, t.badgeThresholdHintPresale, t.badgeThresholdHintRank,
  t.badgeThresholdHintNone, t.badgeThresholdHintNone,
];

function conditionText(t: Dict, b: BadgeView): string {
  const label = condLabels(t)[b.conditionType] ?? '';
  if (b.conditionType === 6 || b.conditionType === 7) return label;
  if (b.conditionType === 5) return b.threshold > 0n ? `${label} · ≤ ${b.threshold.toString()}` : label;
  const dec = thresholdDecimals(b.conditionType);
  const target = b.conditionType === 4 && b.threshold === 0n ? 1n : b.threshold;
  return `${label}: ${fmt(target, dec, dec ? 4 : 0)} ${condUnits(t)[b.conditionType]}`.trim();
}
const priceText = (t: Dict, b: BadgeView): string =>
  b.claimPriceWei === 0n ? t.badgeFree : `${fmt(b.claimPriceWei, 18, 6)} Sepolia ETH`;
function windowText(t: Dict, b: BadgeView): string {
  const start = Number(b.claimStart); const end = Number(b.claimEnd);
  if (!start && !end) return t.badgeWindowOpen;
  const parts: string[] = [];
  if (start) parts.push(`${t.badgeStarts}: ${fmtDate(start * 1000)}`);
  parts.push(end ? `${t.badgeEnds}: ${fmtDate(end * 1000)}` : t.badgeNoEnd);
  return parts.join(' · ');
}
export function badgeErrorText(t: Dict, msg: string): string {
  if (msg.includes('BADGE_ALREADY') || /already.*claim/i.test(msg)) return t.badgeAlreadyClaimed;
  if (msg.includes('BADGE_NOT_ELIGIBLE') || /not eligible/i.test(msg)) return t.badgeNotEligible;
  if (msg.includes('BADGE_SOLD_OUT') || /sold out|max supply/i.test(msg)) return t.badgeSoldOut;
  if (msg.includes('BADGE_INACTIVE') || /not active|inactive|paused/i.test(msg)) return t.badgeInactive;
  if (msg.includes('BADGE_NOT_STARTED') || /not started/i.test(msg)) return t.badgeNotStarted;
  if (msg.includes('BADGE_ENDED') || /ended|expired/i.test(msg)) return t.badgeEnded;
  if (msg.includes('BANNED') || /banned/i.test(msg)) return t.bannedTitle;
  if (msg.includes('INSUFFICIENT')) return t.insufficient;
  if (msg.includes('BADGES_NOT_DEPLOYED')) return t.badgeNotDeployed;
  if (msg.includes('ADMIN_ONLY')) return t.adminLocked;
  if (msg.includes('WALLET_LOCKED')) return t.badgeConnectFirst;
  return msg.length > 180 ? `${t.badgeClaimFailed}: ${msg.slice(0, 180)}…` : msg;
}

/** Badge artwork, exactly like the website (apps/web Badges.tsx /
 *  Misc.tsx): full-width square box (aspectRatio 1, maxHeight 320),
 *  `contain` so the portrait art is never cropped or squeezed, official
 *  bundled artwork first (like web BadgeArtImg), on-chain URI fallback.
 *  No fixed height: width + height + aspectRatio together is what let
 *  the box go tall-and-narrow instead of square. */
function BadgeImage({ b, radius = 14, bordered = true }: {
  b: BadgeView; radius?: number; bordered?: boolean;
}) {
  const { lang } = useApp();
  const artKey = badgeArtKey(b);
  const uri = safeBadgeImageUri(b.imageURI);
  const [stage, setStage] = useState(0); // 0 official art, 1 on-chain URI, 2 placeholder
  const style = {
    width: '100%' as const, aspectRatio: 1, maxHeight: 320, borderRadius: radius,
    ...(bordered ? {
      borderColor: b.owned ? colors.gold : colors.borderSoft,
      borderWidth: b.owned ? 2 : 1,
    } : {}),
    backgroundColor: colors.bg2,
  };
  if (artKey && BADGE_ART[artKey] && stage === 0) {
    return <Image source={BADGE_ART[artKey]} style={style} resizeMode="contain"
      onError={() => setStage(1)} accessibilityLabel={badgeDisplayName(b.name, lang)} />;
  }
  if (uri && stage <= 1) {
    return <Image source={{ uri }} style={style} resizeMode="contain"
      onError={() => setStage(2)} accessibilityLabel={badgeDisplayName(b.name, lang)} />;
  }
  return (
    <View style={{ ...style, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: colors.gold, fontSize: 56, fontWeight: '900' }}>⬟</Text>
      <Text style={{ color: colors.muted, fontSize: 12 }}>LuminaSouls</Text>
    </View>
  );
}

/** Website `.kv` row: label/value, dashed bottom border, 8px padding, 13px. */
function Kv({ k, v, rtl, gold }: { k: string; v: string; rtl: boolean; gold?: boolean }) {
  return (
    <View style={{
      flexDirection: rtl ? 'row-reverse' : 'row', flexWrap: 'wrap',
      justifyContent: 'space-between', gap: 12, paddingVertical: 8,
      borderBottomWidth: 1, borderBottomColor: colors.borderSoft, borderStyle: 'dashed',
    }}>
      <Text style={{ color: colors.muted, fontSize: 13, lineHeight: 20, flexShrink: 1, minWidth: 0 }}>{k}</Text>
      <Text style={{
        color: gold ? colors.gold : colors.text, fontSize: 13, lineHeight: 20,
        fontWeight: '700', flexShrink: 1, minWidth: 0, textAlign: rtl ? 'left' : 'right',
      }}>{v}</Text>
    </View>
  );
}

/** Wallet NFTs section: ONLY the badges this wallet has actually minted
 * (owned), with their artwork — locked/unclaimed badges never show here.
 * Demo mode reads the labeled local simulator; on-chain mode reads
 * LuminaBadges via fetchBadges and filters on `owned`. */
export function OwnedNfts() {
  const app = useApp(); const { t, rtl } = app;
  const [chain, setChain] = useState<BadgeView[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const onChain = !app.demoMode && badgesDeployed;
  const load = useCallback(async () => {
    if (!onChain) return;
    setLoading(true);
    try { setChain(await fetchBadges(app.address)); setErr(null); }
    catch (e) { setErr(badgeErrorText(t, e instanceof Error ? e.message : String(e))); }
    finally { setLoading(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onChain, app.address]);
  useEffect(() => { void load(); }, [load, app.activity.length]);

  const demo = app.demo;
  const owned: BadgeView[] = (app.demoMode && demo
    ? demo.badges.list.map((b) => demoBadgeView(
      b, demo.badges.owned.includes(b.id), demoBadgeEligible(demo, b, app.address)))
    : (chain ?? [])).filter((b) => b.owned);
  // Website wallet grid: repeat(auto-fill, minmax(min(140px,100%),1fr)), gap 12.
  const grid = useGridLayout({ gap: 12, minItem: 140 });
  return (
    <>
      <Row><Title>{t.walletNftsTitle}</Title>
        {onChain && <GhostButton label={t.refresh} onPress={() => void load()} />}</Row>
      <Sub>{t.badgeWalletNote}{app.demoMode ? ` (${t.simulated})` : ''}</Sub>
      {app.demoMode && <Sub>✦ {t.badgeDemoNote}</Sub>}
      {!app.demoMode && !badgesDeployed && <Sub>{t.badgeNotDeployed}</Sub>}
      {loading && <ActivityIndicator color={colors.gold} />}
      <ErrorText text={err} />
      {!loading && owned.length === 0 && (app.demoMode || badgesDeployed) && (
        <Sub>{t.walletNftsEmpty}</Sub>
      )}
      {owned.length > 0 && (
        <View onLayout={grid.onLayout} style={{
          flexDirection: rtl ? 'row-reverse' : 'row', flexWrap: 'wrap', gap: 12, alignItems: 'flex-start',
        }}>
          {owned.map((b) => (
            <View key={b.id} style={{
              width: grid.itemWidth, padding: 10, borderRadius: 24, gap: 0,
              backgroundColor: colors.card, borderWidth: 1, borderColor: colors.gold,
            }}>
              <BadgeImage b={b} radius={10} bordered={false} />
              <Text style={{
                color: colors.text, fontWeight: '700', fontSize: 13, marginTop: 8,
                textAlign: rtl ? 'right' : 'left',
              }}>{badgeDisplayName(b.name, app.lang)}</Text>
              <Text style={{
                color: colors.muted, fontSize: 12,
                textAlign: rtl ? 'right' : 'left',
              }}>#{b.id} · {t.badgeOwned}{b.demo ? ` · ${t.demo}` : ''}</Text>
            </View>
          ))}
        </View>
      )}
    </>
  );
}

/** Badges gallery (Rewards section; drawer deep-links here). Demo mode reads
 * the labeled local simulator; on-chain mode reads LuminaBadges via viem. */
export function BadgesGallery({ stats }: { stats: BadgeStats }) {
  const app = useApp(); const { t } = app;
  const tx = useTxConfirm();
  const [chain, setChain] = useState<BadgeView[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const onChain = !app.demoMode && badgesDeployed;
  const load = useCallback(async () => {
    if (!onChain) return;
    setLoading(true);
    try { setChain(await fetchBadges(app.address)); setErr(null); }
    catch (e) { setErr(badgeErrorText(t, e instanceof Error ? e.message : String(e))); }
    finally { setLoading(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onChain, app.address]);
  useEffect(() => { void load(); }, [load, app.activity.length]);

  const demo = app.demo;
  const badges: BadgeView[] = app.demoMode && demo
    ? demo.badges.list.map((b) => demoBadgeView(
      b, demo.badges.owned.includes(b.id), demoBadgeEligible(demo, b, app.address)))
    : (chain ?? []);
  const progressOf = (b: BadgeView): { current: bigint; target: bigint } | null => {
    if (app.demoMode && demo) {
      const db = demo.badges.list.find((x) => x.id === b.id);
      return db ? demoBadgeProgress(demo, db) : null;
    }
    switch (b.conditionType) {
      case 0: return { current: stats.points, target: b.threshold };
      case 1: return { current: BigInt(stats.streak), target: b.threshold };
      case 2: return { current: stats.volumeRaw, target: b.threshold };
      case 7: return { current: BigInt(stats.totalCheckIns), target: 1n };
      default: return null; // stake/presale/whitelist: contract isEligible decides
    }
  };
  // Referral + daily check-in tiers render once in their own sections
  // below; the Achievement list shows only the remaining badges.
  const achievementBadges = badges.filter((b) => !hasOwnBadgeSection(b));
  const locked = app.chainId === 1;
  const banned = app.modRecord?.status === 2;
  const nowSec = Math.floor(Date.now() / 1000);

  const claim = (b: BadgeView) => {
    tx.confirm({
      title: `${t.badgeClaim} — ${badgeDisplayName(b.name, app.lang)}`,
      rows: [[t.badgePrice, priceText(t, b)]],
      platformFeeSoul: null,
      networkFee: app.demoMode ? '~0.0003 Sepolia ETH' : t.gasPaidInEth,
      total: priceText(t, b),
      action: async () => { setBusyId(b.id); try { await app.doClaimBadge(b.id, b.claimPriceWei); } finally { setBusyId(null); } },
      after: () => { setMsg(`${t.badgeClaimSuccess}${app.demoMode ? ` (${t.simulated})` : ''}`); void load(); },
    });
  };

  // Website achievement grid: repeat(auto-fill, minmax(min(300px,100%),1fr)), gap 16.
  const grid = useGridLayout({ gap: 16, minItem: 300 });
  return (
    <Card>
      <Row><Title>⬟ {t.badgesTitle}</Title>
        {!app.demoMode && badgesDeployed && <GhostButton label={t.refresh} onPress={() => void load()} />}</Row>
      <Sub>{t.badgesSub}</Sub>
      {app.demoMode && <Sub>✦ {t.badgeDemoNote}</Sub>}
      {!app.demoMode && !badgesDeployed && <Sub>{t.badgeNotDeployed}</Sub>}
      {!app.demoMode && badgesDeployed && !app.unlocked && <Sub>{t.badgeConnectFirst}</Sub>}
      {loading && <ActivityIndicator color={colors.gold} />}
      <ErrorText text={err} />
      {msg && <Text style={{ color: colors.success, fontWeight: '800' }}>{msg}</Text>}
      {tx.element}
      {badges.length === 0 && !loading && <Sub>{t.badgeNoBadges}</Sub>}
      {achievementBadges.length > 0 && (
      <View onLayout={grid.onLayout} style={{
        flexDirection: app.rtl ? 'row-reverse' : 'row', flexWrap: 'wrap', gap: 16, alignItems: 'flex-start',
      }}>
      {achievementBadges.map((b) => {
        const soldOut = b.maxSupply > 0n && b.minted >= b.maxSupply;
        const notStarted = b.claimStart > 0n && BigInt(nowSec) < b.claimStart;
        const ended = b.claimEnd > 0n && BigInt(nowSec) > b.claimEnd;
        const eligible = b.eligible === true;
        const claimable = !b.owned && b.active && !soldOut && !notStarted && !ended
          && eligible && b.canClaim !== false && !locked && !banned;
        const stateLabel = b.owned ? t.badgeOwned
          : !b.active ? t.badgeInactive
            : soldOut ? t.badgeSoldOut
              : notStarted ? t.badgeNotStarted
                : ended ? t.badgeEnded
                  : eligible ? t.badgeEligible : t.badgeLocked;
        const prog = progressOf(b);
        const pct = prog && prog.target > 0n
          ? Math.min(100, Number((prog.current * 10000n) / prog.target) / 100) : null;
        const dec = thresholdDecimals(b.conditionType);
        return (
          <Card key={b.id} style={{ width: grid.itemWidth, ...(b.owned ? { borderColor: colors.gold, borderWidth: 2 } : {}) }}>
            <BadgeImage b={b} />
            <Row>
              <Text style={{ color: colors.text, fontSize: 17, fontWeight: '700', flex: 1 }}>{badgeDisplayName(b.name, app.lang)}</Text>
              <Text style={{
                color: b.owned || eligible ? colors.goldText : colors.warn, fontWeight: '700',
                fontSize: 12, lineHeight: 18, textAlign: 'center',
                backgroundColor: b.owned || eligible ? colors.gold : 'rgba(255,210,122,0.08)',
                borderColor: b.owned || eligible ? colors.gold : 'rgba(255,210,122,0.45)', borderWidth: 1,
                borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3, overflow: 'hidden',
              }}>{stateLabel}</Text>
            </Row>
            {!!badgeDisplayDescription(b.description, app.lang) && <Sub>{badgeDisplayDescription(b.description, app.lang)}</Sub>}
            {b.demo && <Sub>✦ {t.demo}{b.id > 1 ? ` · ${t.badgeDemoExample}` : ''}</Sub>}
            <View style={{ gap: 0 }}>
            <Kv k={t.badgeCondition} v={conditionText(t, b)} rtl={app.rtl} />
            {prog && pct !== null && !b.owned && (
              <>
                <Text style={[s.label, { marginTop: 8, marginBottom: 4 }]}>{t.badgeProgress}: {fmt(prog.current, dec, dec ? 2 : 0)}
                  {' / '}{fmt(prog.target, dec, dec ? 2 : 0)} {condUnits(t)[b.conditionType]}</Text>
                <View style={{
                  height: 10, borderRadius: 999, backgroundColor: colors.bg2, overflow: 'hidden',
                }}>
                  <View style={{ width: `${pct}%`, height: '100%', backgroundColor: colors.gold }} />
                </View>
              </>
            )}
            <Kv k={t.badgePrice} v={priceText(t, b)} rtl={app.rtl} gold />
            <Kv k={t.badgeSupply} rtl={app.rtl}
              v={`${t.badgeMinted}: ${b.minted.toString()} / ${b.maxSupply === 0n ? `∞ ${t.badgeUnlimited}` : b.maxSupply.toString()}${b.maxSupply > 0n ? ` · ${t.badgeRemaining}: ${(b.maxSupply > b.minted ? b.maxSupply - b.minted : 0n).toString()}` : ''}`} />
            <Kv k={t.badgeWindow} v={windowText(t, b)} rtl={app.rtl} />
            </View>
            <Sub>⬟ {t.badgeSoulbound}</Sub>
            {!b.owned && (
              <GoldButton busy={busyId === b.id} disabled={!claimable}
                label={locked ? t.mainnetLocked
                  : banned ? t.bannedTitle
                    : `${t.badgeClaim} · ${priceText(t, b)}`}
                onPress={() => claim(b)} />
            )}
          </Card>
        );
      })}
      </View>
      )}
      <CheckinBadges streak={stats.streak} totalCheckIns={stats.totalCheckIns} />
      <ReferralBadges />
    </Card>
  );
}

const dateToSec = (v: string, endOfDay: boolean): bigint | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v.trim());
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const ms = Date.UTC(y, mo - 1, d);
  const dt = new Date(ms);
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return BigInt(Math.floor(ms / 1000) + (endOfDay ? 86399 : 0));
};
const secToDate = (sec: bigint): string =>
  sec === 0n ? '' : new Date(Number(sec) * 1000).toISOString().slice(0, 10);
const amountPattern = /^\d+(\.\d+)?$|^\.\d+$/;

/** Admin badge manager. Rendered only inside the gated Admin screen; writes
 * additionally pass requireAdmin() in AppContext (owner wallet / demo). */
export function BadgeAdminManager() {
  const app = useApp(); const { t } = app;
  const tx = useTxConfirm();
  const [chain, setChain] = useState<BadgeView[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [name, setName] = useState(''); const [desc, setDesc] = useState('');
  const [imageUrl, setImageUrl] = useState(''); const [keptImage, setKeptImage] = useState('');
  const [cond, setCond] = useState(7); const [threshold, setThreshold] = useState('0');
  const [price, setPrice] = useState('0.001'); const [maxSupply, setMaxSupply] = useState('0');
  const [startDate, setStartDate] = useState(''); const [endDate, setEndDate] = useState('');
  const [active, setActive] = useState(true);
  const [wlBadgeId, setWlBadgeId] = useState<number | null>(null);
  const [wlText, setWlText] = useState('');
  const locked = app.chainId === 1;
  const onChain = !app.demoMode && badgesDeployed;

  const load = useCallback(async () => {
    if (!onChain) return;
    try { setChain(await fetchBadges(app.address)); }
    catch (e) { setErr(badgeErrorText(t, e instanceof Error ? e.message : String(e))); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onChain, app.address]);
  useEffect(() => { void load(); }, [load, app.activity.length]);

  const demo = app.demo;
  const badges: BadgeView[] = app.demoMode && demo
    ? demo.badges.list.map((b) => demoBadgeView(b, demo.badges.owned.includes(b.id), false))
    : (chain ?? []);

  const run = (fn: () => Promise<void>, okMsg: string, after?: () => void) => {
    setErr(null); setMsg(null);
    tx.confirm({ title: t.badgesTitle, rows: [[t.badgesTitle, okMsg]],
      platformFeeSoul: null,
      networkFee: app.demoMode ? '~0.0003 Sepolia ETH' : t.gasPaidInEth,
      action: async () => { setBusy(true); try { await fn(); } finally { setBusy(false); } },
      after: () => { setMsg(`${okMsg}${app.demoMode ? ` (${t.simulated})` : ''}`); after?.(); void load(); } });
  };
  const resetForm = () => {
    setEditingId(null); setName(''); setDesc(''); setImageUrl(''); setKeptImage('');
    setCond(7); setThreshold('0'); setPrice('0.001'); setMaxSupply('0');
    setStartDate(''); setEndDate(''); setActive(true);
  };
  const startEdit = (b: BadgeView) => {
    setEditingId(b.id); setName(b.name); setDesc(b.description);
    if (b.imageURI.startsWith('data:')) { setKeptImage(b.imageURI); setImageUrl(''); }
    else { setKeptImage(''); setImageUrl(b.imageURI); }
    setCond(b.conditionType);
    setThreshold(fmt(b.threshold, thresholdDecimals(b.conditionType), 18));
    setPrice(fmt(b.claimPriceWei, 18, 18)); setMaxSupply(b.maxSupply.toString());
    setStartDate(secToDate(b.claimStart)); setEndDate(secToDate(b.claimEnd));
    setActive(b.active); setErr(null); setMsg(null);
  };
  const buildParams = (): BadgeParams | null => {
    const cleanName = sanitizeText(name, 80);
    const imageURI = imageUrl.trim() ? safeBadgeImageUri(imageUrl.trim()) : keptImage;
    const dec = thresholdDecimals(cond);
    const thrRaw = cond === 6 || cond === 7 ? 0n
      : amountPattern.test(threshold.trim()) ? parseAmount(threshold.trim(), dec) : -1n;
    const priceRaw = amountPattern.test(price.trim()) ? parseAmount(price.trim(), 18) : -1n;
    const maxRaw = maxSupply.trim() === '' ? 0 : boundedInt(maxSupply, 0, 1_000_000);
    const start = startDate.trim() ? dateToSec(startDate, false) : 0n;
    const end = endDate.trim() ? dateToSec(endDate, true) : 0n;
    if (!cleanName || (imageUrl.trim() && !imageURI) || thrRaw < 0n || priceRaw < 0n
      || priceRaw > 10n ** 19n || Number.isNaN(maxRaw) || start === null || end === null
      || (end !== 0n && start !== 0n && end <= start)
      || (cond <= 3 && thrRaw === 0n)) return null;
    return {
      name: cleanName, description: sanitizeText(desc, 280), imageURI,
      conditionType: cond, threshold: thrRaw, claimPriceWei: priceRaw,
      maxSupply: BigInt(maxRaw), claimStart: start, claimEnd: end, active,
    };
  };
  const submit = () => {
    const p = buildParams();
    if (!p) { setErr(t.badgeInvalidForm); return; }
    const summary = `${p.name}\n${t.badgeCondition}: ${condLabels(t)[p.conditionType]}`
      + `\n${t.badgePrice}: ${p.claimPriceWei === 0n ? t.badgeFree : `${fmt(p.claimPriceWei, 18, 6)} Sepolia ETH`}`
      + `\n${t.badgeSupply}: ${p.maxSupply === 0n ? t.badgeUnlimited : p.maxSupply.toString()}`
      + `\n${t.badgeImageNote}`;
    Alert.alert(editingId ? t.badgeConfirmEdit : t.badgeConfirmCreate, summary, [
      { text: t.cancel, style: 'cancel' },
      {
        text: t.confirm,
        onPress: () => run(
          () => (editingId ? app.doUpdateBadge(editingId, p) : app.doCreateBadge(p)),
          editingId ? t.badgeUpdated : t.badgeCreated, resetForm),
      },
    ]);
  };
  const whitelist = (allowed: boolean) => {
    if (wlBadgeId === null) return;
    const tokens = wlText.split(/[\s,]+/).filter(Boolean);
    if (!tokens.length || tokens.some((x) => !isAddress(x))) { setErr(t.badgeInvalidAddresses); return; }
    run(() => app.doSetBadgeWhitelist(wlBadgeId, tokens as Address[], allowed),
      t.badgeWhitelistDone, () => setWlText(''));
  };
  const previewUri = safeBadgeImageUri(imageUrl.trim()) || keptImage;
  const pickImage = async () => {
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) { setErr(t.badgeImageTooLarge); return; }
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1],
        quality: 0.35, base64: true,
      });
      const asset = res.canceled ? null : res.assets?.[0];
      if (!asset?.base64) return;
      const mime = asset.mimeType && /^image\/(png|jpeg|webp|gif)$/.test(asset.mimeType)
        ? asset.mimeType : 'image/jpeg';
      const dataUri = `data:${mime};base64,${asset.base64}`;
      // On-chain storage limit: tiny images only; bigger art goes via https URL.
      if (!safeBadgeImageUri(dataUri)) { setErr(t.badgeImageTooLarge); return; }
      setKeptImage(dataUri); setImageUrl(''); setErr(null); setMsg(t.badgeImageUploadNote);
    } catch { setErr(t.badgeInvalidForm); }
  };

  return (
    <Card>
      <Row><Title>⬟ {t.badgeAdminTitle}{app.demoMode ? ` (${t.demo})` : ''}</Title>
        {onChain && <GhostButton label={t.refresh} onPress={() => void load()} />}</Row>
      {app.demoMode && <Sub>✦ {t.badgeDemoNote}</Sub>}
      {!app.demoMode && !badgesDeployed && <Sub>{t.badgeNotDeployed}</Sub>}
      <ErrorText text={err} />
      {msg && <Text style={{ color: colors.success, fontWeight: '800' }}>{msg}</Text>}

      <Title>{editingId ? `${t.badgeEditing} #${editingId}` : t.badgeCreate}</Title>
      <Text style={s.label}>{t.badgeName}</Text>
      <Field value={name} onChangeText={setName} maxLength={80} />
      <Text style={s.label}>{t.badgeDesc}</Text>
      <Field value={desc} onChangeText={setDesc} maxLength={280} multiline />
      <Text style={s.label}>{t.badgeImageUrl}</Text>
      <Field value={imageUrl} onChangeText={setImageUrl} placeholder="https://…"
        autoCapitalize="none" autoCorrect={false} maxLength={1024} />
      <Sub>{t.badgeImageNote}</Sub>
      <GhostButton label={`⬆ ${t.badgeImageUpload}`} onPress={() => void pickImage()} />
      {!!previewUri && (
        <Image source={{ uri: previewUri }} resizeMode="contain" accessibilityLabel={name || t.badges}
          style={{
            width: '100%', maxWidth: 320, aspectRatio: 1, maxHeight: 320,
            alignSelf: app.rtl ? 'flex-end' : 'flex-start',
            borderRadius: 14, borderColor: colors.goldDark, borderWidth: 1, backgroundColor: colors.bg2,
          }} />
      )}
      <Text style={s.label}>{t.badgeConditionType}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {condLabels(t).map((label, i) => (
          <Pressable key={label} onPress={() => setCond(i)} accessibilityRole="button"
            accessibilityState={{ selected: cond === i }}
            style={{
              borderColor: cond === i ? colors.gold : colors.border, borderWidth: 1,
              backgroundColor: cond === i ? 'rgba(245,196,81,0.16)' : colors.bg2,
              borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8, maxWidth: '100%', flexShrink: 1,
            }}>
            <Text style={{ color: cond === i ? colors.gold : colors.text, fontWeight: '700', fontSize: 13, lineHeight: 18, flexShrink: 1 }}>
              {i}. {label}
            </Text>
          </Pressable>
        ))}
      </View>
      <Text style={s.label}>{t.badgeThreshold} ({condHints(t)[cond]})</Text>
      <Field value={threshold} onChangeText={setThreshold} keyboardType="decimal-pad"
        editable={cond !== 6 && cond !== 7} />
      <Text style={s.label}>{t.badgePriceEth}</Text>
      <Field value={price} onChangeText={setPrice} keyboardType="decimal-pad" />
      <Text style={s.label}>{t.badgeMaxSupply}</Text>
      <Field value={maxSupply} onChangeText={setMaxSupply} keyboardType="number-pad" />
      <Text style={s.label}>{t.badgeClaimStart}</Text>
      <Field value={startDate} onChangeText={setStartDate} placeholder="2026-12-22"
        autoCapitalize="none" autoCorrect={false} maxLength={10} />
      <Text style={s.label}>{t.badgeClaimEnd}</Text>
      <Field value={endDate} onChangeText={setEndDate} placeholder="2027-01-22"
        autoCapitalize="none" autoCorrect={false} maxLength={10} />
      <Pressable onPress={() => setActive(!active)} accessibilityRole="switch"
        accessibilityState={{ checked: active }}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 }}>
        <View style={{
          width: 26, height: 26, borderRadius: 8, alignItems: 'center', justifyContent: 'center',
          borderColor: colors.gold, borderWidth: 1,
          backgroundColor: active ? colors.gold : colors.bg2,
        }}>
          <Text style={{ color: colors.goldText, fontWeight: '900' }}>{active ? '✓' : ''}</Text>
        </View>
        <Text style={s.value}>{t.badgeActiveToggle}: {active ? t.active : t.badgeInactive}</Text>
      </Pressable>
      <GoldButton busy={busy} disabled={locked || (!app.demoMode && !badgesDeployed)}
        label={editingId ? t.badgeSave : t.badgeCreate} onPress={submit} />
      {editingId !== null && <GhostButton label={t.badgeCancelEdit} onPress={resetForm} />}

      <Title>{t.badgesTitle}</Title>
      {badges.length === 0 && <Sub>{t.badgeNoBadges}</Sub>}
      {badges.map((b) => (
        <View key={b.id} style={{
          gap: 4, borderBottomColor: colors.border, borderBottomWidth: 1, paddingVertical: 8,
        }}>
          <Row>
            <Text style={{ ...s.value, flex: 1 }}>#{b.id} {badgeDisplayName(b.name, app.lang)}</Text>
            <Text style={{ color: b.active ? colors.success : colors.danger, fontWeight: '800' }}>
              {b.active ? t.active : t.badgeInactive}
            </Text>
          </Row>
          <Text style={s.label}>{conditionText(t, b)} · {t.badgePrice}: {priceText(t, b)}
            {' · '}{t.badgeMinted}: {b.minted.toString()}
            /{b.maxSupply === 0n ? '∞' : b.maxSupply.toString()}
            {' · '}{windowText(t, b)}{b.demo ? ` · ${t.demo}` : ''}</Text>
          <Row>
            <GhostButton label={t.badgeEdit} disabled={busy} onPress={() => startEdit(b)} />
            <GhostButton label={b.active ? t.badgePause : t.badgeActivate}
              disabled={busy || locked}
              onPress={() => run(() => app.doSetBadgeActive(b.id, !b.active), t.badgeUpdated)} />
            {[4, 5, 6].includes(b.conditionType) && (
              <GhostButton label={t.badgeWhitelist} disabled={busy}
                onPress={() => setWlBadgeId(wlBadgeId === b.id ? null : b.id)} />
            )}
          </Row>
          {wlBadgeId === b.id && (
            <View style={{ gap: 8 }}>
              <Sub>{t.badgeWhitelistHint}</Sub>
              <Field value={wlText} onChangeText={setWlText} placeholder={t.badgeAddressesPlaceholder}
                autoCapitalize="none" autoCorrect={false} multiline />
              <Row>
                <GhostButton label={t.badgeWhitelistAdd} disabled={busy || locked || !wlText.trim()}
                  onPress={() => whitelist(true)} />
                <GhostButton label={t.badgeWhitelistRemove} disabled={busy || locked || !wlText.trim()}
                  onPress={() => whitelist(false)} />
              </Row>
            </View>
          )}
        </View>
      ))}
      {tx.element}
    </Card>
  );
}
