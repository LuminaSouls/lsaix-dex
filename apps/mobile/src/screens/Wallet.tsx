import React, { useEffect, useRef, useState } from 'react';
import { useNavigation, useRoute } from '@react-navigation/native';
import { Alert, Linking, Pressable, ScrollView, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import QRCode from 'react-native-qrcode-svg';
import { isAddress, type Address } from 'viem';
import { useApp } from '../state/AppContext';
import { useTxConfirm } from '../components/TxConfirm';
import { Card, ErrorText, Field, GhostButton, GoldButton, MainnetBanner, NavIcon, Row, Screen, GasFaucetButtons, Sub, Title, TokenBadge, TokenIcon, s } from '../components/ui';
import { FAUCET_AMOUNTS, tokenBySymbol, tokenByAddress, tokenDisplayName, type TokenSymbol } from '../config/tokens';
import { fmt, fmtUsdCompact, parseAmount, shortAddr } from '../utils/format';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { fetchRewards, isUidActivatedOnChain, registerReferralCodeOnChain, resolveUidOnChain, FAUCET_EST_FEE_ETH } from '../chain/rewards';
import { estimateFaucetFeeWei, faucetStatus, fetchFaucetInventory, publicClient } from '../chain/client';
import { fetchFuturesAccount } from '../futures/onchain';
import { OwnedNfts } from '../components/Badges';
import { colors } from '../theme';
import { addressFromUid, isNumericUid, uidForAddress } from '../wallet/uid';
import { ROBINHOOD_EXPLORER_URL } from '../config/chains';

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
  const rtl = app.rtl;
  // Activate-UID button: shown only until the UID resolves on-chain
  // (activation is once, forever). null = still checking, hidden so
  // it never flashes for an already-activated wallet.
  const [uidActivated, setUidActivated] = useState<boolean | null>(null);
  useEffect(() => {
    const addr = app.address;
    if (!addr) { setUidActivated(null); return undefined; }
    const key = `lsaix.uidActivated.v1.${addr.toLowerCase()}`;
    let live = true;
    setUidActivated(null);
    void (async () => {
      try {
        if (await AsyncStorage.getItem(key) === '1') {
          if (live) setUidActivated(true);
          return;
        }
      } catch { /* storage unavailable */ }
      const on = await isUidActivatedOnChain(addr).catch(() => false);
      if (!live) return;
      setUidActivated(on);
      if (on) void AsyncStorage.setItem(key, '1').catch(() => undefined);
    })();
    return () => { live = false; };
  }, [app.address]);
  // Web wallet head stats: total value / my points / network. Points are
  // read on-chain like the Rewards screen; a failed read shows '—'.
  const [chainPoints, setChainPoints] = useState<bigint | null>(null);
  useEffect(() => {
    if (!app.address) { setChainPoints(null); return undefined; }
    let live = true;
    fetchRewards(app.address)
      .then((r) => { if (live) setChainPoints(r.points); })
      .catch(() => { if (live) setChainPoints(null); });
    return () => { live = false; };
  }, [app.address, app.activity.length]);
  const [walletPanel, setWalletPanel] = useState<'send' | 'receive' | null>(null);
  const [sendSym, setSendSym] = useState<TokenSymbol>('SOUL');
  const [to, setTo] = useState(''); const [amount, setAmount] = useState('');
  const [sendMode, setSendMode] = useState<'address' | 'uid'>('address');
  // Ordered send flow: 1) address or UID? 2) coin 3) amount + where.
  const [sendStep, setSendStep] = useState<1 | 2 | 3>(1);
  const [uidResolved, setUidResolved] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setUidResolved(sendMode === 'uid' ? addressFromUid(to.trim()) : null);
    if (sendMode === 'uid' && isNumericUid(to.trim())) {
      void resolveUidOnChain(to.trim())
        .then((a) => { if (live) setUidResolved(a); })
        .catch(() => { if (live) setUidResolved(null); });
    }
    return () => { live = false; };
  }, [sendMode, to]);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const [faucetReadyAt, setFaucetReadyAt] = useState(0);
  const [faucetCooldownSec, setFaucetCooldownSec] = useState(86400);
  // Combined faucet legs: futures USDT clock + confirmed-empty SOUL.
  const [futuresReadyAt, setFuturesReadyAt] = useState(0);
  const [soulFaucetEmpty, setSoulFaucetEmpty] = useState<boolean | null>(null);
  const faucetAddressRef = useRef<string | null>(null);
  const locked = app.chainId === 1;
  useEffect(() => {
    if (faucetAddressRef.current !== app.address) {
      faucetAddressRef.current = app.address;
      setFaucetReadyAt(0);
      setFuturesReadyAt(0);
      setSoulFaucetEmpty(null);
    }
    if (app.address) {
      fetchFuturesAccount(app.address).then((a) => {
        if (a.lastFaucetAtMs > 0) {
          const ready = a.lastFaucetAtMs + 24 * 3600 * 1000;
          setFuturesReadyAt((prev) => Math.max(prev, ready));
        }
      }).catch(() => undefined);
      fetchFaucetInventory().then((inv) => {
        const soul = inv.find((x) => x.symbol === 'SOUL');
        setSoulFaucetEmpty(!!soul && soul.claimsLeft !== null && soul.claimsLeft === 0n);
      }).catch(() => undefined); // unknown stays unknown, never "empty"
    }
    if (app.address) faucetStatus(app.address).then((st) => {
      if (!st) return;
      setFaucetCooldownSec(Number(st.cooldownSec));
      if (st.lastClaimSec > 0n) {
        const ready = Number(st.lastClaimSec + st.cooldownSec) * 1000;
        // Never let a lagging RPC read erase the just-claimed countdown.
        setFaucetReadyAt((prev) => Math.max(prev, ready));
      }
    }).catch(() => undefined);
  }, [app.address, app.activity.length]);
  const [nowTick, setNowTick] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  // Real native ETH balance, fetched directly (not only via the
  // shared balances map, which starts at zero and can lag/fail). null =
  // unknown (still loading or RPC error): unknown must NEVER disable the
  // faucet as if the balance were zero. Disable only on a confirmed zero
  // (direct read = 0 AND shared map = 0) or on cooldown.
  const [ethWei, setEthWei] = useState<bigint | null>(null);
  useEffect(() => {
    if (!app.address) { setEthWei(null); return undefined; }
    let cancelled = false;
    publicClient(46630).getBalance({ address: app.address })
      .then((v) => { if (!cancelled) setEthWei(v); })
      .catch(() => { if (!cancelled) setEthWei(null); });
    return () => { cancelled = true; };
  }, [app.address, app.balances.ETH, app.activity.length]);
  const ethDisplay: bigint | null = ethWei !== null && ethWei > 0n
    ? ethWei
    : (app.balances.ETH ?? 0n) > 0n ? app.balances.ETH!
      : ethWei; // confirmed 0, or null when still unknown
  const ethConfirmedZero = ethWei === 0n && (app.balances.ETH ?? 0n) === 0n;
  const fmtLeft = (ms: number) => `${String(Math.floor(Math.max(0, ms) / 3600000)).padStart(2, '0')}:${String(Math.floor(Math.max(0, ms) / 60000) % 60).padStart(2, '0')}:${String(Math.floor(Math.max(0, ms) / 1000) % 60).padStart(2, '0')}`;
  const faucetLeftMs = Math.max(0, faucetReadyAt - nowTick);
  const faucetLeftText = fmtLeft(faucetLeftMs);
  const futuresLeftMs = Math.max(0, futuresReadyAt - nowTick);
  const soulLegReady = faucetReadyAt <= nowTick && soulFaucetEmpty !== true;
  const futuresLegReady = futuresReadyAt <= nowTick;
  const anyLegReady = soulLegReady || futuresLegReady;
  const faucetWait = !anyLegReady;
  const confirmFaucet = async () => {
    if (!app.unlocked || !app.address) {
      setErr(t.walletRequired);
      return;
    }
    if (!anyLegReady) return;
    // Fresh balance check at tap time: only a confirmed zero blocks here.
    if (app.address) {
      const fresh = await publicClient(46630).getBalance({ address: app.address })
        .catch(() => null);
      if (fresh !== null) {
        setEthWei(fresh);
        if (fresh === 0n) { setErr(t.needGasEth); return; }
      }
    }
    let feeText = `~${FAUCET_EST_FEE_ETH} ETH`;
    if (app.address) {
      const wei = await estimateFaucetFeeWei(app.address).catch(() => null);
      if (wei !== null) feeText = `~${fmt(wei, 18, 6)} ETH`;
    }
    const soulReady = soulLegReady;
    const futReady = futuresLegReady;
    tx.confirm({
      title: t.faucetClaim,
      // One frame, both faucets; a skipped leg says why.
      rows: [
        ['SOUL', soulReady ? '+0.01 SOUL'
          : soulFaucetEmpty === true
            ? (ar ? 'صنبور SOUL فارغ حاليًا — بانتظار إعادة التمويل' : 'SOUL faucet empty — awaiting refill')
            : (ar ? `في فترة انتظار (${faucetLeftText})` : `On cooldown (${faucetLeftText})`)],
        ['USDT', futReady
          ? (ar ? '+1,000 USDT إلى محفظتك' : '+1,000 USDT to your wallet')
          : (ar ? `في فترة انتظار (${fmtLeft(futuresLeftMs)})` : `On cooldown (${fmtLeft(futuresLeftMs)})`)],
      ] as [string, string][],
      platformFeeSoul: null,
      networkFee: feeText,
      action: async () => {
        try {
          const arrived = await app.doFaucet({ soul: soulReady, futures: futReady });
          Alert.alert(ar
            ? `وصل إلى محفظتك: ${arrived.join(' · ')} ✓`
            : `Arrived in your wallet: ${arrived.join(' · ')} ✓`);
        } catch (e) {
          const arrived = (e as { arrived?: string[] }).arrived ?? [];
          if (arrived.length) {
            Alert.alert(ar
              ? `وصل إلى محفظتك: ${arrived.join(' · ')} ✓ — والباقي لم يكتمل.`
              : `Arrived in your wallet: ${arrived.join(' · ')} ✓ — the rest did not complete.`);
          }
          if (e instanceof Error && e.message === 'FUTURES_WITHDRAW_FAILED') {
            Alert.alert(ar
              ? 'وصل 1,000 USDT إلى رصيد العقود الآجلة، وتعذّر سحبه للمحفظة الآن — اسحبه من صفحة العقود الآجلة.'
              : '1,000 USDT reached your futures balance, but withdrawing to the wallet failed — withdraw it from the Futures page.');
          }
          throw e;
        }
      },
      closeOnSuccess: true,
      after: () => {
        if (soulReady) setFaucetReadyAt(Date.now() + faucetCooldownSec * 1000);
        if (futReady) setFuturesReadyAt(Date.now() + 24 * 3600 * 1000);
      },
    });
  };
  // Portfolio rows exactly like web: asset / balance / price / value / send,
  // sorted by value. Prices are derived from pool reserves against tUSDC
  // (multi-hop); unknown prices stay '—' instead of a fabricated number.
  const onchainPrices = ((): Map<string, number> => {
    const prices = new Map<string, number>([['tUSDC', 1], ['USDT', 1]]);
    const norm = (v: bigint, sym: TokenSymbol) => Number(v) / 10 ** tokenBySymbol(sym).decimals;
    for (let hop = 0; hop < 4; hop++) {
      if (prices.has('ETH') && !prices.has('WETH')) prices.set('WETH', prices.get('ETH')!);
      if (prices.has('WETH') && !prices.has('ETH')) prices.set('ETH', prices.get('WETH')!);
      for (const p of app.poolsOnChain) {
        const ra = norm(p.reserveA, p.a); const rb = norm(p.reserveB, p.b);
        if (ra <= 0 || rb <= 0) continue;
        if (prices.has(p.a) && !prices.has(p.b)) prices.set(p.b, prices.get(p.a)! * ra / rb);
        else if (prices.has(p.b) && !prices.has(p.a)) prices.set(p.a, prices.get(p.b)! * rb / ra);
      }
    }
    return prices;
  })();
  const portfolioRows = app.tokens.map((tok) => {
    const b = app.balances[tok.symbol] ?? 0n;
    const price = onchainPrices.get(tok.symbol) ?? 0;
    const val = price * Number(b) / 10 ** tok.decimals;
    return { tok, b, val, price };
  }).sort((x, y) => y.val - x.val);
  const totalValue = portfolioRows.reduce((acc, r) => acc + r.val, 0);
  const pointsText = chainPoints !== null ? chainPoints.toString() : '—';
  return (
    <Screen>
      <ScrollView ref={(r) => { scrollRef.current = r as typeof scrollRef.current; }} contentContainerStyle={{ gap: 12, paddingBottom: 24 }}>
        {/* Web page-head: title + inline badges, then the wallet note. */}
        <View style={{ gap: 6 }}>
          <View style={{ flexDirection: rtl ? 'row-reverse' : 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <Title>{t.wallet}</Title>
            <View style={{ borderRadius: 999, paddingVertical: 3, paddingHorizontal: 10, backgroundColor: colors.gold }}>
              <Text style={{ color: colors.goldText, fontSize: 12, fontWeight: '800' }}>✦ Robinhood Chain Testnet</Text>
            </View>
            <View style={{
              borderRadius: 999, paddingVertical: 3, paddingHorizontal: 10, borderWidth: 1,
              borderColor: 'rgba(123,227,168,0.45)',
              backgroundColor: 'rgba(123,227,168,0.08)',
            }}>
              <Text style={{ color: colors.success, fontSize: 12, fontWeight: '800' }}>
                {ar ? 'متصل بالعقود' : 'Contracts connected'}
              </Text>
            </View>
          </View>
          <Sub>{t.wcStub}</Sub>
        </View>
        <MainnetBanner /><ErrorText text={err ?? app.error} />
        {/* Web stats: total value / my points / network. */}
        <View style={{ flexDirection: rtl ? 'row-reverse' : 'row', gap: 8 }}>
          {([
            { k: ar ? 'القيمة الإجمالية (tUSDC)' : 'Total value (tUSDC)',
              v: app.loading && totalValue === 0 ? '…' : fmtUsdCompact(totalValue) },
            { k: t.myPoints, v: pointsText },
            { k: t.network, v: app.chainId === 1 ? 'Mainnet 🔒' : 'Robinhood Chain Testnet' },
          ]).map((stat) => (
            <View key={stat.k} style={{
              flex: 1, minWidth: 0, alignItems: 'center', gap: 2,
              backgroundColor: colors.card, borderColor: 'rgba(155,107,255,0.38)', borderWidth: 1,
              borderRadius: 18, paddingVertical: 14, paddingHorizontal: 6,
            }}>
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}
                style={{ color: colors.gold, fontSize: 20, fontWeight: '800', textAlign: 'center', writingDirection: 'ltr' }}>
                {stat.v}
              </Text>
              <Text numberOfLines={2}
                style={{ color: colors.muted, fontSize: 13, lineHeight: 17, textAlign: 'center' }}>
                {stat.k}
              </Text>
            </View>
          ))}
        </View>
        {!!app.address && !!uidForAddress(app.address) && (
          <Card>
            <Text style={s.label}>{ar ? 'معرّف حسابك (UID)' : 'Your account UID'}</Text>
            <Text selectable style={{
              color: colors.text, fontSize: 16, fontWeight: '900',
              writingDirection: 'ltr', textAlign: rtl ? 'right' : 'left',
            }}>{uidForAddress(app.address)}</Text>
            <GoldButton fill label={ar ? 'نسخ UID' : 'Copy UID'}
              onPress={() => void Clipboard.setStringAsync(uidForAddress(app.address)!).then(() => Alert.alert(t.copied))} />
            {uidActivated === false && (
              <GoldButton fill label={ar ? 'تفعيل UID' : 'Activate UID'}
                disabled={!app.account || locked}
                onPress={() => tx.confirm({
                  title: ar ? 'تفعيل الإرسال عبر UID' : 'Activate send-by-UID',
                  rows: [['UID', uidForAddress(app.address)!],
                    [ar ? 'المحفظة' : 'Wallet', app.address!]],
                  platformFeeSoul: null,
                  networkFee: t.gasPaidInEth,
                  action: () => registerReferralCodeOnChain(app.account!),
                  after: () => {
                    setUidActivated(true);
                    void AsyncStorage.setItem(
                      `lsaix.uidActivated.v1.${app.address!.toLowerCase()}`, '1')
                      .catch(() => undefined);
                  },
                })} />
            )}
            <Sub>{ar
              ? 'شارك الـUID ليستلم أي حساب داخل المنصة بإرسال عبر UID، بدل مشاركة عنوان المحفظة.'
              : 'Share your UID so anyone on the platform can send to you by UID instead of your wallet address.'}</Sub>
          </Card>
        )}
        {/* Web quick actions; RTL flows send→receive→swap→stake from the right. */}
        <View onLayout={(e) => { offsets.current.actions = e.nativeEvent.layout.y; }}
          style={{ flexDirection: rtl ? 'row-reverse' : 'row', gap: 8 }}>
          {([
            { key: 'send', icon: 'send', label: t.send, active: walletPanel === 'send',
              onPress: () => { setSendStep(1); setWalletPanel((v) => v === 'send' ? null : 'send'); } },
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
          <View onLayout={(e) => { offsets.current.receive = e.nativeEvent.layout.y; }}>
          <Card>
            <View style={{ flexDirection: rtl ? 'row-reverse' : 'row', alignItems: 'center', gap: 8 }}>
              <NavIcon name="receive" size={20} color={colors.gold} />
              <Title>{t.receive}</Title>
            </View>
            {app.address ? (
              <>
                {/* Web QR: 184 white, radius 12, quiet zone inside the square. */}
                <View style={{
                  width: 184, height: 184, alignSelf: 'center', backgroundColor: '#ffffff',
                  borderRadius: 12, overflow: 'hidden',
                }}>
                  <QRCode value={app.address} size={184} quietZone={25} color="#111111" backgroundColor="#ffffff" />
                </View>
                <Text selectable
                  style={{
                    color: colors.text, fontSize: 12.5, lineHeight: 18, textAlign: 'center',
                    writingDirection: 'ltr', width: '100%', paddingHorizontal: 2,
                  }}>
                  {app.address}
                </Text>
                {!!uidForAddress(app.address) && (
                  <Text selectable style={{
                    color: colors.text, fontSize: 13, fontWeight: '800', textAlign: 'center',
                    writingDirection: 'ltr', width: '100%', paddingHorizontal: 2,
                  }}>UID: {uidForAddress(app.address)}</Text>
                )}
                <GoldButton fill label={t.copyAddress}
                  onPress={() => void Clipboard.setStringAsync(app.address!).then(() => Alert.alert(t.copied))} />
                <Text style={{ color: colors.muted, fontSize: 12, lineHeight: 17, textAlign: rtl ? 'right' : 'left' }}>
                  {ar
                    ? 'شارك هذا العنوان لاستلام عملات شبكة اختبار Robinhood Chain فقط. لا ترسل أموالًا حقيقية على الشبكة الرئيسية إلى هذا العنوان.'
                    : 'Share this address to receive Robinhood Chain Testnet test tokens only. Do not send real mainnet funds to it from here.'}
                </Text>
              </>
            ) : (
              <>
                <Sub>{t.walletRequired}</Sub>
                <GoldButton fill label={t.createWallet}
                  onPress={() => (navigation.navigate as (n: string, p?: object) => void)('More', { screen: 'Settings' })} />
              </>
            )}
          </Card>
          </View>
        )}
        {walletPanel === 'send' && (
          <View onLayout={(e) => { offsets.current.send = e.nativeEvent.layout.y; }}>
          <Card>
            <View style={{ flexDirection: rtl ? 'row-reverse' : 'row', alignItems: 'center', gap: 8 }}>
              <NavIcon name="send" size={20} color={colors.gold} />
              <Title>{t.send}</Title>
            </View>
            <Sub>{ar ? `الخطوة ${sendStep} من 3: ` : `Step ${sendStep} of 3: `}
              {sendStep === 1
                ? (ar ? 'عبر العنوان ولا UID؟' : 'By address or UID?')
                : sendStep === 2
                  ? (ar ? 'اختر العملة' : 'Choose the coin')
                  : (ar ? 'هدفع كام ولأي عنوان؟' : 'How much, and to which address?')}</Sub>
            {sendStep === 1 && (<>
            <View style={{ flexDirection: rtl ? 'row-reverse' : 'row', gap: 10 }}>
              {([['address', ar ? 'إرسال إلى عنوان' : 'Send to address'],
                 ['uid', ar ? 'إرسال عبر UID' : 'Send by UID']] as const).map(([mode, label]) => (
                <View key={mode} style={{ flex: 1, minWidth: 0 }}>
                  <GoldButton fill label={label} disabled={false}
                    onPress={() => { setSendMode(mode); setTo(''); setErr(null); setSendStep(2); }} />
                </View>
              ))}
            </View>
            </>)}
            {sendStep === 2 && (<>
            <Text style={s.label}>{t.selectToken}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 8, paddingVertical: 2 }}>
              {app.tokens.map((tok) => {
                const selected = sendSym === tok.symbol;
                return (
                  <Pressable key={tok.symbol} onPress={() => { setSendSym(tok.symbol); setSendStep(3); }}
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
            <GhostButton label={t.back} onPress={() => setSendStep(1)} />
            </>)}
            {sendStep === 3 && (<>
            <Field value={to}
              onChangeText={(v) => setTo(sendMode === 'uid' ? v.replace(/[^0-9]/g, '') : v)}
              autoCapitalize="none" autoCorrect={false}
              keyboardType={sendMode === 'uid' ? 'number-pad' : 'default'}
              maxLength={sendMode === 'uid' ? 10 : 42}
              placeholder={sendMode === 'uid' ? '1234567890' : t.recipient} />
            {sendMode === 'uid' && !!uidResolved && (
              <Sub>{ar ? 'محفظة المستلم: ' : 'Recipient wallet: '}{uidResolved}</Sub>
            )}
            {sendMode === 'uid' && isNumericUid(to.trim()) && !uidResolved && (
              <Sub>{ar
                ? 'جارٍ البحث عن UID… إن لم يظهر فالمحفظة بلا نشاط على المنصة بعد.'
                : 'Looking up UID… if it does not resolve, that wallet has no platform activity yet.'}</Sub>
            )}
            <Field value={amount} onChangeText={setAmount} placeholder={t.amount} keyboardType="decimal-pad" />
            <Row><Text style={s.label}>{ar ? 'هدفع' : 'You pay'}</Text>
              <Text style={s.value}>{amount || '0'} {sendSym}</Text></Row>
            <Row><Text style={s.label}>{ar ? 'إلى' : 'To'}</Text>
              <Text style={[s.value, { writingDirection: 'ltr' }]}>{sendMode === 'uid'
                ? `UID ${to.trim() || '—'}${uidResolved ? ` · ${shortAddr(uidResolved)}` : ''}`
                : (to.trim() ? shortAddr(to.trim()) : '—')}</Text></Row>
            <GoldButton busy={busy} disabled={locked} label={`${t.send} ${sendSym}`} onPress={() => {
              const dest = sendMode === 'uid' ? uidResolved : to.trim();
              if (!dest || !isAddress(dest)) {
                return setErr(sendMode === 'uid'
                  ? (ar ? 'الـUID غير معروف؛ أرقام فقط من 10 خانات.' : 'Unknown UID — digits only, 10 numbers.')
                  : t.recipient);
              }
              if (app.address && dest.toLowerCase() === app.address.toLowerCase()) {
                return setErr(ar ? 'هذا هو حسابك نفسه.' : 'That is your own account.');
              }
              tx.confirm({ title: `${t.send} ${sendSym}`,
                rows: sendMode === 'uid'
                  ? [[ar ? 'إلى UID' : 'To UID', to.trim().toUpperCase()],
                     [ar ? 'عنوان المحفظة' : 'Wallet address', dest],
                     [t.amount, `${amount || '0'} ${sendSym}`]]
                  : [[t.recipient, shortAddr(dest)], [t.amount, `${amount || '0'} ${sendSym}`]],
                platformFeeSoul: null,
                networkFee: t.gasPaidInEth,
                total: `${amount || '0'} ${sendSym}`,
                action: () => app.doSend(sendSym, dest as Address, parseAmount(amount, tokenBySymbol(sendSym).decimals)) });
            }} />
            <GhostButton label={t.back} onPress={() => setSendStep(2)} />
            </>)}
          </Card>
          </View>
        )}
        {/* Web portfolio table: asset / balance / price / value / send. */}
        <View onLayout={(e) => { offsets.current.portfolio = e.nativeEvent.layout.y; }}>
        <Card>
          <Title>{t.portfolio}</Title>
          <Sub>{ar ? 'الأرصدة مقروءة مباشرة من شبكة Robinhood Chain Testnet (على السلسلة).' : 'Balances are read directly from the Robinhood Chain Testnet (on-chain).'}</Sub>
          <View>
            <View style={{
              flexDirection: rtl ? 'row-reverse' : 'row', alignItems: 'center', gap: 6,
              paddingVertical: 8, borderBottomColor: colors.border, borderBottomWidth: 1,
            }}>
              {([
                { label: ar ? 'الأصل' : 'Asset', flex: 1.3 },
                { label: t.balance, flex: 1.05 },
                { label: t.price, flex: 0.85 },
                { label: ar ? 'القيمة' : 'Value', flex: 0.85 },
                { label: '', flex: 0.85 },
              ]).map((col, i) => (
                <Text key={i} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}
                  style={{
                    flex: col.flex, minWidth: 0, color: colors.muted, fontSize: 12, fontWeight: '700',
                    textAlign: rtl ? 'right' : 'left',
                  }}>
                  {col.label}
                </Text>
              ))}
            </View>
            {portfolioRows.map(({ tok, b, val, price }, idx) => (
              <View key={tok.symbol} style={{
                flexDirection: rtl ? 'row-reverse' : 'row', alignItems: 'center', gap: 6,
                paddingVertical: 8,
                borderBottomColor: colors.border,
                borderBottomWidth: idx === portfolioRows.length - 1 ? 0 : 1,
              }}>
                <View style={{
                  flex: 1.3, minWidth: 0, alignItems: 'center', gap: 6,
                  flexDirection: rtl ? 'row-reverse' : 'row',
                }}>
                  <TokenIcon symbol={tok.symbol} size={26} />
                  <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}
                    style={{ flexShrink: 1, color: colors.text, fontSize: 14, fontWeight: '800' }}>
                    {tok.symbol}
                  </Text>
                </View>
                {([fmt(b, tok.decimals, 6), fmtUsdCompact(price), fmtUsdCompact(val)]).map((cell, i) => (
                  <Text key={i} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.65}
                    style={{
                      flex: i === 0 ? 1.05 : 0.85, minWidth: 0, color: colors.text, fontSize: 13,
                      writingDirection: 'ltr', textAlign: rtl ? 'right' : 'left',
                    }}>
                    {cell}
                  </Text>
                ))}
                <View style={{ flex: 0.85, minWidth: 0 }}>
                  <Pressable disabled={b === 0n} accessibilityRole="button"
                    accessibilityLabel={`${t.send} ${tok.symbol}`}
                    accessibilityState={{ disabled: b === 0n }}
                    onPress={() => {
                      setSendSym(tok.symbol); setWalletPanel('send');
                      setTimeout(() => {
                        const y = offsets.current.send ?? offsets.current.actions;
                        if (y !== undefined) scrollRef.current?.scrollTo({ y: Math.max(0, y - 8), animated: true });
                      }, 80);
                    }}
                    style={({ pressed }) => ({
                      minHeight: 44, width: '100%', alignItems: 'center', justifyContent: 'center',
                      paddingHorizontal: 6, borderRadius: 10, borderWidth: 1,
                      borderColor: 'rgba(155,107,255,0.38)', backgroundColor: colors.card2,
                      opacity: b === 0n ? 0.5 : pressed ? 0.82 : 1,
                    })}>
                    <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}
                      style={{ color: colors.text, fontSize: 13, fontWeight: '700', textAlign: 'center' }}>
                      {t.send}
                    </Text>
                  </Pressable>
                </View>
              </View>
            ))}
          </View>
          <Text style={s.label}>{t.lpPositions}</Text>
          {app.poolsOnChain.filter((x) => x.lpMine > 0n).length === 0
            ? <Sub>{t.noActivity}</Sub>
            : app.poolsOnChain.filter((x) => x.lpMine > 0n).map((x) => (
              <Row key={x.pair}><Text style={s.value}>{x.a}/{x.b}</Text><Text style={s.label}>{fmt(x.lpMine, 18, 8)} LP</Text></Row>))}
          <Row><Text style={s.label}>{t.stakingSummary}</Text>
            <Text style={s.value}>{app.stakingOnChain
              ? `${fmt(app.stakingOnChain.positions.filter((x) => x.active).reduce((a, x) => a + x.amount, 0n), 18, 6)} SOUL · ${app.stakingOnChain.positions.filter((x) => x.active).length} ${t.position}`
              : '—'}</Text></Row>
        </Card>
        </View>
        <View onLayout={(e) => { offsets.current.faucet = e.nativeEvent.layout.y; }}>
        <Card>
          <Title>{t.faucet}</Title>
          <Sub>{t.faucetGives} ({t.perClaim}):</Sub>
          {FAUCET_AMOUNTS.map((f) => (
            <Row key={f.symbol}><TokenBadge symbol={f.symbol} /><Text style={s.value}>+{f.amount} {f.symbol}</Text></Row>
          ))}
          {soulFaucetEmpty === true && (
            <Sub>⚠️ {ar
              ? 'صنبور SOUL فارغ حاليًا — بانتظار إعادة التمويل من الإدارة.'
              : 'SOUL faucet is empty right now — awaiting refill by the team.'}</Sub>)}
          <Row><TokenBadge symbol="USDT" /><Text style={s.value}>+1,000 USDT</Text></Row>
          <Sub>{ar
            ? 'صنبور العقود الآجلة — يوصل في محفظتك (صف USDT). زر واحد يطالب بالصنبورين معًا؛ إن كان أحدهما في فترة انتظار أو فارغًا يُطلب المتاح فقط.'
            : 'Futures faucet — lands in your wallet (USDT row). One button claims both together; if one is on cooldown or empty, only the available one is claimed.'}</Sub>
          {futuresLeftMs > 0 && <Sub>⏳ USDT {t.faucetWait} {fmtLeft(futuresLeftMs)}</Sub>}
          <Sub>{t.faucetEvery24} · {t.faucetEstFee}: ~{FAUCET_EST_FEE_ETH} ETH</Sub>
          <Row><TokenBadge symbol="ETH" />
            <Text style={s.value}>{t.balance}: {ethDisplay !== null
              ? `${fmt(ethDisplay, 18, 6)} ETH`
              : (app.address ? t.loading : '0 ETH')}</Text></Row>
          {faucetLeftMs > 0 && <Sub>⏳ SOUL {t.faucetWait} {faucetLeftText}</Sub>}
          {ethConfirmedZero && <Sub>⚠️ {t.needGasEth}</Sub>}
          <GasFaucetButtons />
          <GoldButton busy={busy} disabled={locked || faucetWait || ethConfirmedZero || !app.address || !app.unlocked}
            label={!app.unlocked ? t.createWallet
              : faucetWait ? `${t.faucetWait} ${fmtLeft(Math.min(
                  faucetLeftMs > 0 ? faucetLeftMs : Infinity,
                  futuresLeftMs > 0 ? futuresLeftMs : Infinity))}`
              : (ar ? 'المطالبة بالصنبورين معًا' : 'Claim both faucets')}
            onPress={() => void confirmFaucet()} />
        </Card>
        </View>
        <Card>
          <OwnedNfts />
          <GoldButton label={t.badgeGoGallery} onPress={() => {
            (navigation.navigate as (n: string, p?: object) => void)(
              'Rewards', { section: 'badges', nonce: Date.now() });
          }} />
        </Card>
        <View onLayout={(e) => { offsets.current.history = e.nativeEvent.layout.y; }}>
        <Card>
          <Title>{t.activity}</Title>
          {app.activity.length === 0 && <Sub>{t.noActivity}</Sub>}
          <ScrollView nestedScrollEnabled showsVerticalScrollIndicator
            style={{ height: 320, maxHeight: 320 }}
            contentContainerStyle={{ gap: 2, paddingEnd: 4 }}>
          {app.activity.map((a) => (
            <Pressable key={a.id} disabled={!a.hash}
              onPress={() => a.hash && void Linking.openURL(`${ROBINHOOD_EXPLORER_URL}/tx/${a.hash}`)}>
              <Row>
                <View style={{ flex: 1 }}>
                  <Text style={s.value}>{a.kind}: {a.label}</Text>
                  <Text style={s.label}>{new Date(a.at).toLocaleString()} · {a.hash ? shortAddr(a.hash) : ''} · {a.status}{a.hash ? ` · ${t.viewOnExplorer} ↗` : ''}</Text>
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
