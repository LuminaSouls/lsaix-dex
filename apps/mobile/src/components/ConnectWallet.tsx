import React, { useState } from 'react';
import { Alert, Linking, Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { isAddress, type Address } from 'viem';
import { useApp } from '../state/AppContext';
import { Field, GhostButton, GoldButton, Sub } from './ui';
import { colors, glow, radius } from '../theme';
import { walletConnectProjectId } from '../config/contracts';
import { shortAddr } from '../utils/format';

/**
 * Connect Wallet sheet: the familiar DEX wallet list. On mobile each wallet
 * opens via its deep link; the connected address is then confirmed by
 * pasting it here (watch-only link to the Google account) until a
 * WalletConnect project id is configured — that limitation is labeled
 * honestly in the sheet. Trading signs with the automatic Google wallet.
 */
const WALLETS: { name: string; glyph: string; deepLink: string; fallback: string }[] = [
  { name: 'MetaMask', glyph: '🦊', deepLink: 'metamask://', fallback: 'https://metamask.app.link/' },
  { name: 'OKX Wallet', glyph: '⬛', deepLink: 'okx://wallet/dapp/url', fallback: 'https://www.okx.com/web3' },
  { name: 'Trust Wallet', glyph: '🛡', deepLink: 'trust://', fallback: 'https://trustwallet.com/download' },
  { name: 'Coinbase Wallet', glyph: '🔵', deepLink: 'cbwallet://', fallback: 'https://www.coinbase.com/wallet' },
  { name: 'Binance Wallet', glyph: '◆', deepLink: 'bnc://', fallback: 'https://www.binance.com/en/web3wallet' },
];

export function ConnectWalletButton() {
  const app = useApp(); const { t } = app;
  const [open, setOpen] = useState(false);
  const [addr, setAddr] = useState('');
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const connected = app.external;
  const openWallet = async (w: typeof WALLETS[number]) => {
    setPicked(w.name);
    try { await Linking.openURL(w.deepLink); }
    catch { await Linking.openURL(w.fallback).catch(() => Alert.alert(t.error)); }
  };
  const confirm = async () => {
    if (!isAddress(addr.trim())) { Alert.alert(t.linkExternalAddr); return; }
    setBusy(true);
    try {
      const a = addr.trim() as Address;
      await app.linkExternalWallet(a);
      app.setExternal(a);
      setAddr(''); setOpen(false);
      Alert.alert(t.success, `${picked ?? 'Wallet'} · ${shortAddr(a)}`);
    } catch (e) {
      Alert.alert(t.error, e instanceof Error ? e.message : String(e));
    } finally { setBusy(false); }
  };
  return (
    <>
      <Pressable onPress={() => setOpen(true)} style={({ pressed }) => ({
        backgroundColor: connected ? colors.card2 : colors.gold,
        borderColor: colors.gold, borderWidth: 1, borderRadius: 14,
        paddingVertical: 13, paddingHorizontal: 16,
        flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10,
        opacity: pressed ? 0.85 : 1, ...(connected ? {} : glow),
      })}>
        <Text style={{ fontSize: 17 }}>⬢</Text>
        <Text style={{
          color: connected ? colors.gold : colors.goldText, fontWeight: '900', fontSize: 15,
        }}>
          {connected ? `${t.walletConnected} · ${shortAddr(connected)}` : t.connectWallet}
        </Text>
      </Pressable>
      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(10,4,24,0.72)' }} onPress={() => setOpen(false)} />
        <View style={{
          backgroundColor: colors.bg2, borderTopColor: colors.goldDark, borderTopWidth: 1,
          borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, maxHeight: '82%',
        }}>
          <ScrollView contentContainerStyle={{ gap: 10, paddingBottom: 12 }}>
            <Text style={{ color: colors.text, fontSize: 20, fontWeight: '900', textAlign: 'center' }}>
              {t.connectWallet}
            </Text>
            <Sub>{t.connectWalletNote}</Sub>
            {WALLETS.map((w) => (
              <Pressable key={w.name} onPress={() => void openWallet(w)} style={({ pressed }) => ({
                flexDirection: 'row', alignItems: 'center', gap: 14,
                backgroundColor: picked === w.name ? colors.card2 : colors.card,
                borderColor: picked === w.name ? colors.gold : colors.border, borderWidth: 1,
                borderRadius: radius, paddingVertical: 15, paddingHorizontal: 16,
                opacity: pressed ? 0.85 : 1,
              })}>
                <Text style={{ fontSize: 24 }}>{w.glyph}</Text>
                <Text style={{ color: colors.text, fontWeight: '800', fontSize: 16, flex: 1 }}>{w.name}</Text>
                <Text style={{ color: colors.gold, fontWeight: '900' }}>↗</Text>
              </Pressable>
            ))}
            <View style={{
              flexDirection: 'row', alignItems: 'center', gap: 14,
              backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1,
              borderRadius: radius, paddingVertical: 15, paddingHorizontal: 16, opacity: 0.75,
            }}>
              <Text style={{ fontSize: 24 }}>◈</Text>
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.text, fontWeight: '800', fontSize: 16 }}>WalletConnect</Text>
                <Text style={{ color: colors.muted, fontSize: 12 }}>
                  {walletConnectProjectId ? 'QR / deep link' : t.walletConnectSoon}
                </Text>
              </View>
            </View>
            {connected ? (
              <>
                <Sub>{t.walletConnected}: {connected}</Sub>
                <Sub>{t.linkWatchOnly}</Sub>
                <GhostButton label={t.disconnectWallet} onPress={() => {
                  void app.unlinkWalletFromGoogle(connected).catch(() => undefined);
                  app.setExternal(null); setOpen(false);
                }} />
              </>
            ) : (
              <>
                <Field value={addr} onChangeText={setAddr} placeholder={t.linkExternalAddr}
                  autoCapitalize="none" autoCorrect={false} maxLength={42} />
                <GoldButton busy={busy} label={t.connectWallet} onPress={() => void confirm()} />
              </>
            )}
            <GhostButton label={t.back} onPress={() => setOpen(false)} />
          </ScrollView>
        </View>
      </Modal>
    </>
  );
}
