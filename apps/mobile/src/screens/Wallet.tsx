import React, { useEffect, useRef, useState } from 'react';
import { useNavigation, useRoute } from '@react-navigation/native';
import { Alert, Linking, Pressable, ScrollView, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import QRCode from 'react-native-qrcode-svg';
import { isAddress, type Address } from 'viem';
import { useApp } from '../state/AppContext';
import { useTxConfirm } from '../components/TxConfirm';
import { Card, DemoBanner, ErrorText, Field, GhostButton, GoldButton, MainnetBanner, NavIcon, Row, Screen, SepoliaFaucetButtons, Sub, TestnetBadge, Title, TokenBadge, localizeError, s } from '../components/ui';
import { FAUCET_AMOUNTS, tokenBySymbol, tokenByAddress, tokenDisplayName, type TokenSymbol } from '../config/tokens';
import { fmt, parseAmount, shortAddr } from '../utils/format';
import { FAUCET_COOLDOWN_MS, FAUCET_EST_FEE_ETH } from '../chain/demo';
import { estimateFaucetFeeWei, faucetStatus, fetchFaucetTokens, publicClient } from '../chain/client';
import { OwnedNfts } from '../components/Badges';
import { demoValueTusdc, demoTotalStaked } from '../chain/demo';
import { colors } from '../theme';

export default function Wallet() {
  const app = useApp(); const { t } = app;
  const tx = useTxConfirm();
  const navigation = useNavigation();
  // Drawer deep-link: { section: 'portfolio'|'history'|'faucet', nonce }
  const route = useRoute<{ key: string; name: string; params?: { section?: 'portfolio' | 'history' | 'faucet' | 'send' | 'receive'; nonce?: number } }>();
  const scrollRef = useRef<{ scrollTo: (o: { y: number; animated?: boolean }) => void } | null>(null);
  const offsets = useRef<Record<string, number>>({});
  useEffect(() => {
    const sec = route.params?.section;
    if (!sec) return undefined;
    if (sec === 'send' || sec === 'receive') setWalletPanel(sec);
    const id = setTimeout(() => {
      const y = offsets.current[sec];
      if (y !== undefined) scrollRef.current?.scrollTo({ y: Math.max(0, y - 8), animated: true });
    }, 350);
    return () => clearTimeout(id);
  }, [route.params?.section, route.params?.nonce]);
  const ar = app.lang === 'ar';
  const [walletPanel, setWalletPanel] = useState<'send' | 'receive' | null>(null);
  const [sendSym, setSendSym] = useState<TokenSymbol>('SOUL');
  const [to, setTo] = useState(''); const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const [faucetReadyAt, setFaucetReadyAt] = useState(0);
  const [faucetCooldownSec, setFaucetCooldownSec] = useState(86400);
  const faucetAddressRef = useRef<string | null>(null);
  const [faucetList, setFaucetList] = useState<{ symbol: string; amount: string }[]>(FAUCET_AMOUNTS);
  useEffect(() => {
    if (app.demoMode) { setFaucetList(FAUCET_AMOUNTS); return; }
    fetchFaucetTokens().then((list) => {
      if (list && list.length) setFaucetList(list.map((x) => {
        const tok = tokenByAddress(x.token);
        return { symbol: tok?.symbol ?? x.token.slice(0, 8), amount: fmt(x.amount, tok?.decimals ?? 18, 6) };
      }));
    }).catch(() => undefined);
  }, [app.demoMode]);
  const locked = app.chainId === 1;
  useEffect(() => {
    if (faucetAddressRef.current !== app.address) {
      faucetAddressRef.current = app.address;
      setFaucetReadyAt(0);
    }
    if (app.demoMode && app.demo) setFaucetReadyAt(app.demo.lastFaucetAt ? app.demo.lastFaucetAt + FAUCET_COOLDOWN_MS : 0);
    else if (app.address) faucetStatus(app.address).then((st) => {
      if (!st) return;
      setFaucetCooldownSec(Number(st.cooldownSec));
      if (st.lastClaimSec > 0n) {
        const ready = Number(st.lastClaimSec + st.cooldownSec) * 1000;
        // Never let a lagging RPC read erase the just-claimed countdown.
        setFaucetReadyAt((prev) => Math.max(prev, ready));
      }
    }).catch(() => undefined);
  }, [app.demoMode, app.demo, app.address, app.activity.length]);
  const [nowTick, setNowTick] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  // Real native Sepolia ETH balance, fetched directly (not only via the
  // shared balances map, which starts at zero and can lag/fail). null =
  // unknown (still loading or RPC error): unknown must NEVER disable the
  // faucet as if the balance were zero. Disable only on a confirmed zero
  // (direct read = 0 AND shared map = 0) or on cooldown.
  const [ethWei, setEthWei] = useState<bigint | null>(null);
  useEffect(() => {
    if (app.demoMode) { setEthWei(app.balances.ETH ?? 0n); return undefined; }
    if (!app.address || app.guest) { setEthWei(null); return undefined; }
    let cancelled = false;
    publicClient(11155111).getBalance({ address: app.address })
      .then((v) => { if (!cancelled) setEthWei(v); })
      .catch(() => { if (!cancelled) setEthWei(null); });
    return () => { cancelled = true; };
  }, [app.demoMode, app.address, app.guest, app.balances.ETH, app.activity.length]);
  const ethDisplay: bigint | null = ethWei !== null && ethWei > 0n
    ? ethWei
    : (app.balances.ETH ?? 0n) > 0n ? app.balances.ETH!
      : ethWei; // confirmed 0, or null when still unknown
  const ethConfirmedZero = ethWei === 0n && (app.balances.ETH ?? 0n) === 0n;
  const faucetWait = faucetReadyAt > nowTick;
  const faucetLeftMs = Math.max(0, faucetReadyAt - nowTick);
  const faucetLeftText = `${String(Math.floor(faucetLeftMs / 3600000)).padStart(2, '0')}:${String(Math.floor(faucetLeftMs / 60000) % 60).padStart(2, '0')}:${String(Math.floor(faucetLeftMs / 1000) % 60).padStart(2, '0')}`;
  const confirmFaucet = async () => {
    if (!app.demoMode && (app.guest || !app.unlocked || !app.address)) {
      setErr(t.googleSignInSettings);
      return;
    }
    // Fresh balance check at tap time: only a confirmed zero blocks here.
    if (!app.demoMode && app.address && !app.guest) {
      const fresh = await publicClient(11155111).getBalance({ address: app.address })
        .catch(() => null);
      if (fresh !== null) {
        setEthWei(fresh);
        if (fresh === 0n) { setErr(t.needSepoliaEth); return; }
      }
    }
    let feeText = `~${FAUCET_EST_FEE_ETH} Sepolia ETH`;
    if (!app.demoMode && app.address) {
      const wei = await estimateFaucetFeeWei(app.address).catch(() => null);
      if (wei !== null) feeText = `~${fmt(wei, 18, 6)} Sepolia ETH`;
    }
    tx.confirm({
      title: t.faucetClaim,
      rows: faucetList.map((f) => [f.symbol, `+${f.amount} ${f.symbol}`] as [string, string]),
      platformFeeSoul: null,
      networkFee: feeText,
      action: app.doFaucet,
      closeOnSuccess: true,
      // Show the next-claim countdown immediately when the sheet closes;
      // the on-chain status read refreshes the exact ready time.
      after: () => setFaucetReadyAt(Date.now() + faucetCooldownSec * 1000),
    });
  };
  return (
    <Screen>
      <ScrollView ref={(r) => { scrollRef.current = r as typeof scrollRef.current; }} contentContainerStyle={{ gap: 12, paddingBottom: 24 }}>
        <Title>{t.wallet}</Title>
        <TestnetBadge compact /><DemoBanner /><MainnetBanner /><ErrorText text={err ?? app.error} />
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {([
            { key: 'send', icon: 'send', label: t.send, active: walletPanel === 'send',
              onPress: () => setWalletPanel((v) => v === 'send' ? null : 'send') },
            { key: 'receive', icon: 'receive', label: t.receive, active: walletPanel === 'receive',
              onPress: () => setWalletPanel((v) => v === 'receive' ? null : 'receive') },
            { key: 'swap', icon: 'swap', label: t.swap, active: false,
              onPress: () => (navigation.navigate as (n: string) => void)('Trade') },
            { key: 'stake', icon: 'stake', label: t.stake, active: false,
              onPress: () => (navigation.navigate as (n: string) => void)('Stake') },
          ] as const).map((a) => (
            <Pressable key={a.key} onPress={a.onPress} accessibilityRole="button"
              accessibilityLabel={a.label} accessibilityState={{ selected: a.active }}
              style={({ pressed }) => ({
                flex: 1, minWidth: 0, minHeight: 76, borderRadius: 20, paddingVertical: 10, paddingHorizontal: 4,
                alignItems: 'center', justifyContent: 'center', gap: 6,
                backgroundColor: a.active ? colors.gold : colors.card,
                borderColor: a.active ? colors.gold : 'rgba(155,107,255,0.38)', borderWidth: 1,
                opacity: pressed ? 0.82 : 1,
              })}>
              <NavIcon name={a.icon} size={25} color={a.active ? colors.goldText : colors.gold} />
              <Text numberOfLines={2}
                style={{ color: a.active ? colors.goldText : colors.text, fontWeight: '900', fontSize: 14, lineHeight: 18, textAlign: 'center', flexShrink: 1, maxWidth: '100%' }}>
                {a.label}
              </Text>
            </Pressable>
          ))}
        </View>
        {walletPanel === 'receive' && (
          <Card>
            <Title>{t.receive}</Title>
            <Row><Text style={s.label}>{t.address}</Text><Text style={s.value}>{app.guest ? t.guest : shortAddr(app.address)}</Text></Row>
            {app.address && !app.guest && (
              <View style={{ alignItems: 'center', gap: 8 }}>
                <View style={{ backgroundColor: '#fff', padding: 12, borderRadius: 16 }}>
                  <QRCode value={app.address} size={180} color="#160a2e" backgroundColor="#ffffff" />
                </View>
                <Text selectable style={{ color: colors.muted, fontSize: 12 }}>{app.address}</Text>
              </View>
            )}
            {app.address && !app.guest && <GhostButton label={t.copy} onPress={() => void Clipboard.setStringAsync(app.address!).then(() => Alert.alert(t.copied))} />}
            <GhostButton label={t.refresh} onPress={() => void app.refresh()} />
          </Card>
        )}
        {walletPanel === 'send' && (
          <Card>
            <Title>{t.send}</Title>
            <Text style={s.label}>{t.selectToken}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 8, paddingVertical: 2 }}>
              {app.tokens.map((tok) => {
                const selected = sendSym === tok.symbol;
                return (
                  <Pressable key={tok.symbol} onPress={() => setSendSym(tok.symbol)}
                    accessibilityRole="button" accessibilityLabel={`${tok.symbol} ${tokenDisplayName(tok, app.lang)}`}
                    accessibilityState={{ selected }}
                    style={({ pressed }) => ({
                      width: 132, maxWidth: 160, borderRadius: 18, padding: 10, gap: 6,
                      backgroundColor: selected ? 'rgba(245,196,81,0.16)' : colors.bg2,
                      borderColor: selected ? colors.gold : 'rgba(155,107,255,0.38)',
                      borderWidth: selected ? 2 : 1, opacity: pressed ? 0.82 : 1,
                    })}>
                    <TokenBadge symbol={tok.symbol} />
                    <Text numberOfLines={2} style={s.label}>{tokenDisplayName(tok, app.lang)}</Text>
                    <Text numberOfLines={2} style={s.value}>
                      {fmt(app.balances[tok.symbol] ?? 0n, tok.decimals, 6)} {tok.symbol}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
            <Field value={to} onChangeText={setTo} placeholder={t.recipient} autoCapitalize="none" autoCorrect={false} maxLength={42} />
            <Field value={amount} onChangeText={setAmount} placeholder={t.amount} keyboardType="decimal-pad" />
            <GoldButton busy={busy} disabled={locked} label={`${t.send} ${sendSym}`} onPress={() => {
              if (!isAddress(to.trim())) return setErr(t.recipient);
              tx.confirm({ title: `${t.send} ${sendSym}`,
                rows: [[t.recipient, shortAddr(to.trim())], [t.amount, `${amount || '0'} ${sendSym}`]],
                platformFeeSoul: null,
                networkFee: app.demoMode ? '~0.0002 Sepolia ETH' : t.gasPaidInEth,
                total: `${amount || '0'} ${sendSym}`,
                action: () => app.doSend(sendSym, to.trim() as Address, parseAmount(amount, tokenBySymbol(sendSym).decimals)) });
            }} />
          </Card>
        )}
        <Card>
          <Title>{t.balance}{app.demoMode ? ` (${t.simulated})` : ''}</Title>
          {app.tokens.map((tok) => (
            <Row key={tok.symbol}>
              <View style={{ gap: 2 }}>
                <TokenBadge symbol={tok.symbol} />
                <Text style={s.label}>{tokenDisplayName(tok, app.lang)}</Text>
              </View>
              <Text style={s.value}>{fmt(app.balances[tok.symbol] ?? 0n, tok.decimals, 6)} {tok.symbol}</Text>
            </Row>
          ))}
        </Card>
        <Card>
          <OwnedNfts />
          <GoldButton label={t.badgeGoGallery} onPress={() => {
            (navigation.navigate as (n: string, p?: object) => void)(
              'Rewards', { section: 'badges', nonce: Date.now() });
          }} />
        </Card>
        <View onLayout={(e) => { offsets.current.portfolio = e.nativeEvent.layout.y; }}>
        <Card>
          <Title>{t.portfolio}</Title>
          <Row><Text style={s.label}>{t.holdingsValue}</Text>
            <Text style={{ color: colors.gold, fontWeight: '900', fontSize: 18 }}>
              {app.demoMode && app.demo
                ? fmt(app.tokens.reduce((acc, tok) => acc + demoValueTusdc(app.demo!, tok.symbol, app.balances[tok.symbol] ?? 0n), 0n), 6, 2)
                : '—'} tUSDC{app.demoMode ? ` (${t.simulated})` : ''}
            </Text></Row>
          <Text style={s.label}>{t.lpPositions}</Text>
          {app.demoMode && app.demo
            ? app.demo.pools.filter((x) => BigInt(x.lpMine) > 0n).length === 0
              ? <Sub>{t.noActivity}</Sub>
              : app.demo.pools.filter((x) => BigInt(x.lpMine) > 0n).map((x) => (
                <Row key={`${x.a}/${x.b}`}><Text style={s.value}>{x.a}/{x.b}</Text><Text style={s.label}>{fmt(BigInt(x.lpMine), 18, 8)} LP</Text></Row>))
            : app.poolsOnChain.filter((x) => x.lpMine > 0n).length === 0
              ? <Sub>{t.noActivity}</Sub>
              : app.poolsOnChain.filter((x) => x.lpMine > 0n).map((x) => (
                <Row key={x.pair}><Text style={s.value}>{x.a}/{x.b}</Text><Text style={s.label}>{fmt(x.lpMine, 18, 8)} LP</Text></Row>))}
          <Row><Text style={s.label}>{t.stakingSummary}</Text>
            <Text style={s.value}>{app.demoMode && app.demo
              ? `${fmt(demoTotalStaked(app.demo), 18, 6)} SOUL · ${app.demo.rewards.positions.filter((x) => x.active).length} ${t.position}`
              : app.stakingOnChain
                ? `${fmt(app.stakingOnChain.positions.filter((x) => x.active).reduce((a, x) => a + x.amount, 0n), 18, 6)} SOUL · ${app.stakingOnChain.positions.filter((x) => x.active).length} ${t.position}`
                : '—'}</Text></Row>
          <Row><Text style={s.label}>{t.pointsSummary}</Text>
            <Text style={s.value}>{app.demoMode && app.demo ? `${app.demo.rewards.points} ${t.pts}` : '—'}</Text></Row>
        </Card>
        </View>
        <View onLayout={(e) => { offsets.current.faucet = e.nativeEvent.layout.y; }}>
        <Card>
          <Title>{t.faucet}</Title>
          <Sub>{t.faucetGives} ({t.perClaim}){app.demoMode ? ` · ${t.simulated}` : ''}:</Sub>
          {faucetList.map((f) => (
            <Row key={f.symbol}><TokenBadge symbol={f.symbol} /><Text style={s.value}>+{f.amount} {f.symbol}</Text></Row>
          ))}
          <Sub>{t.faucetEvery24} · {t.faucetEstFee}: ~{FAUCET_EST_FEE_ETH} Sepolia ETH{app.demoMode ? ` (${t.simulated})` : ''}</Sub>
          <Row><TokenBadge symbol="ETH" />
            <Text style={s.value}>{t.balance}: {ethDisplay !== null
              ? `${fmt(ethDisplay, 18, 6)} Sepolia ETH`
              : (app.address && !app.guest ? t.loading : '0 Sepolia ETH')}</Text></Row>
          {faucetWait && <Sub>⏳ {t.faucetWait} {faucetLeftText}</Sub>}
          {ethConfirmedZero && <Sub>⚠️ {t.needSepoliaEth}</Sub>}
          <SepoliaFaucetButtons />
          <GoldButton busy={busy} disabled={locked || faucetWait || ethConfirmedZero || !app.address || app.guest || (!app.demoMode && !app.unlocked)}
            label={app.guest || (!app.demoMode && !app.unlocked) ? t.googleSignIn : faucetWait ? `${t.faucetWait} ${faucetLeftText}` : t.faucetClaim}
            onPress={() => void confirmFaucet()} />
        </Card>
        </View>
        <View onLayout={(e) => { offsets.current.history = e.nativeEvent.layout.y; }}>
        <Card>
          <Title>{t.activity}</Title>
          {app.activity.length === 0 && <Sub>{t.noActivity}</Sub>}
          <ScrollView nestedScrollEnabled showsVerticalScrollIndicator
            style={{ height: 320, maxHeight: 320 }}
            contentContainerStyle={{ gap: 2, paddingEnd: 4 }}>
          {app.activity.map((a) => (
            <Pressable key={a.id} disabled={!a.hash}
              onPress={() => a.hash && void Linking.openURL(`https://sepolia.etherscan.io/tx/${a.hash}`)}>
              <Row>
                <View style={{ flex: 1 }}>
                  <Text style={s.value}>{a.kind}: {a.label}</Text>
                  <Text style={s.label}>{new Date(a.at).toLocaleString()} · {a.simulated ? t.simulated : (a.hash ? shortAddr(a.hash) : '')} · {a.status}{a.hash ? ` · ${t.viewOnExplorer} ↗` : ''}</Text>
                </View>
              </Row>
            </Pressable>
          ))}
          </ScrollView>
        </Card>
        </View>
      </ScrollView>
      {tx.element}
    </Screen>
  );
}
