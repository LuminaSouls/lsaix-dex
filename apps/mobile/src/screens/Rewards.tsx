import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Linking, ScrollView, Text, View } from 'react-native';
import { useRoute } from '@react-navigation/native';
import { useApp } from '../state/AppContext';
import { useTxConfirm } from '../components/TxConfirm';
import { Card, ErrorText, Field, GhostButton, GoldButton, MainnetBanner, Row, Screen, Sub, TestnetBadge, Title, localizeError, s } from '../components/ui';
import { colors } from '../theme';
import { fmt, fmtCompact, fmtCompactNum, fmtCountdown, shortAddr } from '../utils/format';
import {
  DISCORD_POINTS, POINTS_PER_THRESHOLD, SOCIAL_POINTS, VOLUME_THRESHOLD_TUSDC, cycleDayOfStreak,
  fetchRewards, pointsForCycleDay, utcDay, type RewardsData,
} from '../chain/rewards';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  rankEntries, isEligible, tierForRank, LB_CONFIG_KEY, DEFAULT_LB_CONFIG,
  type LeaderboardConfig,
} from '../chain/leaderboard';
import { rewardsDeployed, OFFICIAL_LINKS } from '../config/contracts';
import { BadgesGallery } from '../components/Badges';
import { ReferralCard } from '../components/Referral';
import { useGridLayout } from '../components/useGridLayout';
import {
  fetchFuturesAccount, futuresVolumeProgress, type FuturesVolumeProgress,
} from '../futures/onchain';


export default function Rewards() {
  const app = useApp(); const { t } = app;
  const tx = useTxConfirm();
  const netFee = t.gasPaidInEth;
  // Website check-in grid: 6 columns on phone, 10 on wider screens, gap 8.
  const checkinGrid = useGridLayout({ gap: 8, colsForWidth: (w) => (w >= 560 ? 10 : 6) });
  // Drawer deep-link: { section: 'checkin'|'promo'|'leaderboard', nonce }
  const route = useRoute<{ key: string; name: string; params?: { section?: string; nonce?: number } }>();
  const scrollRef = useRef<{ scrollTo: (o: { y: number; animated?: boolean }) => void } | null>(null);
  const offsets = useRef<Record<string, number>>({});
  useEffect(() => {
    const sec = route.params?.section;
    if (!sec) return undefined;
    const id = setTimeout(() => {
      const y = offsets.current[sec];
      if (y !== undefined) scrollRef.current?.scrollTo({ y: Math.max(0, y - 8), animated: true });
    }, 350);
    return () => clearTimeout(id);
  }, [route.params?.section, route.params?.nonce]);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const [handle, setHandle] = useState(''); const [discordId, setDiscordId] = useState(''); const [code, setCode] = useState('');
  const [codeMsg, setCodeMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [lbCfg, setLbCfg] = useState<LeaderboardConfig>(DEFAULT_LB_CONFIG);
  const [lbSearch, setLbSearch] = useState(''); const [lbShown, setLbShown] = useState(50);
  useEffect(() => {
    AsyncStorage.getItem(LB_CONFIG_KEY).then((r) => {
      if (r) setLbCfg({ ...DEFAULT_LB_CONFIG, ...(JSON.parse(r) as LeaderboardConfig) });
    }).catch(() => undefined);
  }, []);
  const [justCheckedDay, setJustCheckedDay] = useState<number | null>(null);
  const [chain, setChain] = useState<RewardsData | null>(null);
  // Futures volume points come from the LuminaFutures contract
  // (cumulativeVolume / volumePoints), per wallet, on-chain.
  const [futVol, setFutVol] = useState<FuturesVolumeProgress | null>(null);
  useEffect(() => {
    setFutVol(null);
    if (!app.address) return undefined;
    let live = true;
    void fetchFuturesAccount(app.address).then((acct) => {
      if (live) setFutVol(futuresVolumeProgress(acct.cumulativeVolume, acct.volumePoints));
    }).catch(() => undefined);
    return () => { live = false; };
  }, [app.address, app.activity.length]);
  const [loadingChain, setLoadingChain] = useState(false);
  const [, setTick] = useState(0);
  useEffect(() => { const iv = setInterval(() => setTick((x) => x + 1), 1000); return () => clearInterval(iv); }, []);
  const locked = app.chainId === 1;
  const guestLive = !app.unlocked || !app.address;
  const ethConfirmedZero = !guestLive && !app.loading
    && (app.balances.ETH ?? 0n) === 0n;
  const onChain = rewardsDeployed;
  const load = useCallback(async () => {
    if (!onChain || !app.address) return;
    setLoadingChain(true);
    try { setChain(await fetchRewards(app.address)); }
    catch (e) { setErr(localizeError(t, e instanceof Error ? e.message : String(e))); }
    finally { setLoadingChain(false); }
  }, [onChain, app.address]);
  useEffect(() => { setJustCheckedDay(null); }, [app.address]);
  useEffect(() => { void load(); }, [load, app.activity.length]);

  const points = chain?.points ?? 0n;
  const volumeRaw = chain?.volume ?? 0n;
  const thresholdRaw = chain?.threshold || BigInt(VOLUME_THRESHOLD_TUSDC) * 10n ** 6n;
  const perThreshold = Number(chain?.perThreshold ?? POINTS_PER_THRESHOLD);
  const intoThreshold = thresholdRaw > 0n ? volumeRaw % thresholdRaw : 0n;
  const progress = thresholdRaw > 0n ? Number(intoThreshold * 10000n / thresholdRaw) / 100 : 0;
  const socialState = chain?.socialState ?? 0;
  const socialPts = Number(chain?.socialPoints ?? SOCIAL_POINTS);
  const discordState = chain?.discordState ?? 0;
  const discordPts = Number(chain?.discordPoints ?? DISCORD_POINTS);

  // Check-in state
  const today = utcDay();
  const streak = Number(chain?.streak ?? 0n);
  const lastDay = Number(chain?.lastCheckInDay ?? 0n);
  const checkedToday = justCheckedDay === today || !(chain?.canCheckIn ?? true);
  const totalCheckins = Number(chain?.totalCheckIns ?? 0n);
  const schedule = [10, 50, 100] as [number, number, number];
  const effectiveStreak = checkedToday || lastDay === today - 1 ? streak : 0;
  const cycleDay = cycleDayOfStreak(effectiveStreak);
  const nextCycleDay = cycleDayOfStreak(effectiveStreak + 1);
  const nextReward = Number(chain?.nextReward ?? pointsForCycleDay(nextCycleDay, schedule));
  const msToMidnight = (today + 1) * 86400000 - Date.now();

  const codeErrorText = (msg: string): string =>
    msg.includes('CODE_EXPIRED') ? t.codeExpired
    : msg.includes('CODE_FULL') ? t.codeFull
    : msg.includes('CODE_ALREADY') ? t.codeAlready
    : msg.includes('CODE_INACTIVE') ? t.codeInactive
    : msg.includes('CODE_INVALID') ? t.codeInvalid : msg;
  const lbEntries = (chain?.leaderboard ?? []).map((x) => ({
        address: x.user, points: Number(x.points),
        checkIns: app.address && x.user.toLowerCase() === app.address.toLowerCase() ? totalCheckins : 1,
        banned: app.modRecord?.status === 2 && !!app.address
          && x.user.toLowerCase() === app.address.toLowerCase(),
      }));
  const leaderboard = rankEntries(lbEntries);
  const myLb = app.address
    ? (leaderboard.find((x) => x.address.toLowerCase() === app.address!.toLowerCase())
      ?? (() => {
        const mine = Number(points);
        const rank = leaderboard.filter((x) => x.points > mine
          || (x.points === mine && x.address.toLowerCase() < app.address!.toLowerCase())).length + 1;
        return { address: app.address, points: mine, checkIns: totalCheckins, rank, tier: tierForRank(rank) };
      })())
    : undefined;
  const nextTierAt = myLb ? (myLb.rank > 500 ? 500 : myLb.rank > 250 ? 250 : myLb.rank > 100 ? 100 : 0) : 0;
  const pointsToNext = myLb && nextTierAt
    ? Math.max(0, (leaderboard[nextTierAt - 1]?.points ?? 0) - myLb.points + 1) : 0;
  const tierLabel = (tier: string | null) =>
    tier === 'OG' ? '👑 OG' : tier === 'WL' ? '✦ WL' : tier === 'FCFS' ? '⚡ FCFS' : '';
  const lbVisible = leaderboard
    .filter((x) => x.rank <= 150)
    .filter((x) => !lbSearch || x.address.toLowerCase().includes(lbSearch.trim().toLowerCase()))
    .slice(0, lbShown);
  const claimLabel = [t.claimNone, t.claimPending, t.claimApproved, t.claimRejected][socialState] ?? t.claimNone;
  const discordClaimLabel = [t.claimNone, t.claimPending, t.claimApproved, t.claimRejected][discordState] ?? t.claimNone;

  return (
    <Screen>
      <ScrollView ref={(r) => { scrollRef.current = r as typeof scrollRef.current; }} contentContainerStyle={{ gap: 12, paddingBottom: 24 }}>
        <Title>✦ {t.rewards}</Title>
        <TestnetBadge compact />
        <MainnetBanner /><ErrorText text={err} />
        {loadingChain && <ActivityIndicator color={colors.gold} />}
        <Card>
          <Row><Text style={s.label}>{t.myPoints}</Text>
            <Text style={{ color: colors.gold, fontSize: 30, fontWeight: '900' }}>{points.toLocaleString('en-US')} {t.pts}</Text></Row>
          <Row><Text style={s.label}>{t.tradeVolume}</Text><Text style={s.value}>{fmtCompact(volumeRaw, 6)} tUSDC</Text></Row>
          <Text style={s.label}>{t.volumeProgress}: {fmtCompact(intoThreshold, 6)} / {fmtCompact(thresholdRaw, 6)} tUSDC → +{perThreshold} {t.pts}</Text>
          <View style={{ height: 12, borderRadius: 999, backgroundColor: colors.bg2, borderColor: colors.border, borderWidth: 1, overflow: 'hidden' }}>
            <View style={{ width: `${Math.min(100, progress)}%`, height: '100%', backgroundColor: colors.gold }} />
          </View>
          <Sub>{t.volumeRule}</Sub>
          {!!futVol && (<>
            <Row><Text style={s.label}>{t.futuresPointsTitle}</Text>
              <Text style={s.value}>{futVol.futuresPoints} {t.pts}</Text></Row>
            <Text style={s.label}>
              {t.futuresVolume}: {futVol.cumulativeVolume.toLocaleString('en-US', { maximumFractionDigits: 2 })} USDT
              {' · '}{t.volumeProgress}: {futVol.intoThreshold.toLocaleString('en-US', { maximumFractionDigits: 2 })} / 50,000 USDT
              {' '}→ +10 {t.pts} ({t.futuresNextPoints}: {futVol.remaining.toLocaleString('en-US', { maximumFractionDigits: 2 })} USDT)
            </Text>
            <View style={{ height: 12, borderRadius: 999, backgroundColor: colors.bg2, borderColor: colors.border, borderWidth: 1, overflow: 'hidden' }}>
              <View style={{ width: `${Math.min(100, futVol.progress01 * 100)}%`, height: '100%', backgroundColor: colors.gold }} />
            </View>
            <Sub>{t.futuresVolumeRule}</Sub>
          </>)}
        </Card>

        <View onLayout={(e) => { offsets.current.checkin = e.nativeEvent.layout.y; }}>
        <Card>
          <Row><Title>{t.checkinTitle}</Title><Text style={{ color: colors.gold, fontWeight: '900' }}>🔥 {effectiveStreak} {t.day}</Text></Row>
          <View onLayout={checkinGrid.onLayout} style={{
            flexDirection: app.rtl ? 'row-reverse' : 'row', flexWrap: 'wrap', gap: 8,
          }}>
            {Array.from({ length: 30 }, (_, i) => i + 1).map((d) => {
              const claimed = d <= cycleDay && effectiveStreak > 0;
              const isToday = checkedToday ? d === cycleDay : d === nextCycleDay;
              const milestone = d === 7 || d === 15 || d === 30;
              return (
                <View key={d} style={{
                  width: checkinGrid.itemWidth, aspectRatio: 1, padding: 2,
                  borderRadius: 10, alignItems: 'center', justifyContent: 'center',
                  backgroundColor: claimed ? colors.gold : colors.bg2,
                  borderColor: claimed && !isToday ? 'transparent'
                    : isToday || milestone ? colors.gold : colors.borderSoft,
                  borderWidth: isToday ? 2 : 1,
                }}>
                  <Text style={{ color: claimed ? colors.goldText : colors.muted, fontSize: 12, lineHeight: 15 }}>{d}</Text>
                  <Text style={{ color: claimed ? colors.goldText : colors.text, fontWeight: '700', fontSize: 13, lineHeight: 16 }}>
                    +{pointsForCycleDay(d, schedule)}
                  </Text>
                </View>
              );
            })}
          </View>
          <Row><Text style={s.label}>{t.totalCheckins}</Text><Text style={s.value}>{totalCheckins}</Text></Row>
          <Row><Text style={s.label}>{t.nextReward}</Text><Text style={s.value}>+{nextReward} {t.pts} ({t.day} {nextCycleDay})</Text></Row>
          <Sub>⛽ {t.faucetEstFee}: {t.gasPaidInEth}</Sub>
          <GoldButton busy={busy} disabled={locked || guestLive || ethConfirmedZero || checkedToday}
            label={locked ? t.mainnetLocked : guestLive ? t.createWallet : ethConfirmedZero ? t.getGasEth : checkedToday ? `${t.checkedInToday} · ${t.nextCheckinIn} ${fmtCountdown(msToMidnight)}` : `${t.checkinBtn} (+${nextReward})`}
            onPress={() => tx.confirm({ title: t.checkinTitle, rows: [[t.nextReward, `+${nextReward} ${t.pts}`]], platformFeeSoul: null, networkFee: netFee, action: app.doCheckIn, closeOnSuccess: true, after: () => { setJustCheckedDay(today); void load(); } })} />
          <Sub>{t.checkinGasNote}</Sub>
        </Card>
        </View>

        <View onLayout={(e) => { offsets.current.badges = e.nativeEvent.layout.y; }}>
          <BadgesGallery stats={{ points, streak: effectiveStreak, totalCheckIns: totalCheckins, volumeRaw }} />
        </View>

        <Card>
          <Title>{t.socialTitle}</Title>
          <Sub>{t.socialDesc} (+{socialPts} {t.pts})</Sub>
          <Row><Text style={s.label}>{t.pending}</Text><Text style={s.value}>{claimLabel}</Text></Row>
          <GhostButton label={t.openX} onPress={() => void Linking.openURL(OFFICIAL_LINKS.x)} />
          <Field value={handle} onChangeText={setHandle} placeholder={t.xHandle} autoCapitalize="none" autoCorrect={false} />
          <GoldButton busy={busy} disabled={locked || !handle.trim() || socialState === 1 || socialState === 2}
            label={t.submitClaim} onPress={() => tx.confirm({ title: t.socialTitle,
              rows: [[t.xHandle, handle.trim()], [t.nextReward, `+${socialPts} ${t.pts}`]],
              platformFeeSoul: null, networkFee: netFee,
              action: () => app.doSubmitSocial(handle.trim()), after: () => { setHandle(''); void load(); } })} />
        </Card>

        <Card>
          <Title>{t.discordTitle}</Title>
          <Sub>{t.discordDesc} (+{discordPts} {t.pts})</Sub>
          <Row><Text style={s.label}>{t.pending}</Text><Text style={s.value}>{discordClaimLabel}</Text></Row>
          <GhostButton label={t.openDiscord} onPress={() => void Linking.openURL(OFFICIAL_LINKS.discord)} />
          <Field value={discordId} onChangeText={setDiscordId} placeholder={t.discordId} autoCapitalize="none" autoCorrect={false} />
          <GoldButton busy={busy} disabled={locked || !discordId.trim() || discordState === 1 || discordState === 2}
            label={t.submitDiscordClaim} onPress={() => tx.confirm({ title: t.discordTitle,
              rows: [[t.discordId, discordId.trim()], [t.nextReward, `+${discordPts} ${t.pts}`]],
              platformFeeSoul: null, networkFee: netFee,
              action: () => app.doSubmitDiscord(discordId.trim()), after: () => { setDiscordId(''); void load(); } })} />
        </Card>

        <View onLayout={(e) => { offsets.current.promo = e.nativeEvent.layout.y; }}>
        <Card>
          <Title>🎁 {t.promoTitle}</Title>
          <Field value={code} onChangeText={(v) => { setCode(v.toUpperCase()); setCodeMsg(null); }} placeholder={t.promoPlaceholder} autoCapitalize="characters" autoCorrect={false} maxLength={64} />
          {codeMsg && <Text style={{ color: codeMsg.ok ? colors.success : colors.danger, fontWeight: '700' }}>{codeMsg.text}</Text>}
          {app.invalidCodeAttempts > 0 && <Sub>{t.codeAttempts}: {app.invalidCodeAttempts}</Sub>}
          <GoldButton busy={busy} disabled={locked || !code.trim()} label={t.redeem} onPress={() => {
            setCodeMsg(null);
            tx.confirm({ title: t.promoTitle, rows: [[t.promoTitle, code.trim()]],
              platformFeeSoul: null, networkFee: netFee,
              action: async () => {
                try { await app.doRedeemCode(code.trim()); }
                catch (e) { throw new Error(codeErrorText(e instanceof Error ? e.message : String(e))); }
              },
              after: () => { setCodeMsg({ ok: true, text: t.codeSuccess }); setCode(''); void load(); } });
          }} />
        </Card>
        </View>

        <View onLayout={(e) => { offsets.current.referral = e.nativeEvent.layout.y; }}><ReferralCard /></View>
        <View onLayout={(e) => { offsets.current.leaderboard = e.nativeEvent.layout.y; }}>
        <Card>
          <Title>🏆 {t.lbTitle}</Title>
          <Sub>{t.lbTiersNote}</Sub>
          <Sub>{t.leaderboardNote}</Sub>
          <Row><Text style={s.label}>{t.lbSnapshot}</Text>
            <Text style={s.value}>{lbCfg.snapshotDate
              ? `${lbCfg.snapshotDate} (${t.timeLeft}: ${fmtCountdown(new Date(lbCfg.snapshotDate).getTime() - Date.now())})`
              : t.lbSnapshotTba}</Text></Row>
          {myLb && <Card>
            <Row><Text style={s.label}>{t.lbMyRank}</Text>
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={[s.value, { writingDirection: 'ltr' }]}>#{myLb.rank} {tierLabel(myLb.tier)} · {myLb.points >= 100000 ? fmtCompactNum(myLb.points) : myLb.points.toLocaleString()} {t.pts}</Text></Row>
            <Row><Text style={s.label}>{isEligible(myLb, lbCfg) ? `✓ ${t.lbEligible}` : t.lbNotEligible}</Text>
              {pointsToNext > 0 && <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={s.value}>+{pointsToNext >= 100000 ? fmtCompactNum(pointsToNext) : pointsToNext.toLocaleString()} {t.lbToNextTier}</Text>}</Row>
          </Card>}
          <Field value={lbSearch} onChangeText={setLbSearch} placeholder={t.lbSearch}
            autoCapitalize="none" autoCorrect={false} maxLength={42} />
          {lbVisible.length === 0 && <Sub>{t.noPointsYet}</Sub>}
          {lbVisible.map((x) => (
            <View key={x.address} style={{
              flexDirection: app.rtl ? 'row-reverse' : 'row', alignItems: 'center',
              justifyContent: 'space-between', gap: 8, maxWidth: '100%', paddingVertical: 5,
              borderBottomWidth: 1, borderBottomColor: colors.borderSoft,
            }}>
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}
                style={[s.value, { flex: 1, minWidth: 0, writingDirection: 'ltr' },
                  app.address && x.address.toLowerCase() === app.address.toLowerCase()
                    ? { color: colors.gold } : undefined]}>
                {x.rank}. {shortAddr(x.address)} {tierLabel(x.tier)}
              </Text>
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}
                style={{ color: colors.gold, fontWeight: '800', flexShrink: 0, writingDirection: 'ltr' }}>
                {x.points >= 100000 ? fmtCompactNum(x.points) : x.points.toLocaleString()} {t.pts}
              </Text>
            </View>
          ))}
          {lbShown < Math.min(150, leaderboard.length) && <GhostButton label={t.lbShowMore} onPress={() => setLbShown(Math.min(150, lbShown + 50))} />}
          <GhostButton label={t.refresh} onPress={() => { void app.refresh(); void load(); }} />
        </Card>
        </View>

        <Card>
          <Title>{t.pointsHistory}</Title>
          {(chain?.history ?? []).length === 0 ? <Sub>{t.noPointsYet}</Sub>
            : chain!.history.slice(0, 30).map((e, i) => (
              <Row key={`${e.hash}-${i}`}><Text style={s.value}>+{e.amount.toString()} {t.pts}</Text>
                <Text style={s.label}>#{e.blockNumber.toString()}</Text></Row>
            ))}
        </Card>
        <GhostButton label={t.refresh} onPress={() => { void app.refresh(); void load(); }} />
      </ScrollView>
      {tx.element}
    </Screen>
  );
}
