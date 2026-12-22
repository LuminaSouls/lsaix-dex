import React, { useEffect, useRef, useState } from 'react';
import { useNavigation, useRoute } from '@react-navigation/native';
import { Alert, Linking, Pressable, ScrollView, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import QRCode from 'react-native-qrcode-svg';
import { isAddress, type Address } from 'viem';
import { useApp } from '../state/AppContext';
import { Card, DemoBanner, ErrorText, Field, GhostButton, GoldButton, MainnetBanner, Row, Screen, SepoliaFaucetButtons, Sub, TestnetBadge, Title, TokenBadge, TokenPicker, localizeError, s } from '../components/ui';
import { FAUCET_AMOUNTS, tokenBySymbol, tokenByAddress, type TokenSymbol } from '../config/tokens';
import { fmt, fmtCompact, parseAmount, shortAddr } from '../utils/format';
import { FAUCET_COOLDOWN_MS, FAUCET_EST_FEE_ETH } from '../chain/demo';
import { estimateFaucetFeeWei, faucetStatus, fetchFaucetTokens } from '../chain/client';
import { demoValueTusdc, demoTotalStaked } from '../chain/demo';
import { colors } from '../theme';
import { ConnectWalletButton } from '../components/ConnectWallet';

export default function Wallet() {
  const app = useApp(); const { t } = app;
  const navigation = useNavigation();
  // Drawer deep-link: { section: 'portfolio'|'history'|'faucet', nonce }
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
  const [sendSym, setSendSym] = useState<TokenSymbol>('SOUL');
  const [to, setTo] = useState(''); const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const [faucetReadyAt, setFaucetReadyAt] = useState(0);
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
    if (app.demoMode && app.demo) setFaucetReadyAt(app.demo.lastFaucetAt ? app.demo.lastFaucetAt + FAUCET_COOLDOWN_MS : 0);
    else if (app.address) faucetStatus(app.address).then((st) => {
      if (st && st.lastClaimSec > 0n) setFaucetReadyAt(Number(st.lastClaimSec + st.cooldownSec) * 1000);
    }).catch(() => undefined);
  }, [app.demoMode, app.demo, app.address]);
  const [nowTick, setNowTick] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const faucetWait = faucetReadyAt > nowTick;
  const faucetLeftMs = Math.max(0, faucetReadyAt - nowTick);
  const faucetLeftText = `${String(Math.floor(faucetLeftMs / 3600000)).padStart(2, '0')}:${String(Math.floor(faucetLeftMs / 60000) % 60).padStart(2, '0')}:${String(Math.floor(faucetLeftMs / 1000) % 60).padStart(2, '0')}`;
  const confirmFaucet = async () => {
    let feeText = `~${FAUCET_EST_FEE_ETH} Sepolia ETH`;
    if (!app.demoMode && app.address) {
      const wei = await estimateFaucetFeeWei(app.address).catch(() => null);
      if (wei !== null) feeText = `~${fmt(wei, 18, 6)} Sepolia ETH`;
    }
    const amounts = faucetList.map((f) => `+${f.amount} ${f.symbol}`).join('\n');
    Alert.alert(t.faucetClaim,
      `${amounts}\n\n${t.faucetEstFee}: ${feeText}${app.demoMode ? ` (${t.simulated})` : ''}\n${t.faucetEvery24}\n${app.external ? t.faucetConfirmInWallet : t.faucetConfirmInApp}`,
      [
        { text: t.cancel, style: 'cancel' },
        { text: t.confirm, onPress: () => run(app.doFaucet) },
      ]);
  };
  const run = (fn: () => Promise<void>) => {
    setBusy(true); setErr(null);
    fn().then(() => Alert.alert(t.success, app.demoMode ? t.simulated : t.txSent))
      .catch((e) => setErr(localizeError(t, e instanceof Error ? e.message : String(e)))).finally(() => setBusy(false));
  };
  return (
    <Screen>
      <ScrollView ref={(r) => { scrollRef.current = r as typeof scrollRef.current; }} contentContainerStyle={{ gap: 12, paddingBottom: 24 }}>
        <Title>♛ {t.wallet}</Title>
        <TestnetBadge compact /><DemoBanner /><MainnetBanner /><ErrorText text={err ?? app.error} />
        <ConnectWalletButton />
        <Card>
          <Row><Text style={s.label}>{t.address}</Text><Text style={s.value}>{app.guest && !app.external ? t.guest : shortAddr(app.address)}</Text></Row>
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
        <Card>
          <Title>{t.balance}{app.demoMode ? ` (${t.simulated})` : ''}</Title>
          {app.tokens.map((tok) => (
            <Row key={tok.symbol}><TokenBadge symbol={tok.symbol} /><Text style={s.value}>{fmtCompact(app.balances[tok.symbol] ?? 0n, tok.decimals)} {tok.symbol}</Text></Row>
          ))}
        </Card>
        <Card>
          <Title>⬟ {t.badgesTitle}</Title>
          <Sub>{t.badgeWalletNote}</Sub>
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
                <Row key={`${x.a}/${x.b}`}><Text style={s.value}>{x.a}/{x.b}</Text><Text style={s.label}>{fmt(BigInt(x.lpMine), 18, 4)} LP</Text></Row>))
            : app.poolsOnChain.filter((x) => x.lpMine > 0n).length === 0
              ? <Sub>{t.noActivity}</Sub>
              : app.poolsOnChain.filter((x) => x.lpMine > 0n).map((x) => (
                <Row key={x.pair}><Text style={s.value}>{x.a}/{x.b}</Text><Text style={s.label}>{fmt(x.lpMine, 18, 4)} LP</Text></Row>))}
          <Row><Text style={s.label}>{t.stakingSummary}</Text>
            <Text style={s.value}>{app.demoMode && app.demo ? `${fmt(demoTotalStaked(app.demo), 18, 2)} SOUL · ${app.demo.rewards.positions.filter((x) => x.active).length} ${t.position}` : '—'}</Text></Row>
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
          {faucetWait && <Sub>⏳ {t.faucetWait} {faucetLeftText}</Sub>}
          {(app.balances.ETH ?? 0n) === 0n && <Sub>⚠️ {t.needSepoliaEth}</Sub>}
          <SepoliaFaucetButtons />
          <GoldButton busy={busy} disabled={locked || faucetWait || (app.balances.ETH ?? 0n) === 0n}
            label={faucetWait ? `${t.faucetWait} ${faucetLeftText}` : t.faucetClaim}
            onPress={() => void confirmFaucet()} />
        </Card>
        </View>
        <Card>
          <Title>{t.send}</Title>
          <TokenPicker value={sendSym} onChange={setSendSym} />
          <Field value={to} onChangeText={setTo} placeholder={t.recipient} autoCapitalize="none" autoCorrect={false} maxLength={42} />
          <Field value={amount} onChangeText={setAmount} placeholder={t.amount} keyboardType="decimal-pad" />
          <GoldButton busy={busy} disabled={locked} label={t.send} onPress={() => {
            if (!isAddress(to.trim())) return setErr(t.recipient);
            run(() => app.doSend(sendSym, to.trim() as Address, parseAmount(amount, tokenBySymbol(sendSym).decimals)));
          }} />
        </Card>
        <View onLayout={(e) => { offsets.current.history = e.nativeEvent.layout.y; }}>
        <Card>
          <Title>{t.activity}</Title>
          {app.activity.length === 0 && <Sub>{t.noActivity}</Sub>}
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
        </Card>
        </View>
      </ScrollView>
    </Screen>
  );
}
