import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { useApp } from '../state/AppContext';
import { useTxConfirm } from '../components/TxConfirm';
import { Card, DemoBanner, ErrorText, Field, GhostButton, GoldButton, MainnetBanner, Row, Screen, Sub, TestnetBadge, Title, s } from '../components/ui';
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
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setLoadingChain(false); }
  }, [onChain, app.address]);
  useEffect(() => { void load(); }, [load, app.activity.length]);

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
  const run = (fn: () => Promise<void>) => {
    setBusy(true); setErr(null);
    fn().then(() => { Alert.alert(t.success, app.demoMode ? t.simulated : t.txSent); void load(); })
      .catch((e) => setErr(e instanceof Error ? e.message : String(e)))
      .finally(() => setBusy(false));
  };
  const tierLabel = (x: { days: number }) => (x.days === 0 ? t.tierFlexible : `${x.days} ${t.tierDays}`);
  return (
    <Screen>
      <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 24 }}>
        <Title>♛ {t.stakeTitle}</Title>
        <TestnetBadge compact />
        <DemoBanner /><MainnetBanner /><ErrorText text={err} />
        <Sub>{t.stakeNote}</Sub>
        <Card>
          <Row><Text style={s.label}>{t.totalStaked}</Text><Text style={s.value}>{fmtCompact(totalStaked, 18)} SOUL{app.demoMode ? ` (${t.simulated})` : ''}</Text></Row>
          <Row><Text style={s.label}>{t.rewardsPool}</Text><Text style={s.value}>{fmtCompact(rewardsPool, 18)} SOUL</Text></Row>
          <Row><Text style={s.label}>{t.balance} SOUL</Text><Text style={s.value}>{fmtCompact(soulBal, 18)}</Text></Row>
        </Card>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {tiers.map((x) => (
            <Pressable key={x.tier} onPress={() => setTier(x.tier)}
              style={{ flexGrow: 1, flexBasis: '30%', minWidth: 0, backgroundColor: tier === x.tier ? colors.card2 : colors.card, borderColor: tier === x.tier ? colors.gold : colors.border, borderWidth: tier === x.tier ? 2 : 1, borderRadius: 14, padding: 12, gap: 4 }}>
              <Text style={{ color: colors.gold, fontWeight: '900', fontSize: 16 }}>{tierLabel(x)}</Text>
              <Text style={s.label}>{t.apr}: {(x.aprBps / 100).toFixed(0)}%</Text>
              <Text style={s.label}>{t.pointsMultiplier}: ×{(x.multiplierBps / 10000).toString()}</Text>
            </Pressable>
          ))}
        </View>
        <Card>
          <Text style={s.label}>{t.stakeAmount}</Text>
          <Field value={amount} onChangeText={(v) => { setAmount(v); setApproved(false); }} placeholder="0.0" keyboardType="decimal-pad" />
          <View style={{ flexDirection: 'row', gap: 8 }}>{[25, 50, 100].map((p) => (
            <GhostButton grow key={p} label={`${p}%`} onPress={() => setAmount(fmt(soulBal * BigInt(p) / 100n, 18, 18))} />
          ))}</View>
          {onChain && !approved && (
            <GhostButton label={t.approveSoul} disabled={locked || busy || amountWei === 0n} onPress={() => run(async () => {
              if (!app.account) throw new Error('WALLET_LOCKED_OR_EXTERNAL');
              await ensureAllowance(app.account, CONTRACTS.soul, CONTRACTS.staking, amountWei);
              setApproved(true);
            })} />
          )}
          <Sub>⛽ {t.faucetEstFee}: {app.demoMode ? '~0.0003 Sepolia ETH' : t.gasPaidInEth}</Sub>
          <GoldButton busy={busy} disabled={locked || amountWei === 0n || amountWei > soulBal}
            label={locked ? t.mainnetLocked : amountWei > soulBal ? t.insufficient : `${t.doStake} · ${tierLabel(tiers[tier] ?? tiers[0]!)}`}
            onPress={() => tx.confirm({ title: t.doStake, rows: [[t.stakeAmount, `${fmt(amountWei, 18)} SOUL`], [t.tierFlexible, tierLabel(tiers[tier] ?? tiers[0]!)]], platformFeeSoul: null, networkFee: netFee, total: `${fmt(amountWei, 18)} SOUL`, action: async () => { await app.doStake(amountWei, tier); }, after: () => { setAmount(''); setApproved(false); void load(); } })} />
          {app.demoMode && <Sub>{t.demoTimeNote} {t.stakingPointsFormula}</Sub>}
        </Card>
        <Title>{t.myPositions}</Title>
        {loadingChain && <ActivityIndicator color={colors.gold} />}
        {positions.filter((p) => p.active).length === 0 && !loadingChain && <Card><Sub>{t.noPositions}</Sub></Card>}
        {positions.filter((p) => p.active).map((p) => {
          const early = Date.now() < p.unlockTime;
          return (
            <Card key={p.id}>
              <Row><Text style={s.value}>{t.position} #{p.id} · {fmt(p.amount, 18)} SOUL</Text>
                <Text style={{ color: colors.gold, fontWeight: '800' }}>{tierLabel(tiers[p.tier] ?? { days: 0 })} · {(p.aprBps / 100).toFixed(0)}%</Text></Row>
              <Row><Text style={s.label}>{t.stakedOn}</Text><Text style={s.value}>{fmtDate(p.startTime)}</Text></Row>
              <Row><Text style={s.label}>{t.unlockAt}</Text>
                <Text style={[s.value, early ? { color: colors.warn } : { color: colors.success }]}>
                  {early ? `${fmtDate(p.unlockTime)} (${fmtCountdown(p.unlockTime - Date.now())} ${t.daysLeft})` : t.unlockedNow}
                </Text></Row>
              <Row><Text style={s.label}>{t.pendingRewards}</Text><Text style={s.value}>{fmt(p.pendingRewards, 18, 8)} SOUL</Text></Row>
              <Row><Text style={s.label}>{t.pendingPoints}</Text><Text style={s.value}>{p.pendingPoints.toString()} {t.pts}</Text></Row>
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
              if (p) run(() => app.doUnstake(p.id, true));
            }} />
            <GhostButton label={t.cancel} onPress={() => setConfirmPos(null)} />
          </Pressable>
        </Pressable>
      </Modal>
      {tx.element}
    </Screen>
  );
}
