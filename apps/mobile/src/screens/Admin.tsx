import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, Share, Switch, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { boundedInt, copySensitive } from '../utils/security';
import { fetchModRecord, fetchModLists, type ModRecord } from '../chain/moderation';
import { fetchEscrowCases, type EscrowCase } from '../chain/escrow';
import {
  rankEntries, eligibleBelowTop500, drawRandomWinners, listHashOf,
  seedCommitmentOf, toCsv, LB_CONFIG_KEY, DEFAULT_LB_CONFIG, type LeaderboardConfig,
} from '../chain/leaderboard';
import { addAdminLiquidityOnChain, estimateAddLiquidityFeeWei, fetchFaucetInventory, publicClient, refillFaucetOnChain, type FaucetInventoryItem } from '../chain/client';
import * as Crypto from 'expo-crypto';
import { formatUnits, isAddress, type Address } from 'viem';
import { useApp } from '../state/AppContext';
import { Card, ErrorText, Field, ConfirmPair, GhostButton, GoldButton, MainnetBanner, Row, Screen, Sub, TestnetBadge, Title, s, localizeError } from '../components/ui';
import { colors } from '../theme';
import { fmt, fmtCompact, fmtDate, parseAmount, shortAddr } from '../utils/format';
import { codeHashOf, STAKE_TIERS, fetchAdminStats, fetchPendingDiscord, fetchPendingSocial, fetchCodeOnChain, fetchRewards, fetchStaking, type AdminStats } from '../chain/rewards';
import { fetchLaunchStats, type LaunchStats } from '../chain/launch';
import { SOUL_REF, tokenBySymbol, type TokenSymbol } from '../config/tokens';
import { BadgeAdminManager } from '../components/Badges';
import { ReferralAdmin } from '../components/Referral';
import { useTxConfirm } from '../components/TxConfirm';

interface LocalCode { hash: string; code: string; points: number; maxUsers: number; expiryDays: number; createdAt: number; }
const CODES_KEY = 'lsaix.adminCodes.v1';
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
async function generateCode(): Promise<string> {
  const bytes = await Crypto.getRandomBytesAsync(24);
  const group = (offset: number) => Array.from({ length: 4 }, (_, i) => CODE_ALPHABET[bytes[offset + i]! % CODE_ALPHABET.length]).join('');
  return `LS-${group(0)}-${group(4)}-${group(8)}`;
}
const FAUCET_REFILL_KEY = 'lsaix.faucetRefill';
interface FaucetRefillSettings { enabled: boolean; thresholdClaims: number; targetClaims: number; }

/** Faucet monitor: mint-on-claim tokens never run dry; funded SOUL is
 *  checked automatically, the admin is alerted when low, and the refill
 *  from the project wallet is prepared for signing. */
function FaucetAdminMonitor() {
  const app = useApp(); const { t } = app;
  const tx = useTxConfirm();
  const [settings, setSettings] = useState<FaucetRefillSettings>({ enabled: true, thresholdClaims: 200, targetClaims: 1000 });
  const [inventory, setInventory] = useState<FaucetInventoryItem[]>([]);
  const [busy, setBusy] = useState(false);
  const alertedRef = useRef('');
  const autoOpenedRef = useRef('');
  useEffect(() => {
    AsyncStorage.getItem(FAUCET_REFILL_KEY).then((r) => {
      if (!r) return;
      const v = JSON.parse(r) as Partial<FaucetRefillSettings>;
      setSettings({
        enabled: v.enabled !== false,
        thresholdClaims: Math.min(1000000, Math.max(1, Number(v.thresholdClaims) || 200)),
        targetClaims: Math.min(10000000, Math.max(1, Number(v.targetClaims) || 1000)),
      });
    }).catch(() => undefined);
  }, []);
  const save = (next: FaucetRefillSettings) => {
    setSettings(next);
    AsyncStorage.setItem(FAUCET_REFILL_KEY, JSON.stringify(next)).catch(() => undefined);
  };
  const refresh = useCallback(async () => {
    setInventory(await fetchFaucetInventory().catch(() => [] as FaucetInventoryItem[]));
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    if (!settings.enabled) return undefined;
    const id = setInterval(() => { void refresh(); }, 60000);
    return () => clearInterval(id);
  }, [settings.enabled, refresh]);
  const low = inventory.filter((x) => x.claimsLeft !== null && x.claimsLeft < BigInt(settings.thresholdClaims));
  const refillItems = inventory
    .filter((x) => x.claimsLeft !== null && x.claimsLeft < BigInt(settings.targetClaims))
    .map((x) => {
      const want = BigInt(settings.targetClaims) * x.amount - x.faucetBalance;
      return { ...x, refill: want > x.ownerBalance ? x.ownerBalance : want };
    })
    .filter((x) => x.refill > 0n);
  const openRefill = useCallback(() => {
    if (!app.account || refillItems.length === 0) return;
    const account = app.account;
    tx.confirm({
      title: t.faucetRefill,
      rows: refillItems.map((x) => [x.symbol, `${fmt(x.refill, tokenBySymbol(x.symbol).decimals, 6)} ${x.symbol}`] as [string, string]),
      platformFeeSoul: null,
      networkFee: t.gasPaidInEth,
      action: async () => {
        setBusy(true);
        try {
          await refillFaucetOnChain(account, refillItems.map((x) => ({ token: x.token, amount: x.refill })));
          void refresh();
        } finally { setBusy(false); }
      },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inventory, settings.targetClaims, app.account, t]);
  useEffect(() => {
    if (!settings.enabled || low.length === 0) return;
    const key = low.map((x) => `${x.symbol}:${x.claimsLeft}`).join(',');
    if (alertedRef.current !== key) {
      alertedRef.current = key;
      Alert.alert(t.faucetRefillSettings,
        `${t.faucetLowBalance} ${low.map((x) => `${x.symbol}: ${x.claimsLeft} ${t.faucetClaimsLeft}`).join(' · ')}`);
    }
    if (app.isOwner && autoOpenedRef.current !== key) {
      autoOpenedRef.current = key;
      openRefill();
    }
  }, [settings.enabled, low, app.isOwner, t, openRefill]);
  return (
    <Card>
      <Title>{t.faucetRefillSettings}</Title>
      <Sub>{t.faucetRefillNote}</Sub>
      {low.length > 0 && <Text style={{ color: colors.danger, fontWeight: '800' }}>⚠️ {t.faucetLowBalance}</Text>}
      {inventory.map((x) => (
        <Row key={x.token}>
          <Text style={s.label}>{x.symbol} · {fmt(x.amount, tokenBySymbol(x.symbol).decimals, 6)}</Text>
          <Text style={s.value}>{x.claimsLeft === null ? t.faucetUnlimited : `${x.claimsLeft.toString()} ${t.faucetClaimsLeft}`}</Text>
        </Row>
      ))}
      {inventory.length === 0 && <Sub>{t.loading}</Sub>}
      <Row>
        <Text style={[s.label, { flex: 1 }]}>{t.faucetAutoRefill}</Text>
        <Switch value={settings.enabled} onValueChange={(v) => save({ ...settings, enabled: v })} />
      </Row>
      <Row>
        <View style={{ flex: 1 }}><Text style={s.label}>{t.faucetThresholdClaims}</Text>
          <Field value={String(settings.thresholdClaims)} keyboardType="number-pad"
            onChangeText={(v) => save({ ...settings, thresholdClaims: Math.min(1000000, Math.max(1, parseInt(v.replace(/\D/g, ''), 10) || 1)) })} /></View>
        <View style={{ flex: 1 }}><Text style={s.label}>{t.faucetTargetClaims}</Text>
          <Field value={String(settings.targetClaims)} keyboardType="number-pad"
            onChangeText={(v) => save({ ...settings, targetClaims: Math.min(10000000, Math.max(1, parseInt(v.replace(/\D/g, ''), 10) || 1)) })} /></View>
      </Row>
      <GoldButton busy={busy} disabled={!app.isOwner || refillItems.length === 0} label={t.faucetRefill} onPress={openRefill} />
      {!app.isOwner && <Sub>{t.faucetOwnerSignNote} {shortAddr(app.ownerAddress)}</Sub>}
      {tx.element}
    </Card>
  );
}


/** Admin liquidity top-up (web twin): pick any existing Robinhood pool,
 *  see its reserves and the owner wallet balances, enter one side (the
 *  other is quoted at the current pool ratio, still editable), quick
 *  amounts / balance percentages, then the equal accept/reject
 *  confirmation sheet (amounts actually pulled, expected LP, share
 *  after, network fee) before approve + addLiquidity through the
 *  router. Owner wallet only. The WETH side is paid in native ETH
 *  (addLiquidityETH wraps it), since the owner holds ETH, not WETH. */
function AdminLiquidity() {
  const app = useApp(); const { t } = app;
  const tx = useTxConfirm();
  const pools = app.poolsOnChain;
  const balances = app.balances;
  const [sel, setSel] = useState('');
  const [amtA, setAmtA] = useState('');
  const [amtB, setAmtB] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { void app.refresh(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const pool = pools.find((x) => `${x.a}/${x.b}` === sel)
    ?? pools.find((x) => x.a === 'SOUL' && x.b === 'tUSDC') ?? pools[0] ?? null;
  const key = pool ? `${pool.a}/${pool.b}` : '';
  const execSym = (sym: TokenSymbol): TokenSymbol => (sym === 'WETH' ? 'ETH' : sym);
  const balOf = (sym: TokenSymbol): bigint => balances[execSym(sym)] ?? 0n;
  const balEff = (sym: TokenSymbol): bigint => {
    const bal = balOf(sym);
    return execSym(sym) === 'ETH' && bal > 10n ** 16n ? bal - 10n ** 16n : bal;
  };
  const rawToInput = (raw: bigint, sym: TokenSymbol): string =>
    formatUnits(raw, tokenBySymbol(execSym(sym)).decimals);
  const hasReserves = !!pool && pool.reserveA > 0n && pool.reserveB > 0n;
  const maxPossibleA = (): bigint => {
    if (!pool || !hasReserves) return balEff(pool?.a ?? 'SOUL');
    const byB = (balEff(pool.b) * pool.reserveA) / pool.reserveB;
    const byA = balEff(pool.a);
    return byA < byB ? byA : byB;
  };
  const setFromA = (rawA: bigint) => {
    if (!pool) return;
    setAmtA(rawA > 0n ? rawToInput(rawA, pool.a) : '');
    if (hasReserves && rawA > 0n) setAmtB(rawToInput((rawA * pool.reserveB) / pool.reserveA, pool.b));
  };
  const prefilledFor = useRef('');
  useEffect(() => {
    if (!pool || prefilledFor.current === key) return;
    if (balOf(pool.a) === 0n && balOf(pool.b) === 0n) return; // balances not loaded yet
    prefilledFor.current = key;
    if (hasReserves) {
      const cap = maxPossibleA() / 2n;
      const want = pool.reserveA * 10n;
      setFromA(want < cap ? want : cap > 0n ? cap : maxPossibleA());
    } else {
      const refPrice = (sym: TokenSymbol): number => {
        switch (sym) {
          case 'SOUL': case 'ETH': case 'WETH': return SOUL_REF.tusdc;
          case 'tUSDC': case 'tUSDT': case 'tDAI': case 'USDT': return 1;
          case 'tWBTC': return SOUL_REF.tusdc / SOUL_REF.twbtc;
          case 'tLINK': return SOUL_REF.tusdc / SOUL_REF.tlink;
          default: return 0;
        }
      };
      const aRaw = parseAmount('1000', tokenBySymbol(execSym(pool.a)).decimals);
      const useA = aRaw <= balEff(pool.a) ? aRaw : balEff(pool.a) / 2n;
      setAmtA(useA > 0n ? rawToInput(useA, pool.a) : '');
      const refA = refPrice(pool.a), refB = refPrice(pool.b);
      if (useA > 0n && refA > 0 && refB > 0) {
        const bNum = (Number(formatUnits(useA, tokenBySymbol(execSym(pool.a)).decimals)) * refA) / refB;
        setAmtB(String(bNum));
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, balances]);
  const chip = (label: string, active: boolean, disabled: boolean, onPress: () => void) => (
    <Pressable key={label} disabled={disabled} onPress={onPress}
      style={{ paddingHorizontal: 12, paddingVertical: 10, borderRadius: 999, borderWidth: 1,
        borderColor: active ? colors.gold : colors.border,
        backgroundColor: active ? colors.surface2 : 'transparent', opacity: disabled ? 0.4 : 1 }}>
      <Text style={{ color: active ? colors.gold : colors.text, fontWeight: '700' }}>{label}</Text>
    </Pressable>
  );
  if (!pool) {
    return (
      <Card>
        <Title>💧 {t.addLiquidity}</Title>
        <Sub>{t.liqAdminNote}</Sub>
        <Sub>{t.loading}</Sub>
      </Card>
    );
  }
  const eA = execSym(pool.a), eB = execSym(pool.b);
  const labelOf = (sym: TokenSymbol): string => (sym === 'WETH' ? 'ETH (WETH)' : sym);
  const amtARaw = parseAmount(amtA, tokenBySymbol(eA).decimals);
  const amtBRaw = parseAmount(amtB, tokenBySymbol(eB).decimals);
  let optA = amtARaw, optB = amtBRaw;
  if (hasReserves && amtARaw > 0n && amtBRaw > 0n) {
    const bOptimal = (amtARaw * pool.reserveB) / pool.reserveA;
    if (bOptimal <= amtBRaw) optB = bOptimal; else optA = (amtBRaw * pool.reserveA) / pool.reserveB;
  }
  const sqrt = (v: bigint): bigint => {
    if (v <= 0n) return 0n;
    let x = v, y = (x + 1n) / 2n;
    while (y < x) { x = y; y = (x + v / x) / 2n; }
    return x;
  };
  const minted = optA <= 0n || optB <= 0n ? 0n
    : hasReserves && pool.lpTotal > 0n
      ? (() => { const mA = (optA * pool.lpTotal) / pool.reserveA; const mB = (optB * pool.lpTotal) / pool.reserveB; return mA < mB ? mA : mB; })()
      : sqrt(optA * optB);
  const shareAfter = pool.lpTotal + minted > 0n
    ? Number(((pool.lpMine + minted) * 10000n) / (pool.lpTotal + minted)) / 100 : 0;
  const ethBal = balances.ETH ?? 0n;
  const insufficient = optA > balOf(pool.a) || optB > balOf(pool.b)
    || ethBal === 0n || (eA === 'ETH' && optA >= ethBal) || (eB === 'ETH' && optB >= ethBal);
  const onAmtA = (v: string) => {
    setAmtA(v);
    if (hasReserves) {
      const raw = parseAmount(v, tokenBySymbol(eA).decimals);
      if (raw > 0n) setAmtB(rawToInput((raw * pool.reserveB) / pool.reserveA, pool.b));
    }
  };
  const onAmtB = (v: string) => {
    setAmtB(v);
    if (hasReserves) {
      const raw = parseAmount(v, tokenBySymbol(eB).decimals);
      if (raw > 0n) setAmtA(rawToInput((raw * pool.reserveA) / pool.reserveB, pool.a));
    }
  };
  const quickDisabled = (rawA: bigint): boolean => rawA <= 0n || rawA > balOf(pool.a)
    || (hasReserves && (rawA * pool.reserveB) / pool.reserveA > balOf(pool.b));
  const row = (label: string, value: string) => (
    <Row><Text style={s.label}>{label}</Text><Text style={s.value}>{value}</Text></Row>
  );
  const openConfirm = async () => {
    if (!app.isOwner || !app.account) { Alert.alert(t.addLiquidity, t.liqOwnerOnlyNote); return; }
    const account = app.account;
    const feeWei = await estimateAddLiquidityFeeWei(account.address, eA, eB, optA, optB).catch(() => null);
    tx.confirm({
      title: `${t.addLiquidity}: ${key}`,
      rows: [
        [t.liqSelectPool, key],
        [labelOf(pool.a), `${fmt(optA, tokenBySymbol(eA).decimals, 8)} ${eA}`],
        [labelOf(pool.b), `${fmt(optB, tokenBySymbol(eB).decimals, 8)} ${eB}`],
        [t.liqExpectedLp, `≈ ${fmt(minted, 18, 8)} LP`],
        [t.liqShareAfter, `${shareAfter.toFixed(2)}%`],
        [t.reserves, `${fmt(pool.reserveA + optA, tokenBySymbol(pool.a).decimals, 4)} ${pool.a} / ${fmt(pool.reserveB + optB, tokenBySymbol(pool.b).decimals, 4)} ${pool.b}`],
      ],
      platformFeeSoul: null,
      networkFee: feeWei !== null ? `≈ ${fmt(feeWei, 18, 8)} ETH` : t.gasPaidInEth,
      total: `${fmt(optA, tokenBySymbol(eA).decimals, 8)} ${eA} + ${fmt(optB, tokenBySymbol(eB).decimals, 8)} ${eB}`,
      action: async () => {
        setBusy(true);
        try { return await addAdminLiquidityOnChain(account, eA, eB, amtARaw, amtBRaw); }
        finally { setBusy(false); }
      },
    });
  };
  return (
    <Card>
      <Title>💧 {t.addLiquidity}</Title>
      <Sub>{t.liqAdminNote}</Sub>
      {!app.isOwner && <Text style={{ color: colors.danger, fontWeight: '800' }}>🔒 {t.liqOwnerOnlyNote}</Text>}
      <Text style={s.label}>{t.liqSelectPool}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {pools.map((x) => {
          const k = `${x.a}/${x.b}`;
          return chip(k, k === key, false, () => { prefilledFor.current = ''; setSel(k); });
        })}
      </View>
      {row(t.reserves, `${fmt(pool.reserveA, tokenBySymbol(pool.a).decimals, 6)} ${pool.a} / ${fmt(pool.reserveB, tokenBySymbol(pool.b).decimals, 6)} ${pool.b}`)}
      {row(t.liqOwnerBalance, `${fmt(balOf(pool.a), tokenBySymbol(eA).decimals, 6)} ${eA} / ${fmt(balOf(pool.b), tokenBySymbol(eB).decimals, 6)} ${eB}`)}
      {row(t.yourLp, pool.lpTotal > 0n ? `${(Number((pool.lpMine * 10000n) / pool.lpTotal) / 100).toFixed(2)}% · ${fmt(pool.lpMine, 18, 8)} LP` : '—')}
      {!hasReserves && <Text style={{ color: colors.warn, fontWeight: '700' }}>⚠️ {t.liqEmptyPool}</Text>}
      {(pool.a === 'WETH' || pool.b === 'WETH') && <Sub>{t.liqEthWethNote}</Sub>}
      <Text style={s.label}>{labelOf(pool.a)} · {t.balance}: {fmt(balOf(pool.a), tokenBySymbol(eA).decimals, 6)}</Text>
      <Field value={amtA} onChangeText={(v) => onAmtA(v.replace(/[^0-9.]/g, ''))} keyboardType="decimal-pad" placeholder="0.0" />
      <Text style={s.label}>{labelOf(pool.b)} · {t.balance}: {fmt(balOf(pool.b), tokenBySymbol(eB).decimals, 6)}</Text>
      <Field value={amtB} onChangeText={(v) => onAmtB(v.replace(/[^0-9.]/g, ''))} keyboardType="decimal-pad" placeholder="0.0" />
      <Text style={s.label}>{t.liqQuickAmounts} ({labelOf(pool.a)})</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {[100, 1000, 10000, 100000].map((n) => {
          const raw = parseAmount(String(n), tokenBySymbol(eA).decimals);
          return chip(n.toLocaleString('en-US'), false, quickDisabled(raw), () => setFromA(raw));
        })}
        {[1, 5, 10, 25, 50].map((pct) => {
          const raw = (balEff(pool.a) * BigInt(pct)) / 100n;
          return chip(`${pct}%`, false, quickDisabled(raw), () => setFromA(raw));
        })}
        {hasReserves && chip(t.liqMaxPossible, false, maxPossibleA() <= 0n, () => setFromA(maxPossibleA()))}
      </View>
      {row(t.liqExpectedLp, `≈ ${fmt(minted, 18, 8)} LP`)}
      {row(t.liqShareAfter, `${shareAfter.toFixed(2)}%`)}
      <Sub>{t.liqApproveNote}</Sub>
      <GoldButton busy={busy}
        disabled={!app.isOwner || amtARaw <= 0n || amtBRaw <= 0n || insufficient}
        label={amtARaw <= 0n || amtBRaw <= 0n ? t.enterAmount : insufficient ? t.insufficient : `${t.addLiquidity}: ${key}`}
        onPress={() => void openConfirm()} />
      {tx.element}
    </Card>
  );
}

export default function Admin() {
  const app = useApp(); const { t } = app;
  const tx = useTxConfirm();
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [launchStats, setLaunchStats] = useState<LaunchStats | null>(null);
  const [loadingStats, setLoadingStats] = useState(false);
  const [pending, setPending] = useState<Address[]>([]);
  const [pendingDiscord, setPendingDiscord] = useState<Address[]>([]);
  const [localCodes, setLocalCodes] = useState<LocalCode[]>([]);
  const [codeChain, setCodeChain] = useState<Record<string, { redeemed: number; active: boolean }>>({});
  const [newCode, setNewCode] = useState<string | null>(null);
  const [codePoints, setCodePoints] = useState('100'); const [codeMax, setCodeMax] = useState('10'); const [codeExpiry, setCodeExpiry] = useState('30');
  const [feeTo, setFeeTo] = useState(''); const [feeBpsInput, setFeeBpsInput] = useState(String(app.feeBps));
  const [faucetSoul, setFaucetSoul] = useState('0.01'); const [faucetUsdc, setFaucetUsdc] = useState('0'); const [faucetHours, setFaucetHours] = useState('24');
  const [awardAddr, setAwardAddr] = useState(''); const [awardAmt, setAwardAmt] = useState('50');
  const [sched, setSched] = useState<[string, string, string]>(['10', '50', '100']);
  const [aprInputs, setAprInputs] = useState<string[]>(STAKE_TIERS.map((x) => String(x.aprBps / 100)));
  const [projFee, setProjFee] = useState('500'); const [creationFeeEth, setCreationFeeEth] = useState('0.01');
  const [cancelId, setCancelId] = useState('');
  const [modAddr, setModAddr] = useState(''); const [modReason, setModReason] = useState('');
  const [modProfile, setModProfile] = useState<ModRecord | null>(null);
  const [modLists, setModLists] = useState<ModRecord[]>([]);
  const [modHistory, setModHistory] = useState<{ action: string; address: string; at: number; hash: string }[]>([]);
  const [modStats, setModStats] = useState<{ points: bigint; volume: bigint; staked: bigint; checkIns: bigint } | null>(null);
  const [lbChain, setLbChain] = useState<{ user: string; points: bigint }[]>([]);
  const [escrowCases, setEscrowCases] = useState<EscrowCase[]>([]);
  const [modPresaleId, setModPresaleId] = useState('0');
  const [unbanToo, setUnbanToo] = useState(true);
  const [lbCfg, setLbCfg] = useState<LeaderboardConfig>(DEFAULT_LB_CONFIG);
  const [lbSnapshot, setLbSnapshot] = useState<string | null>(null);
  const [lbSeed, setLbSeed] = useState(''); const [lbCommit, setLbCommit] = useState('');
  const [lbWinners, setLbWinners] = useState<string>('');
  const [ps, setPs] = useState(app.platformSettings);
  useEffect(() => { setPs(app.platformSettings); }, [app.platformSettings]);
  useEffect(() => {
    AsyncStorage.getItem(LB_CONFIG_KEY).then((r) => {
      if (r) setLbCfg({ ...DEFAULT_LB_CONFIG, ...(JSON.parse(r) as LeaderboardConfig) });
    }).catch(() => undefined);
  }, []);
  const lbRanked = () => rankEntries(lbChain.map((x) => ({
    address: x.user, points: Number(x.points), checkIns: 1,
  })));
  const locked = app.chainId === 1;

  const load = useCallback(async () => {
    setLoadingStats(true); setErr(null);
    try {
      const [st, ls, pend, pendDiscord, lb] = await Promise.all([
        fetchAdminStats(), fetchLaunchStats().catch(() => null), fetchPendingSocial(), fetchPendingDiscord(),
        app.address ? fetchRewards(app.address).then((r) => r.leaderboard).catch(() => []) : Promise.resolve([]),
      ]);
      setStats(st); setLaunchStats(ls); setPending(pend); setPendingDiscord(pendDiscord); setLbChain(lb);
    } catch (e) { setErr(localizeError(t, e instanceof Error ? e.message : String(e))); }
    finally { setLoadingStats(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app.address]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    // Plaintext promo codes are bearer secrets: keep them in SecureStore,
    // migrating (and deleting) any legacy AsyncStorage copy.
    (async () => {
      try {
        const secure = await SecureStore.getItemAsync(CODES_KEY);
        if (secure) { setLocalCodes(JSON.parse(secure) as LocalCode[]); return; }
        const legacy = await AsyncStorage.getItem(CODES_KEY);
        if (legacy) {
          setLocalCodes(JSON.parse(legacy) as LocalCode[]);
          await SecureStore.setItemAsync(CODES_KEY, legacy);
          await AsyncStorage.removeItem(CODES_KEY);
        }
      } catch { /* ignore */ }
    })();
  }, []);
  useEffect(() => {
    fetchModLists().then((r) => { setModLists(r.records); setModHistory(r.history); }).catch(() => undefined);
    fetchEscrowCases().then(setEscrowCases).catch(() => undefined);
  }, [app.activity.length]);
  useEffect(() => {
    if (!localCodes.length) return;
    localCodes.forEach((c) => {
      fetchCodeOnChain(c.hash).then((info) =>
        setCodeChain((prev) => ({ ...prev, [c.hash]: { redeemed: Number(info.redeemedCount), active: info.active } })))
        .catch(() => undefined);
    });
  }, [localCodes]);

  if (!app.adminUnlocked) {
    return (
      <Screen><ScrollView contentContainerStyle={{ gap: 12 }}>
        <Title>🔒 {t.adminTitle}</Title>
        <TestnetBadge compact />
        <Card><Sub>{t.adminLocked}</Sub><Sub>💧 {t.liqOwnerOnlyNote}</Sub><Sub>{t.address}: {shortAddr(app.address)}</Sub></Card>
      </ScrollView></Screen>
    );
  }
  // Every admin transaction goes through the wallet-style confirm sheet.
  const run = (fn: () => Promise<void>, after?: () => void, title?: string, rows?: [string, string][]) => {
    tx.confirm({ title: title ?? t.adminTitle, rows: rows ?? [[t.adminTitle, title ?? t.confirm]],
      platformFeeSoul: null,
      networkFee: t.gasPaidInEth,
      action: async () => { setBusy(true); try { await fn(); } finally { setBusy(false); } },
      after: () => { after?.(); void load(); } });
  };
  const runLocal = (fn: () => Promise<void>) => {
    setBusy(true); setErr(null);
    fn().then(() => Alert.alert(t.success, t.txSent))
      .catch((e) => setErr(localizeError(t, e instanceof Error ? e.message : String(e))))
      .finally(() => setBusy(false));
  };
  const statRow = (label: string, value: string) => (
    <Row><Text style={s.label}>{label}</Text><Text style={s.value}>{value}</Text></Row>
  );
  const feesList = (stats?.feesByToken ?? []).map((f) => ({ symbol: f.symbol, amount: f.amount }));
  const faucetPaused = stats?.faucetPaused;
  const pendingList: { user: Address; handle?: string }[] = pending.map((user) => ({ user }));
  const pendingDiscordList: { user: Address; handle?: string }[] = pendingDiscord.map((user) => ({ user }));

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 24 }}>
        <Title>♛ {t.adminTitle}</Title>
        <TestnetBadge compact />
        <MainnetBanner /><ErrorText text={err} />
        <Card>
          <Row><Title>{t.activity}</Title>
            <GhostButton label={t.refresh} onPress={() => { void app.refresh(); void load(); }} /></Row>
          {loadingStats && <ActivityIndicator color={colors.gold} />}
          {stats && <>
            {statRow(t.uniqueUsers, String(stats.uniqueUsers))}
            {statRow(t.txCount, String(stats.txCount))}
            {statRow(t.totalVolumeStat, `${fmtCompact(stats.totalVolume, 6)} tUSDC`)}
            {statRow(t.poolsCount, String(stats.poolsCount))}
            {statRow(t.tvl, `$${fmtCompact(stats.tvlTusdc, 6)}`)}
            {statRow(t.totalPointsIssued, stats.totalPointsIssued.toString())}
            {statRow(t.totalStaked, stats.totalStaked === null ? '…' : `${fmtCompact(stats.totalStaked, 18)} SOUL`)}
            {statRow(t.rewardsPool, stats.rewardsPool === null ? '…' : `${fmtCompact(stats.rewardsPool, 18)} SOUL`)}
            {statRow(t.codesStat, `${stats.codesCreated.toString()} / ${stats.codesRedeemed.toString()}`)}
            {statRow(t.checkinsStat, `${stats.checkInsAll.toString()} / ${stats.checkInsToday}`)}
            {stats.poolRows.map((p) => (
              <Text key={p.pair} style={s.label}>{p.a}/{p.b}: {fmtCompact(p.reserveA, tokenBySymbol(p.a).decimals)} · {fmtCompact(p.reserveB, tokenBySymbol(p.b).decimals)}</Text>
            ))}
          </>}
          <Sub>{t.scanNote}</Sub>
        </Card>

        <AdminLiquidity />

        <Card>
          <Title>{t.launchpadStats}</Title>
          {launchStats ? <>
            {statRow(t.tokensCreatedStat, launchStats.tokensCreated.toString())}
            {statRow(t.presalesStat, launchStats.presales.toString())}
            {statRow(t.totalRaisedStat, fmt(launchStats.totalRaised, 18, 3))}
            {statRow(t.launchFeesStat, fmt(launchStats.totalFees, 18, 4))}
          </> : <Sub>{t.loading}</Sub>}
          <Row>
            <GhostButton grow label={`${t.pauseLaunchpad}`} disabled={locked || busy} onPress={() => run(() => app.doPauseLaunchpad(true))} />
            <GhostButton grow label={t.unpause} disabled={locked || busy} onPress={() => run(() => app.doPauseLaunchpad(false))} />
          </Row>
          <Text style={s.label}>{t.setProjectFee}</Text>
          <Row><Field value={projFee} onChangeText={setProjFee} keyboardType="number-pad" style={{ flex: 1 }} />
            <GhostButton label={t.applyConfig} disabled={locked || busy} onPress={() => run(() => app.doSetProjectFeeBps(parseInt(projFee, 10) || 0))} /></Row>
          <Text style={s.label}>{t.setCreationFee}</Text>
          <Row><Field value={creationFeeEth} onChangeText={setCreationFeeEth} keyboardType="decimal-pad" style={{ flex: 1 }} />
            <GhostButton label={t.applyConfig} disabled={locked || busy} onPress={() => run(() => app.doSetCreationFee(parseAmount(creationFeeEth, 18)))} /></Row>
          <Text style={s.label}>{t.moderation}</Text>
          <Row><Field value={cancelId} onChangeText={setCancelId} placeholder={t.presaleId} keyboardType="number-pad" style={{ flex: 1 }} />
            <GhostButton label={t.cancelPresale} disabled={locked || busy || cancelId === ''} onPress={() => run(() => app.doCancelPresale(parseInt(cancelId, 10) || 0))} /></Row>
        </Card>

        <Card>
          <Title>{t.feesCollected}</Title>
          {feesList.length === 0 && <Sub>{t.noFeesYet}</Sub>}
          {feesList.map((f) => statRow(f.symbol, `${fmt(f.amount, tokenBySymbol(f.symbol).decimals, 6)} ${f.symbol}`))}
          <Text style={s.label}>{t.feeBpsTitle} · {t.currentFee}: {(app.feeBps / 100).toFixed(2)}%</Text>
          <Row><Field value={feeBpsInput} onChangeText={setFeeBpsInput} keyboardType="number-pad" style={{ flex: 1 }} />
            <GhostButton label={t.setFeeBps} disabled={locked || busy || (parseInt(feeBpsInput, 10) || 0) > 500}
              onPress={() => run(() => app.doSetFeeBps(parseInt(feeBpsInput, 10) || 0), undefined, t.feeToTitle, [[t.platformFeeSoul, `${((parseInt(feeBpsInput, 10) || 0) / 100).toFixed(2)}%`]])} /></Row>
          {(parseInt(feeBpsInput, 10) || 0) > 500 && <ErrorText text="max 500 bps (5%)" />}
        </Card>

        <Card>
          <Title>{t.faucetAdmin}</Title>
          <Row><Text style={s.label}>{faucetPaused === null || faucetPaused === undefined ? '—' : faucetPaused ? t.pausedState : t.runningState}</Text>
            <Row>
              <GhostButton grow label={t.pause} disabled={locked || busy} onPress={() => run(() => app.doFaucetPause(true))} />
              <GhostButton grow label={t.unpause} disabled={locked || busy} onPress={() => run(() => app.doFaucetPause(false))} />
            </Row></Row>
          <Text style={s.label}>SOUL / tUSDC / cooldown (h)</Text>
          <Row>
            <Field value={faucetSoul} onChangeText={setFaucetSoul} keyboardType="decimal-pad" style={{ flex: 1 }} />
            <Field value={faucetUsdc} onChangeText={setFaucetUsdc} keyboardType="decimal-pad" style={{ flex: 1 }} />
            <Field value={faucetHours} onChangeText={setFaucetHours} keyboardType="decimal-pad" style={{ flex: 1 }} />
          </Row>
          <GoldButton busy={busy} disabled={locked} label={t.confirm}
            onPress={() => run(() => app.doFaucetConfig(parseFloat(faucetSoul) || 0, parseFloat(faucetUsdc) || 0, parseFloat(faucetHours) || 0))} />
          <Title>{t.feeToTitle}</Title>
          <Sub>{t.currentFeeTo}: {stats?.feeTo || '—'}</Sub>
          <Field value={feeTo} onChangeText={setFeeTo} placeholder="0x…" autoCapitalize="none" />
          <GoldButton busy={busy} disabled={locked || !isAddress(feeTo.trim())} label={t.setFeeTo}
            onPress={() => run(() => app.doSetFeeTo(feeTo.trim() as Address), () => setFeeTo(''), t.setFeeTo, [[t.address, feeTo.trim()]])} />
        </Card>

        <FaucetAdminMonitor />

        <Card>
          <Title>🎁 {t.createCodeTitle}</Title>
          <Row>
            <View style={{ flex: 1 }}><Text style={s.label}>{t.codePoints}</Text><Field value={codePoints} onChangeText={setCodePoints} keyboardType="number-pad" /></View>
            <View style={{ flex: 1 }}><Text style={s.label}>{t.codeMaxUsers}</Text><Field value={codeMax} onChangeText={setCodeMax} keyboardType="number-pad" /></View>
            <View style={{ flex: 1 }}><Text style={s.label}>{t.codeExpiryDays}</Text><Field value={codeExpiry} onChangeText={setCodeExpiry} keyboardType="number-pad" /></View>
          </Row>
          <GoldButton busy={busy} disabled={locked} label={t.generateCode} onPress={() => run(async () => {
            const pts = boundedInt(codePoints, 1, 1_000_000);
            const maxU = boundedInt(codeMax, 1, 100_000);
            const exp = boundedInt(codeExpiry, 0, 3650);
            if ([pts, maxU, exp].some(Number.isNaN)) throw new Error(t.invalidAmount);
            const code = await generateCode();
            const hash = await app.doCreateCode(code, pts, maxU, exp);
            const entry: LocalCode = { hash, code, points: pts, maxUsers: maxU, expiryDays: exp, createdAt: Date.now() };
            const next = [entry, ...localCodes];
            setLocalCodes(next);
            await SecureStore.setItemAsync(CODES_KEY, JSON.stringify(next));
            setNewCode(code);
          })} />
          {newCode && <>
            <Text selectable style={{ color: colors.gold, fontSize: 22, fontWeight: '900', textAlign: 'center' }}>{newCode}</Text>
            <Sub>{t.codeShownOnce}</Sub>
            <Row>
              <GhostButton label={t.copy} onPress={() => void copySensitive(newCode).then(() => Alert.alert(t.copied, t.clipboardWarn))} />
              <GhostButton label={t.share} onPress={() => void Share.share({ message: newCode })} />
            </Row>
          </>}
          <Title>{t.myCodes}</Title>
          {localCodes.length === 0 && <Sub>{t.noActivity}</Sub>}
          {localCodes.map((c) => {
            const redeemed = codeChain[c.hash]?.redeemed ?? 0;
            const active = codeChain[c.hash]?.active ?? true;
            return (
              <View key={c.hash} style={{ gap: 4, borderBottomColor: colors.border, borderBottomWidth: 1, paddingVertical: 8 }}>
                <Row><Text selectable style={s.value}>{c.code}</Text>
                  <Text style={{ color: active ? colors.success : colors.danger, fontWeight: '800' }}>{active ? t.active : t.codeInactive}</Text></Row>
                <Text style={s.label}>{c.points} {t.pts} · {t.redeemedOf} {redeemed}/{c.maxUsers} · {c.expiryDays > 0 ? `${t.expires} ${fmtDate(c.createdAt + c.expiryDays * 86400000)}` : t.noExpiry}</Text>
                <Row>
                  <GhostButton label={t.copy} onPress={() => void copySensitive(c.code)} />
                  <GhostButton label={t.deactivate} disabled={locked || busy || !active}
                    onPress={() => run(() => app.doDeactivateCode(c.hash))} />
                </Row>
              </View>
            );
          })}
          <Sub>hash: {newCode ? shortAddr(codeHashOf(newCode)) : '—'}</Sub>
        </Card>

        <Card>
          <Title>{t.pendingClaims}</Title>
          {pendingList.length === 0 && <Sub>{t.noPendingClaims}</Sub>}
          {pendingList.map((p) => (
            <View key={p.user} style={{ gap: 6 }}>
              <Text style={s.value}>{shortAddr(p.user)}{p.handle ? ` · @${p.handle.replace(/^@/, '')}` : ''}</Text>
              <ConfirmPair rejectLabel={t.rejectClaim} confirmLabel={t.approveClaim}
                disabled={locked || busy}
                onReject={() => run(() => app.doReviewSocial(p.user, false))}
                onConfirm={() => run(() => app.doReviewSocial(p.user, true))} />
            </View>
          ))}
        </Card>

        <Card>
          <Title>{t.discordTitle}</Title>
          {pendingDiscordList.length === 0 && <Sub>{t.noPendingClaims}</Sub>}
          {pendingDiscordList.map((p) => (
            <View key={p.user} style={{ gap: 6 }}>
              <Text style={s.value}>{shortAddr(p.user)}{p.handle ? ` · ${p.handle}` : ''}</Text>
              <ConfirmPair rejectLabel={t.rejectClaim} confirmLabel={t.approveClaim}
                disabled={locked || busy}
                onReject={() => run(() => app.doReviewDiscord(p.user, false))}
                onConfirm={() => run(() => app.doReviewDiscord(p.user, true))} />
            </View>
          ))}
        </Card>

        <Card>
          <Title>{t.awardTitle}</Title>
          <Field value={awardAddr} onChangeText={setAwardAddr} placeholder={t.awardAddress} autoCapitalize="none" />
          <Field value={awardAmt} onChangeText={setAwardAmt} placeholder={t.awardAmount} keyboardType="number-pad" />
          <GoldButton busy={busy} disabled={locked || !isAddress(awardAddr.trim())} label={t.awardBtn}
            onPress={() => run(() => app.doAwardPoints(awardAddr.trim() as Address, parseInt(awardAmt, 10) || 0), undefined, t.awardTitle, [[t.address, awardAddr.trim()], [t.myPoints, awardAmt]])} />
        </Card>


        <Card>
          <Title>🛡 {t.modTitle}</Title>
          <Sub>{t.escrowCopy}</Sub>
          <Field value={modAddr} onChangeText={setModAddr} placeholder={t.modSearch}
            autoCapitalize="none" autoCorrect={false} maxLength={42} />
          <Row>
            <GhostButton label={t.modSearch} disabled={!isAddress(modAddr.trim())} onPress={() => runLocal(async () => {
              const target = modAddr.trim() as Address;
              setModProfile(await fetchModRecord(target));
              const [rw, stk] = await Promise.all([
                fetchRewards(target).catch(() => null),
                fetchStaking(target).catch(() => null),
              ]);
              setModStats(rw ? {
                points: rw.points, volume: rw.volume, checkIns: rw.totalCheckIns,
                staked: (stk?.positions ?? []).filter((x) => x.active).reduce((a, x) => a + x.amount, 0n),
              } : null);
            })} />
            {app.address && (
              <GhostButton label={t.modSelfTest} onPress={() => setModAddr(app.address!)} />
            )}
          </Row>
          {modProfile && <>
            <Title>{t.modProfile}</Title>
            {statRow(t.address, shortAddr(modProfile.address))}
            {statRow(t.modStatus, modProfile.status === 2 ? t.modBanned : modProfile.status === 1 ? t.modWarned : t.modNone)}
            {statRow(t.modWarnings, String(modProfile.warningCount))}
            {modProfile.lastReason ? statRow(t.bannedReason, modProfile.lastReason) : null}
            {modStats && <>
              {statRow(t.myPoints, modStats.points.toString())}
              {statRow(t.modStaked, `${fmt(modStats.staked, 18, 2)} SOUL`)}
              {statRow(t.modVolume, `${fmt(modStats.volume, 6, 0)} tUSDC`)}
              {statRow(t.totalCheckins, modStats.checkIns.toString())}
            </>}
          </>}
          <Text style={s.label}>{t.modReason}</Text>
          <Field value={modReason} onChangeText={setModReason} placeholder={t.modReasonPh} maxLength={280} />
          {(() => {
            const target = isAddress(modAddr.trim()) ? modAddr.trim() as Address : null;
            const confirm = (label: string, body: string, fn: () => Promise<void>) =>
              run(fn, undefined, label, [[t.address, target ?? '—'], [t.bannedReason, body || '—']]);
            const act = (action: 'warn' | 'ban' | 'unban' | 'clearWarnings', label: string) => () => {
              if (target) confirm(label, modReason, () => app.doModAction(action, target, modReason));
            };
            const conf = (kind: 'points' | 'staking' | 'presale', label: string) => () => {
              if (target) confirm(label, `${t.modConfiscateWarn}\n${modReason}`,
                () => app.doConfiscate(kind, target, modReason, boundedInt(modPresaleId, 0, 100000)));
            };
            return <>
              <Row>
                <GhostButton grow label={t.modWarn} disabled={locked || busy || !target} onPress={act('warn', t.modWarn)} />
                <GhostButton grow label={t.modBan} disabled={locked || busy || !target} onPress={act('ban', t.modBan)} />
              </Row>
              <Row>
                <GhostButton grow label={t.modUnban} disabled={locked || busy || !target} onPress={act('unban', t.modUnban)} />
                <GhostButton grow label={t.modClearWarnings} disabled={locked || busy || !target} onPress={act('clearWarnings', t.modClearWarnings)} />
              </Row>
              <Row>
                <GhostButton label={t.modConfiscatePoints} disabled={locked || busy || !target} onPress={conf('points', t.modConfiscatePoints)} />
                <GhostButton label={t.modConfiscateStaking} disabled={locked || busy || !target} onPress={conf('staking', t.modConfiscateStaking)} />
              </Row>
              <Row>
                <Field value={modPresaleId} onChangeText={setModPresaleId} placeholder={t.modPresaleId}
                  keyboardType="number-pad" style={{ width: 90 }} />
                <GhostButton label={t.modConfiscatePresale} disabled={locked || busy || !target} onPress={conf('presale', t.modConfiscatePresale)} />
              </Row>
            </>;
          })()}
          {(() => {
            const records = modLists;
            const listFor = (label: string, rows: typeof records) => <>
              <Title>{label}</Title>
              {rows.length === 0 ? <Sub>{t.modNoRecords}</Sub> : rows.map((r) => (
                <Pressable key={r.address} onPress={() => setModAddr(r.address)} style={{ paddingVertical: 6 }}>
                  <Text style={s.value}>{shortAddr(r.address)} · {r.status === 2 ? t.modBanned : r.status === 1 ? t.modWarned : t.modNone} · {t.modWarnings}: {r.warningCount}</Text>
                  {r.lastReason ? <Text style={s.label}>{r.lastReason}</Text> : null}
                </Pressable>
              ))}
            </>;
            return <>
              {listFor(t.modWarnedList, records.filter((r) => r.status === 1))}
              {listFor(t.modBannedList, records.filter((r) => r.status === 2))}
              {listFor(t.modFlaggedList, records.filter((r) => r.flagged || r.warningCount >= 2))}
            </>;
          })()}
          <Title>{t.escrowQueue}</Title>
          {(() => {
            const cases: EscrowCase[] = escrowCases;
            if (cases.length === 0) return <Sub>{t.modNoRecords}</Sub>;
            return cases.map((c) => {
              const soul = c.soul;
              const eth = c.eth;
              const releaseOk = c.status === 3 || (c.status === 0 && Date.now() > c.graceEndsAt);
              const statusLabel = [t.escrowStatusSeized, t.escrowStatusAppeal, t.escrowStatusReturned,
                t.escrowStatusRejected, t.escrowStatusReleased][c.status];
              return (
                <View key={c.id} style={{ gap: 4, borderBottomColor: colors.border, borderBottomWidth: 1, paddingVertical: 8 }}>
                  <Text style={s.value}>#{c.id} · {shortAddr(c.user)} · {statusLabel}</Text>
                  <Text style={s.label}>{c.points} {t.escrowPoints} · {fmt(soul, 18, 4)} SOUL · {fmt(eth, 18, 4)} ETH</Text>
                  <Text style={s.label}>{t.bannedReason}: {c.reason} · {fmtDate(c.createdAt)}</Text>
                  <Text style={s.label}>{t.escrowDeadline}: {fmtDate(c.appealDeadline)} · {t.escrowGrace}: {fmtDate(c.graceEndsAt)}</Text>
                  {c.appealText ? <Text style={s.label}>{t.escrowEvidence}: {c.appealText}{c.evidenceURI ? ` · ${c.evidenceURI}` : ''}{c.contact ? ` · ${c.contact}` : ''}</Text> : null}
                  <Row>
                    <GhostButton label={unbanToo ? `✓ ${t.escrowUnbanToo}` : t.escrowUnbanToo}
                      onPress={() => setUnbanToo(!unbanToo)} />
                  </Row>
                  <Row>
                    <GhostButton label={t.escrowApprove} disabled={locked || busy || c.status > 1}
                      onPress={() => Alert.alert(t.modConfirmTitle, t.escrowApprove, [
                        { text: t.cancel, style: 'cancel' },
                        { text: t.confirm, onPress: () => run(() => app.doEscrowAdmin('approve', c.id, modReason, unbanToo), undefined, t.escrowApprove, [[t.caseId, `#${c.id}`], [t.address, c.user], [t.bannedReason, modReason || '—']]) },
                      ])} />
                    <GhostButton label={t.escrowReject} disabled={locked || busy || c.status !== 1}
                      onPress={() => Alert.alert(t.modConfirmTitle, t.escrowReject, [
                        { text: t.cancel, style: 'cancel' },
                        { text: t.confirm, style: 'destructive', onPress: () => run(() => app.doEscrowAdmin('reject', c.id, modReason, false), undefined, t.escrowReject, [[t.caseId, `#${c.id}`], [t.address, c.user], [t.bannedReason, modReason || '—']]) },
                      ])} />
                  </Row>
                  <GhostButton label={t.escrowRelease} disabled={locked || busy || !releaseOk}
                    onPress={() => Alert.alert(t.modConfirmTitle, t.escrowRelease, [
                      { text: t.cancel, style: 'cancel' },
                      { text: t.confirm, style: 'destructive', onPress: () => run(() => app.doEscrowAdmin('release', c.id, modReason, false), undefined, t.escrowRelease, [[t.caseId, `#${c.id}`], [t.address, c.user], [t.bannedReason, modReason || '—']]) },
                    ])} />
                  {!releaseOk && c.status <= 1 && <Sub>{t.escrowReleaseLocked} ({fmtDate(c.graceEndsAt)})</Sub>}
                </View>
              );
            });
          })()}
          <Title>{t.modHistory}</Title>
          {modHistory.length === 0 ? <Sub>{t.modNoRecords}</Sub>
            : modHistory.slice(0, 20).map((h) => (
              <Text key={h.hash} style={s.label}>{fmtDate(h.at)} · {h.action} · {shortAddr(h.address)}</Text>
            ))}
        </Card>


        <Card>
          <Title>🏆 {t.lbAdminTitle}</Title>
          <Sub>{t.lbTiersNote}</Sub>
          <Row>
            <View style={{ flex: 1 }}><Text style={s.label}>{t.lbMinPoints}</Text>
              <Field value={String(lbCfg.minPoints)} keyboardType="number-pad"
                onChangeText={(v) => setLbCfg({ ...lbCfg, minPoints: boundedInt(v, 0, 1000000) || 0 })} /></View>
            <View style={{ flex: 1 }}><Text style={s.label}>{t.lbMinCheckins}</Text>
              <Field value={String(lbCfg.minCheckIns)} keyboardType="number-pad"
                onChangeText={(v) => setLbCfg({ ...lbCfg, minCheckIns: boundedInt(v, 0, 10000) || 0 })} /></View>
          </Row>
          <Text style={s.label}>{t.lbSnapshotDate}</Text>
          <Field value={lbCfg.snapshotDate} onChangeText={(v) => setLbCfg({ ...lbCfg, snapshotDate: v })}
            placeholder="2027-01-15" autoCapitalize="none" maxLength={10} />
          <GhostButton label={t.lbSaveConfig} onPress={() => runLocal(async () => {
            await AsyncStorage.setItem(LB_CONFIG_KEY, JSON.stringify(lbCfg));
          })} />
          <GoldButton busy={busy} label={t.lbFreeze} onPress={() => runLocal(async () => {
            const ranked = lbRanked();
            const block = String(await publicClient(46630).getBlockNumber());
            const snap = {
              frozenAt: new Date().toISOString(), block, config: lbCfg,
              entries: ranked.map((x) => ({ rank: x.rank, address: x.address, points: x.points, tier: x.tier })),
            };
            const json = JSON.stringify(snap, null, 2);
            setLbSnapshot(json);
            await AsyncStorage.setItem('lsaix.leaderboardSnapshot.v1', json);
          })} />
          {lbSnapshot && <GhostButton label={t.lbExportSnapshot} onPress={() => runLocal(async () => {
            const ranked = lbRanked();
            const csv = toCsv(ranked.map((x) => ({ rank: x.rank, address: x.address, points: x.points, tier: x.tier ?? '' })));
            await copySensitive(`${csv}\n\n${lbSnapshot}`, 300000);
            await Share.share({ message: lbSnapshot, title: 'Leaderboard snapshot' });
          })} />}
          <Text style={s.label}>{t.lbSeed}</Text>
          <Field value={lbSeed} onChangeText={setLbSeed} placeholder="seed…" autoCapitalize="none" maxLength={128} />
          <GhostButton label={t.lbCommit} disabled={!lbSeed} onPress={() => {
            const pool = eligibleBelowTop500(lbRanked(), lbCfg);
            setLbCommit(`${t.lbListHash}: ${listHashOf(pool.map((e) => e.address))}\n${t.lbSeedCommit}: ${seedCommitmentOf(lbSeed)}`);
          }} />
          {lbCommit ? <Text selectable style={s.label}>{lbCommit}</Text> : null}
          <GoldButton busy={busy} label={t.lbRevealDraw} disabled={!lbSeed} onPress={() => runLocal(async () => {
            const ranked = lbRanked();
            const pool = eligibleBelowTop500(ranked, lbCfg);
            const { winners, listHash } = drawRandomWinners(pool, lbSeed, 200);
            const tiers = (['OG', 'WL', 'FCFS'] as const).map((tier) => ({
              tier, winners: ranked.filter((x) => x.tier === tier)
                .map((x) => ({ rank: x.rank, address: x.address, points: x.points, tier })),
            }));
            const out = JSON.stringify({
              listHash, seedCommitment: seedCommitmentOf(lbSeed), revealedSeed: lbSeed,
              tiers, random: winners.map((w) => ({ address: w.address, points: w.points, tier: 'RANDOM' })),
            }, null, 2);
            setLbWinners(out);
            await AsyncStorage.setItem('lsaix.leaderboardWinners.v1', out);
          })} />
          {lbWinners ? <>
            <Text selectable style={s.label}>{lbWinners.slice(0, 600)}…</Text>
            <GhostButton label={t.lbExportWinners} onPress={() => runLocal(async () => {
              const ranked = lbRanked();
              const pool = eligibleBelowTop500(ranked, lbCfg);
              const { winners } = drawRandomWinners(pool, lbSeed, 200);
              const csv = toCsv([
                ...ranked.filter((x) => x.tier).map((x) => ({ rank: x.rank, address: x.address, points: x.points, tier: x.tier! })),
                ...winners.map((w) => ({ address: w.address, points: w.points, tier: 'RANDOM' })),
              ]);
              await copySensitive(csv, 300000);
              await Share.share({ message: lbWinners, title: 'Leaderboard winners' });
            })} />
          </> : null}
        </Card>

        <Card>
          <Title>{t.configTitle}</Title>
          <Text style={s.label}>{t.checkinSchedule}</Text>
          <Row>
            {sched.map((v, i) => (
              <Field key={i} value={v} keyboardType="number-pad" style={{ flex: 1 }}
                onChangeText={(x) => setSched(sched.map((y, j) => (j === i ? x : y)) as [string, string, string])} />
            ))}
            <GhostButton label={t.applyConfig} disabled={locked || busy}
              onPress={() => run(() => app.doSetSchedule(parseInt(sched[0], 10) || 0, parseInt(sched[1], 10) || 0, parseInt(sched[2], 10) || 0))} />
          </Row>
          <Text style={s.label}>{t.stakingAprConfig}</Text>
          {STAKE_TIERS.map((tierMeta, i) => (
            <Row key={tierMeta.tier}>
              <Text style={s.label}>{tierMeta.days === 0 ? t.tierFlexible : `${tierMeta.days} ${t.tierDays}`}</Text>
              <Field value={aprInputs[i]} keyboardType="decimal-pad" style={{ width: 90 }}
                onChangeText={(x) => setAprInputs(aprInputs.map((y, j) => (j === i ? x : y)))} />
              <GhostButton label={t.applyConfig} disabled={locked || busy}
                onPress={() => run(() => app.doSetTierApr(i, Math.round((parseFloat(aprInputs[i]!) || 0) * 100)))} />
            </Row>
          ))}
        </Card>


        <Card>
          <Title>⚙ {t.platformSettings}</Title>
          <Text style={s.label}>{t.announcement}</Text>
          <Field value={ps.announcement} multiline
            onChangeText={(v) => setPs({ ...ps, announcement: v })} />
          <Row>
            <Text style={s.label}>{t.announcement}</Text>
            <Switch value={ps.announcementVisible} trackColor={{ true: colors.gold }}
              onValueChange={(v) => setPs({ ...ps, announcementVisible: v })} />
          </Row>
          <Text style={s.label}>{t.featureToggles}</Text>
          {(['trade', 'stake', 'launch', 'checkin'] as const).map((f) => (
            <Row key={f}>
              <Text style={s.label}>{f}</Text>
              <Switch value={ps.features[f]} trackColor={{ true: colors.gold }}
                onValueChange={(v) => setPs({ ...ps, features: { ...ps.features, [f]: v } })} />
            </Row>
          ))}
          <Text style={s.label}>{t.pointsRates}</Text>
          <Row>
            <Field value={String(ps.pointsPer10k)} keyboardType="number-pad" style={{ flex: 1 }}
              onChangeText={(v) => setPs({ ...ps, pointsPer10k: parseInt(v, 10) || 0 })} />
            <Field value={String(ps.socialPoints)} keyboardType="number-pad" style={{ flex: 1 }}
              onChangeText={(v) => setPs({ ...ps, socialPoints: parseInt(v, 10) || 0 })} />
          </Row>
          <Row>
            <Field value={String(ps.faucetSoul)} keyboardType="number-pad" style={{ flex: 1 }}
              onChangeText={(v) => setPs({ ...ps, faucetSoul: parseInt(v, 10) || 0 })} />
            <Field value={String(ps.faucetCooldownHours)} keyboardType="number-pad" style={{ flex: 1 }}
              onChangeText={(v) => setPs({ ...ps, faucetCooldownHours: parseInt(v, 10) || 0 })} />
          </Row>
          <Text style={s.label}>{app.lang === 'ar' ? 'إعدادات الرموز غير القابلة للاستبدال والإطلاق' : 'NFT & launch settings'}</Text>
          <Field value={ps.nftMintDate} placeholder={app.lang === 'ar' ? 'موعد سك الرموز غير القابلة للاستبدال (فارغ = غير مؤكد)' : 'NFT mint date (empty = TBA)'}
            onChangeText={(v) => setPs({ ...ps, nftMintDate: v })} />
          <Field value={ps.nftMintPrice} placeholder={app.lang === 'ar' ? 'سعر سك الرموز غير القابلة للاستبدال (فارغ = غير مؤكد، OG مجاني)' : 'NFT mint price (empty = TBA, OG free)'}
            onChangeText={(v) => setPs({ ...ps, nftMintPrice: v })} />
          <Field value={ps.nftOpenSeaUrl} autoCapitalize="none" placeholder="OpenSea URL"
            onChangeText={(v) => setPs({ ...ps, nftOpenSeaUrl: v })} />
          <Field value={ps.nftAnnouncement} multiline placeholder={app.lang === 'ar' ? 'إعلان الرموز غير القابلة للاستبدال' : 'NFT announcement'}
            onChangeText={(v) => setPs({ ...ps, nftAnnouncement: v })} />
          <Field value={ps.launchAnnouncement} multiline placeholder={app.lang === 'ar' ? 'إعلان منصة الإطلاق' : 'Launch / Launchpad announcement'}
            onChangeText={(v) => setPs({ ...ps, launchAnnouncement: v })} />
          <Row>
            <Field value={String(ps.launchMinLiquidityBps)} keyboardType="number-pad" style={{ flex: 1 }}
              onChangeText={(v) => setPs({ ...ps, launchMinLiquidityBps: parseInt(v, 10) || 0 })} />
            <Field value={String(ps.launchMaxLockDays)} keyboardType="number-pad" style={{ flex: 1 }}
              onChangeText={(v) => setPs({ ...ps, launchMaxLockDays: parseInt(v, 10) || 0 })} />
          </Row>
          <Sub>{app.lang === 'ar' ? 'الحد الأدنى لسيولة الإطلاق (bps) وأقصى قفل LP بالأيام — إرشادات واجهة محلية، حدود العقد هي الحاكمة.' : 'Min launch liquidity (bps) and max LP lock days — local UI guidance; contract limits govern.'}</Sub>
          <Text style={s.label}>{t.officialLinksEdit}</Text>
          <Field value={ps.website} autoCapitalize="none"
            onChangeText={(v) => setPs({ ...ps, website: v })} />
          <Field value={ps.xUrl} autoCapitalize="none"
            onChangeText={(v) => setPs({ ...ps, xUrl: v })} />
          <Field value={ps.discordUrl} autoCapitalize="none" placeholder="Discord URL"
            onChangeText={(v) => setPs({ ...ps, discordUrl: v })} />
          <Field value={ps.supportEmail} autoCapitalize="none"
            onChangeText={(v) => setPs({ ...ps, supportEmail: v })} />
          <GoldButton label={t.applyConfig} disabled={locked || busy}
            onPress={() => runLocal(async () => { await app.updatePlatformSettings(ps); })} />
          <Sub>{t.platformSettingsNote}</Sub>
        </Card>

        <ReferralAdmin />
        <BadgeAdminManager />
      </ScrollView>
      {tx.element}
    </Screen>
  );
}
