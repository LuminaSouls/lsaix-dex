import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { useApp } from '../state/AppContext';
import { useTxConfirm } from '../components/TxConfirm';
import { Card, DemoBanner, ErrorText, Field, GhostButton, GoldButton, MainnetBanner, Row, Screen, Sub, TestnetBadge, Title, s, localizeError } from '../components/ui';
import { colors } from '../theme';
import { fmt, fmtCompact, fmtCountdown, fmtDate, parseAmount } from '../utils/format';
import { STAKE_TIERS, DEMO_REWARDS_POOL_SOUL, demoPendingPoints, demoPendingRewards, demoTotalStaked } from '../chain/demo';
import { fetchStaking, type StakeData } from '../chain/rewards';
import { stakingDeployed, CONTRACTS } from '../config/contracts';
import { ensureAllowance } from '../chain/client';

interface PosView {
  id: number; amount: bigint; tier: number; aprBps: number; unlockTime: number; startTime: number;
  active: boolean; pendingRewards: bigint; pendingPoints: bigint;
}
export default function Stake() {
  const app = useApp(); const { t } = app;
  const tx = useTxConfirm();
  const netFee = app.demoMode ? '~0.0003 Sepolia ETH' : t.gasPaidInEth;
  const [tier, setTier] = useState(1);
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const [approved, setApproved] = useState(false);
  const [chain, setChain] = useState<StakeData | null>(null);
  const [loadingChain, setLoadingChain] = useState(false);
  const [confirmPos, setConfirmPos] = useState<PosView | null>(null);
  const [, setTick] = useState(0);
  useEffect(() => { const iv = setInterval(() => setTick((x) => x + 1), 30000); return () => clearInterval(iv); }, []);
  const locked = app.chainId === 1;
  const onChain = !app.demoMode && stakingDeployed;
  const load = useCallback(async () => {
    if (!onChain || !app.address) return;
    setLoadingChain(true);
    try { setChain(await fetchStaking(app.address)); }
    catch (e) { setErr(localizeError(t, e instanceof Error ? e.message : String(e))); }
    finally { setLoadingChain(false); }
  }, [onChain, app.address]);
  useEffect(() => { void load(); }, [load, app.activity.length]);
  // Central refresh (TxConfirm/runTx) also reloads staking; mirror it so a
  // position appears immediately even if this screen's own read lagged.
  useEffect(() => { if (app.stakingOnChain) setChain(app.stakingOnChain); }, [app.stakingOnChain]);

  const tiers = onChain && chain
    ? chain.tiers.map((x) => ({ tier: x.tier, days: Math.round(x.durationSec / 86400), aprBps: x.aprBps, multiplierBps: x.multiplierBps }))
    : STAKE_TIERS.map((x) => ({ ...x, aprBps: app.demo?.rewards.tierAprBps[x.tier] ?? x.aprBps }));
  const positions: PosView[] = app.demoMode && app.demo
    ? app.demo.rewards.positions.map((p) => ({
        id: p.id, amount: BigInt(p.amount), tier: p.tier, aprBps: p.aprBps,
        unlockTime: p.unlockTime, startTime: p.startTime, active: p.active,
        pendingRewards: demoPendingRewards(p), pendingPoints: BigInt(demoPendingPoints(p)),
      }))
    : (chain?.positions ?? []);
  const totalStaked = app.demoMode && app.demo ? demoTotalStaked(app.demo) : (chain?.totalStaked ?? 0n);
  const rewardsPool = app.demoMode
    ? BigInt(DEMO_REWARDS_POOL_SOUL) * 10n ** 18n
    : (chain?.rewardsPool ?? 0n);
  const amountWei = parseAmount(amount, 18);
  const soulBal = app.balances.SOUL ?? 0n;
  const tierLabel = (x: { days: number }) => (x.days === 0 ? t.tierFlexible : `${x.days} ${t.tierDays}`);
  const activePos = positions.filter((x) => x.active);
  const myStaked = activePos.reduce((a, x) => a + x.amount, 0n);
  const myPending = activePos.reduce((a, x) => a + x.pendingRewards, 0n);
  const myPendingPts = activePos.reduce((a, x) => a + x.pendingPoints, 0n);
  const bestTier = tiers.reduce((b, x) => (x.aprBps > b.aprBps ? x : b), tiers[0]!);
  const selTier = tiers.find((x) => x.tier === tier) ?? tiers[0]!;
  const estYearly = amountWei * BigInt(selTier.aprBps) / 10000n;
  const setPct = (pct: number) => { setAmount(fmt(soulBal * BigInt(pct) / 100n, 18, 18)); setApproved(false); };
  return (
    <Screen>
      <ScrollView contentContainerStyle={{ gap: 14, paddingBottom: 24 }}>
        <Row><Title>♛ {t.stakeTitle}</Title><TestnetBadge compact /></Row>
        <DemoBanner /><MainnetBanner /><ErrorText text={err} />
        <Sub>{t.stakeNote}</Sub>
        {/* Summary hero — PancakeSwap Pools style */}
        <View style={{ backgroundColor: colors.card2, borderColor: colors.gold, borderWidth: 1, borderRadius: 20, padding: 16, gap: 12 }}>
          <Row>
            <View style={{ flexShrink: 1, minWidth: 0 }}>
              <Text style={s.label}>{t.myStakedTotal}</Text>
              <Text style={{ color: colors.gold, fontSize: 26, fontWeight: '900', writingDirection: 'ltr' }} adjustsFontSizeToFit numberOfLines={1}>{fmtCompact(myStaked, 18)} SOUL</Text>
            </View>
            <View style={{ backgroundColor: colors.gold, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 }}>
              <Text style={{ color: colors.goldText, fontWeight: '900', fontSize: 12 }}>{activePos.length} {t.myPositions}</Text>
            </View>
          </Row>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {[
              [t.pendingRewards, `${fmtCompact(myPending, 18)} SOUL`],
              [t.pendingPoints, `${myPendingPts.toString()} ${t.pts}`],
              [t.totalStaked, `${fmtCompact(totalStaked, 18)} SOUL${app.demoMode ? ` (${t.simulated})` : ''}`],
              [t.rewardsPool, `${fmtCompact(rewardsPool, 18)} SOUL`],
            ].map(([k, v]) => (
              <View key={k} style={{ flexGrow: 1, flexBasis: '47%', minWidth: 0, backgroundColor: colors.surface, borderColor: colors.borderSoft, borderWidth: 1, borderRadius: 14, padding: 10, gap: 2 }}>
                <Text style={s.label} numberOfLines={1} adjustsFontSizeToFit>{k}</Text>
                <Text style={[s.value, { writingDirection: 'ltr' }]} numberOfLines={1} adjustsFontSizeToFit>{v}</Text>
              </View>
            ))}
          </View>
        </View>
        <Title>{t.choosePlan}</Title>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          {tiers.map((x) => {
            const sel = tier === x.tier; const best = x.tier === bestTier.tier;
            return (
              <Pressable key={x.tier} onPress={() => setTier(x.tier)} accessibilityRole="button" accessibilityState={{ selected: sel }}
                style={{ flexGrow: 1, flexBasis: '47%', minWidth: 0, backgroundColor: sel ? colors.card2 : colors.card, borderColor: sel || best ? colors.gold : colors.border, borderWidth: sel ? 2 : 1, borderRadius: 18, padding: 14, gap: 4 }}>
                <Row>
                  <Text style={{ color: colors.text, fontWeight: '900', fontSize: 16, flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit>{x.days === 0 ? `🔓 ${t.tierFlexible}` : `🔒 ${x.days} ${t.tierDays}`}</Text>
                  {best && <View style={{ backgroundColor: colors.gold, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 }}><Text style={{ color: colors.goldText, fontWeight: '900', fontSize: 11 }}>{t.bestPlan}</Text></View>}
                </Row>
                <Text style={{ color: colors.gold, fontWeight: '900', fontSize: 30, writingDirection: 'ltr' }} numberOfLines={1} adjustsFontSizeToFit>{(x.aprBps / 100).toFixed(0)}%</Text>
                <Text style={s.label}>{t.apr}</Text>
                <View style={{ alignSelf: 'flex-start', backgroundColor: colors.surface2, borderColor: colors.borderSoft, borderWidth: 1, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3 }}>
                  <Text style={{ color: colors.muted, fontSize: 12, fontWeight: '800' }}>{t.pointsMultiplier} ×{(x.multiplierBps / 10000).toString()}</Text>
                </View>
                {sel && <Text style={{ color: colors.success, fontWeight: '900' }}>✓</Text>}
              </Pressable>
            );
          })}
        </View>
        <Card>
          <Row><Text style={s.label}>{t.stakeAmount}</Text>
            <Text style={[s.label, { writingDirection: 'ltr' }]}>{t.availableBalance}: {fmtCompact(soulBal, 18)} SOUL</Text></Row>
          <Field value={amount} onChangeText={(v) => { setAmount(v); setApproved(false); }} placeholder="0.0" keyboardType="decimal-pad" />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {[25, 50, 75].map((pct) => <GhostButton grow key={pct} label={`${pct}%`} onPress={() => setPct(pct)} />)}
            <GhostButton grow label="Max" onPress={() => setPct(100)} />
          </View>
          <Row><Text style={s.label}>{t.lockPeriod ?? t.tierFlexible}</Text><Text style={s.value}>{tierLabel(selTier)} · {(selTier.aprBps / 100).toFixed(0)}% APR · ×{(selTier.multiplierBps / 10000).toString()}</Text></Row>
          <Row><Text style={s.label}>{t.estYearlyRewards}</Text><Text style={[s.value, { color: colors.gold, writingDirection: 'ltr' }]}>≈ {fmtCompact(estYearly, 18)} SOUL</Text></Row>
          {onChain && !approved && (
            <GhostButton label={t.approveSoul} disabled={locked || busy || amountWei === 0n}
              onPress={() => tx.confirm({ title: t.approveSoul,
                rows: [[t.stakeAmount, `${fmt(amountWei, 18)} SOUL`]],
                platformFeeSoul: null, networkFee: netFee,
                action: async () => {
                  if (!app.account) throw new Error('WALLET_LOCKED_OR_EXTERNAL');
                  await ensureAllowance(app.account, CONTRACTS.soul, CONTRACTS.staking, amountWei);
                }, after: () => setApproved(true) })} />
          )}
          <Sub>⛽ {t.faucetEstFee}: {app.demoMode ? '~0.0003 Sepolia ETH' : t.gasPaidInEth}</Sub>
          <GoldButton busy={busy} disabled={locked || amountWei === 0n || amountWei > soulBal}
            label={locked ? t.mainnetLocked : amountWei > soulBal ? t.insufficient : `${t.doStake} · ${tierLabel(selTier)}`}
            onPress={() => tx.confirm({ title: t.doStake, rows: [[t.stakeAmount, `${fmt(amountWei, 18)} SOUL`], [t.tierFlexible, tierLabel(selTier)], [t.apr, `${(selTier.aprBps / 100).toFixed(0)}%`]], platformFeeSoul: null, networkFee: netFee, total: `${fmt(amountWei, 18)} SOUL`, action: async () => { await app.doStake(amountWei, tier); }, after: () => { setAmount(''); setApproved(false); void load(); } })} />
          {app.demoMode && <Sub>{t.demoTimeNote} {t.stakingPointsFormula}</Sub>}
        </Card>
        <Title>{t.myPositions}</Title>
        {loadingChain && <ActivityIndicator color={colors.gold} />}
        {activePos.length === 0 && !loadingChain && <Card><Sub>{t.noPositions}</Sub></Card>}
        {activePos.map((p) => {
          const early = Date.now() < p.unlockTime;
          const span = Math.max(1, p.unlockTime - p.startTime);
          const pct = p.unlockTime <= p.startTime ? 100 : Math.min(100, Math.max(0, ((Date.now() - p.startTime) / span) * 100));
          return (
            <Card key={p.id}>
              <Row>
                <Text style={{ color: colors.text, fontWeight: '900', fontSize: 18, writingDirection: 'ltr', flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit>{fmtCompact(p.amount, 18)} SOUL</Text>
                <View style={{ backgroundColor: early ? colors.surface2 : colors.gold, borderColor: colors.gold, borderWidth: 1, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3 }}>
                  <Text style={{ color: early ? colors.gold : colors.goldText, fontWeight: '900', fontSize: 12 }}>{tierLabel(tiers[p.tier] ?? { days: 0 })} · {(p.aprBps / 100).toFixed(0)}%</Text>
                </View>
              </Row>
              <Text style={s.label}>{t.position} #{p.id} · {t.stakedOn} {fmtDate(p.startTime)}</Text>
              <View style={{ height: 10, borderRadius: 999, backgroundColor: colors.surface, borderColor: colors.borderSoft, borderWidth: 1, overflow: 'hidden' }}>
                <View style={{ height: '100%', width: `${pct}%`, backgroundColor: colors.gold, borderRadius: 999 }} />
              </View>
              <Row><Text style={s.label}>{t.unlockAt}</Text>
                <Text style={[s.value, early ? { color: colors.warn } : { color: colors.success }]} numberOfLines={2}>
                  {early ? `${fmtDate(p.unlockTime)} (${fmtCountdown(p.unlockTime - Date.now())} ${t.daysLeft})` : t.unlockedNow}
                </Text></Row>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                <View style={{ flexGrow: 1, flexBasis: '47%', minWidth: 0, backgroundColor: colors.surface, borderRadius: 14, padding: 10, gap: 2 }}>
                  <Text style={s.label} numberOfLines={1} adjustsFontSizeToFit>{t.pendingRewards}</Text>
                  <Text style={{ color: colors.gold, fontWeight: '900', writingDirection: 'ltr' }} numberOfLines={1} adjustsFontSizeToFit>{fmt(p.pendingRewards, 18, 8)} SOUL</Text>
                </View>
                <View style={{ flexGrow: 1, flexBasis: '47%', minWidth: 0, backgroundColor: colors.surface, borderRadius: 14, padding: 10, gap: 2 }}>
                  <Text style={s.label} numberOfLines={1} adjustsFontSizeToFit>{t.pendingPoints}</Text>
                  <Text style={{ color: colors.gold, fontWeight: '900', writingDirection: 'ltr' }} numberOfLines={1} adjustsFontSizeToFit>{p.pendingPoints.toString()} {t.pts}</Text>
                </View>
              </View>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <GhostButton grow label={t.claimRewards} disabled={locked || busy || p.pendingRewards === 0n} onPress={() => tx.confirm({ title: t.claimRewards, rows: [[t.pendingRewards, `${fmt(p.pendingRewards, 18, 8)} SOUL`]], platformFeeSoul: null, networkFee: netFee, action: () => app.doClaimRewards(p.id), after: () => void load() })} />
                <GhostButton grow label={t.claimPoints} disabled={locked || busy || p.pendingPoints === 0n} onPress={() => tx.confirm({ title: t.claimPoints, rows: [[t.pendingPoints, `${p.pendingPoints.toString()} ${t.pts}`]], platformFeeSoul: null, networkFee: netFee, action: () => app.doClaimStakingPoints(p.id), after: () => void load() })} />
              </View>
              <GoldButton danger={early} busy={busy} disabled={locked} label={t.unstake}
                onPress={() => (early ? setConfirmPos(p) : tx.confirm({ title: t.unstake, rows: [[t.position, `#${p.id} · ${fmt(p.amount, 18)} SOUL`]], platformFeeSoul: null, networkFee: netFee, action: () => app.doUnstake(p.id, false), after: () => void load() }))} />
            </Card>
          );
        })}
        <GhostButton label={t.refresh} onPress={() => { void app.refresh(); void load(); }} />
      </ScrollView>
      <Modal visible={!!confirmPos} transparent animationType="slide" onRequestClose={() => setConfirmPos(null)}>
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(10,4,24,0.7)', justifyContent: 'flex-end' }} onPress={() => setConfirmPos(null)}>
          <Pressable style={{ backgroundColor: colors.bg2, borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 18, gap: 10, borderColor: colors.danger, borderWidth: 1 }} onPress={() => undefined}>
            <Title>⚠ {t.earlyWarnTitle}</Title>
            <Sub>{t.earlyWarnBody}</Sub>
            {confirmPos && <>
              <Row><Text style={s.label}>{t.penaltyAmount}</Text><Text style={[s.value, { color: colors.danger }]}>{fmt(confirmPos.amount / 10n, 18)} SOUL</Text></Row>
              <Row><Text style={s.label}>{t.forfeitRewards}</Text><Text style={[s.value, { color: colors.danger }]}>{fmt(confirmPos.pendingRewards, 18, 8)} SOUL</Text></Row>
              <Row><Text style={s.label}>{t.youGetBack}</Text><Text style={s.value}>{fmt(confirmPos.amount - confirmPos.amount / 10n, 18)} SOUL</Text></Row>
            </>}
            <GoldButton danger busy={busy} label={t.confirm} onPress={() => {
              const p = confirmPos; setConfirmPos(null);
              if (p) tx.confirm({ title: t.unstake,
                rows: [[t.position, `#${p.id} · ${fmt(p.amount, 18)} SOUL`],
                  [t.penaltyAmount, `-${fmt(p.amount / 10n, 18)} SOUL`],
                  [t.youGetBack, `${fmt(p.amount - p.amount / 10n, 18)} SOUL`]],
                platformFeeSoul: null, networkFee: netFee,
                action: () => app.doUnstake(p.id, true), after: () => void load() });
            }} />
            <GhostButton label={t.cancel} onPress={() => setConfirmPos(null)} />
          </Pressable>
        </Pressable>
      </Modal>
      {tx.element}
    </Screen>
  );
}
