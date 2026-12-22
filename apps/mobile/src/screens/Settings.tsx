import React, { useEffect, useState } from 'react';
import { Alert, Image, Linking, Pressable, ScrollView, Switch, Text, View } from 'react-native';
import { isAddress, type Address } from 'viem';
import { useApp } from '../state/AppContext';
import {
  Card, DemoBanner, ErrorText, Field, GhostButton, GoldButton, MainnetBanner,
  Row, Screen, Sub, TestnetBadge, Title, localizeError, s, LanguagePicker } from '../components/ui';
import { copySensitive } from '../utils/security';
import { CHAINS } from '../config/chains';
import { biometricGate } from '../wallet/biometric';
import { colors } from '../theme';
import { ConnectWalletButton } from '../components/ConnectWallet';

export default function Settings() {
  const app = useApp(); const { t } = app;
  const [seed, setSeed] = useState<string | null>(null);
  const [extAddr, setExtAddr] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!seed) return undefined;
    const id = setTimeout(() => setSeed(null), 30_000);
    return () => clearTimeout(id);
  }, [seed]);
  const run = (fn: () => Promise<void>) => {
    setBusy(true); setErr(null);
    fn().catch((e) => setErr(localizeError(t, e instanceof Error ? e.message : String(e))))
      .finally(() => setBusy(false));
  };
  const prof = app.googleProfile;
  const myLinks = prof ? app.walletLinks.filter((l) => l.sub === prof.sub) : [];
  const autoLink = myLinks.find(
    (l) => app.address && l.address.toLowerCase() === app.address.toLowerCase());
  const externalLinks = myLinks.filter((l) => l !== autoLink);
  return (
    <Screen>
      <ScrollView contentContainerStyle={{ gap: 14, paddingBottom: 28 }}>
        <Title>✦ {t.settings}</Title>
        <TestnetBadge compact /><DemoBanner /><MainnetBanner /><ErrorText text={err} />

        {/* ---- Google account + Linking the wallet ---- */}
        <Card>
          <Title>G  {t.googleSignIn}</Title>
          {prof ? (
            <>
              <Row>
                {!!prof.picture && (
                  <Image source={{ uri: prof.picture }}
                    style={{ width: 48, height: 48, borderRadius: 24, borderWidth: 2, borderColor: colors.gold }} />
                )}
                <View style={{ flex: 1 }}>
                  <Text style={s.value}>{prof.name}</Text>
                  <Sub>{prof.email}</Sub>
                </View>
                {app.isAdminEmail && (
                  <Text style={{ color: colors.gold, fontWeight: '900' }}>⚑ {t.adminTitle}</Text>
                )}
              </Row>
              <Title>⬡ {t.linkWalletTitle}</Title>
              <View style={{
                backgroundColor: colors.bg2, borderColor: colors.goldDark, borderWidth: 1,
                borderRadius: 14, padding: 14, gap: 6,
              }}>
                <Row>
                  <Text style={[s.value, { flex: 1 }]}>{t.autoWallet}</Text>
                  <Text style={{ color: colors.success, fontWeight: '900' }}>
                    {autoLink ? t.linkStatusLinked : '…'}
                  </Text>
                </Row>
                <Text style={{ color: colors.muted, fontSize: 12 }}>{prof.email}</Text>
                <Text selectable style={{ color: colors.text, fontSize: 12 }}>{app.address}</Text>
                <GhostButton label={t.copyAddress} disabled={!app.address}
                  onPress={() => run(async () => { await copySensitive(app.address ?? ''); })} />
              </View>
              {externalLinks.map((l) => (
                <View key={l.address} style={{
                  backgroundColor: colors.bg2, borderColor: colors.border, borderWidth: 1,
                  borderRadius: 14, padding: 14, gap: 6,
                }}>
                  <Row>
                    <Text style={[s.value, { flex: 1 }]}>{t.linkStatusLinked}</Text>
                    <GhostButton label={t.googleUnlink} disabled={busy}
                      onPress={() => run(async () => { await app.unlinkWalletFromGoogle(l.address); })} />
                  </Row>
                  <Text selectable style={{ color: colors.text, fontSize: 12 }}>{l.address}</Text>
                  {!l.signature && <Sub>{t.linkWatchOnly}</Sub>}
                </View>
              ))}
              <ConnectWalletButton />
              <Sub>{t.googleProfileOnly}</Sub>
              <GhostButton label={t.signOut} disabled={busy} onPress={() => run(app.signOut)} />
            </>
          ) : (
            <GoldButton busy={busy} label={`G  ${t.googleSignIn}`} onPress={() => run(async () => {
              if (!app.googleConfigured) throw new Error(t.googleSetupNeeded);
              await app.googleSignIn();
            })} />
          )}
        </Card>

        {/* ---- Language ---- */}
        <Card>
          <Title>{t.language}</Title>
          <View style={{ alignItems: 'flex-start' }}><LanguagePicker /></View>
        </Card>

        <Card>
          <Title>{t.network}</Title>
          {CHAINS.map((c) => (
            <GhostButton key={c.id}
              label={`${app.chainId === c.id ? '✓ ' : ''}${app.lang === 'ar' ? c.nameAr : c.nameEn} (${c.id})${c.tradingEnabled ? '' : ' 🔒'}`}
              onPress={() => app.setChainId(c.id)} />
          ))}
          <Sub>{t.disclaimer}</Sub>
        </Card>

        {/* ---- Security: seed backup (optional, not a gate) ---- */}
        <Card>
          <Title>{t.security}</Title>
          <Row>
            <Text style={s.value}>{t.biometric}</Text>
            <Switch value={app.biometricEnabled} trackColor={{ true: colors.gold }}
              onValueChange={(v) => run(async () => {
                if (!v && app.biometricEnabled && !(await biometricGate(t.biometric))) {
                  throw new Error(t.authRequired);
                }
                app.setBiometricEnabled(v);
              })} />
          </Row>
          <GhostButton label={seed ? t.hide : t.viewSeed} disabled={!app.meta} onPress={() => {
            if (seed) return setSeed(null);
            run(async () => {
              if (app.biometricEnabled && !(await biometricGate(t.viewSeed))) {
                throw new Error(t.authRequired);
              }
              setSeed(await app.revealSecret());
            });
          }} />
          {seed && <>
            <Sub>{t.seedScreenshotWarn} {t.seedAutoHide}</Sub>
            <Text selectable style={{ color: colors.warn, lineHeight: 22 }}>{seed}</Text>
            <GhostButton label={t.copyAddress} onPress={() => run(async () => {
              await copySensitive(seed); Alert.alert(t.clipboardWarn);
            })} />
          </>}
          <GoldButton danger label={t.deleteWallet} disabled={!app.meta}
            onPress={() => Alert.alert(t.deleteWallet, t.deleteWarn, [
              { text: t.cancel, style: 'cancel' },
              { text: t.confirm, style: 'destructive', onPress: () => run(async () => {
                if (app.biometricEnabled && !(await biometricGate(t.deleteWallet))) {
                  throw new Error(t.authRequired);
                }
                await app.removeWallet();
              }) },
            ])} />
        </Card>

        {app.demoMode && (
          <Card>
            <Title>{t.demo}</Title>
            <GhostButton label={t.resetDemo} onPress={() => run(app.resetSimulation)} />
          </Card>
        )}
        <Card>
          <Title>{t.about}</Title>
          <Sub>LuminaSouls DEX · LS AI X / LuminaSouls · v1.0.0</Sub>
          <Sub>{t.disclaimer}</Sub>
        </Card>
      </ScrollView>
    </Screen>
  );
}
