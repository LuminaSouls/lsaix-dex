import React, { useEffect, useState } from 'react';
import { Alert, Image, Linking, ScrollView, Share, Switch, Text, View } from 'react-native';
import { useApp } from '../state/AppContext';
import { Card, DemoBanner, ErrorText, Field, GhostButton, GoldButton, MainnetBanner, Row, Screen, Sub, TestnetBadge, Title, localizeError, s } from '../components/ui';
import { copySensitive } from '../utils/security';
import { pinPolicyError, verifyPin } from '../wallet/storage';
import { CHAINS } from '../config/chains';
import { changePin, exportBackup } from '../wallet/storage';
import { biometricGate } from '../wallet/biometric';
import { colors } from '../theme';

export default function Settings() {
  const app = useApp(); const { t } = app;
  const [pin, setPin] = useState(''); const [newPin, setNewPin] = useState('');
  const [seed, setSeed] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!seed) return undefined;
    const id = setTimeout(() => setSeed(null), 30_000);
    return () => clearTimeout(id);
  }, [seed]);
  const run = (fn: () => Promise<void>) => {
    setBusy(true); setErr(null);
    fn().catch((e) => setErr(localizeError(t, e instanceof Error ? e.message : String(e)))).finally(() => setBusy(false));
  };
  return (
    <Screen>
      <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 24 }}>
        <Title>✦ {t.settings}</Title>
        <TestnetBadge compact /><DemoBanner /><MainnetBanner /><ErrorText text={err} />
        <Card>
          <Title>G  {t.googleSignIn}</Title>
          {app.googleProfile ? (
            <>
              <Row>
                {!!app.googleProfile.picture && (
                  <Image source={{ uri: app.googleProfile.picture }} style={{ width: 44, height: 44, borderRadius: 22 }} />
                )}
                <View style={{ flex: 1 }}>
                  <Text style={s.value}>{app.googleProfile.name}</Text>
                  <Sub>{app.googleProfile.email}</Sub>
                </View>
              </Row>
              <Sub>{t.googleProfileOnly}</Sub>
              {app.walletLinks.filter((l) => l.sub === app.googleProfile!.sub).map((l) => (
                <Row key={l.address}>
                  <Text style={[s.value, { flex: 1 }]}>✓ {t.googleLinked}: {l.address}</Text>
                  <GhostButton label={t.googleUnlink} disabled={busy} onPress={() => run(async () => {
                    await app.unlinkWalletFromGoogle(l.address, pin || undefined);
                  })} />
                </Row>
              ))}
              <GhostButton label={t.googleLinkWallet} disabled={busy || !app.unlocked} onPress={() => run(async () => {
                await app.linkWalletToGoogle(); Alert.alert(t.success);
              })} />
              {!app.unlocked && <Sub>{t.googleLinkNeedsUnlock}</Sub>}
              <Title>{t.cloudBackup}</Title>
              <Sub>{t.cloudBackupNote}</Sub>
              <GhostButton label={t.cloudBackupUpload} disabled={busy || !app.meta} onPress={() => run(async () => {
                await app.cloudBackupUpload(); Alert.alert(t.cloudBackupDone);
              })} />
              <GhostButton label={t.cloudBackupRestore} disabled={busy} onPress={() => run(async () => {
                if (!pin) throw new Error(t.exportNeedsPin);
                await app.cloudBackupRestore(pin); setPin(''); Alert.alert(t.success);
              })} />
              <GhostButton label={t.cloudBackupDelete} disabled={busy} onPress={() => run(async () => {
                const deleted = await app.cloudBackupDelete();
                Alert.alert(deleted ? t.cloudBackupDeleted : t.cloudBackupNone);
              })} />
              <GhostButton label={t.googleSignOut} disabled={busy} onPress={() => run(app.googleSignOut)} />
            </>
          ) : (
            <>
              <Sub>{t.googleProfileOnly}</Sub>
              <GoldButton busy={busy} label={`G  ${t.googleSignIn}`} onPress={() => run(async () => {
                if (!app.googleConfigured) throw new Error(t.googleSetupNeeded);
                await app.googleSignIn();
              })} />
              {!app.googleConfigured && <Sub>{t.googleSetupNeeded}</Sub>}
            </>
          )}
        </Card>
        <Card>
          <Title>{t.network}</Title>
          {CHAINS.map((c) => (
            <GhostButton key={c.id} label={`${app.chainId === c.id ? '✓ ' : ''}${app.lang === 'ar' ? c.nameAr : c.nameEn} (${c.id})${c.tradingEnabled ? '' : ' 🔒'}`}
              onPress={() => app.setChainId(c.id)} />
          ))}
          <Sub>{t.disclaimer}</Sub>
        </Card>
        <Card>
          <Title>{t.language}</Title>
          <Row>
            <GhostButton label={app.lang === 'ar' ? '✓ العربية (RTL)' : 'العربية (RTL)'} onPress={() => app.setLang('ar')} />
            <GhostButton label={app.lang === 'en' ? '✓ English' : 'English'} onPress={() => app.setLang('en')} />
          </Row>
        </Card>
        <Card>
          <Title>{t.security}</Title>
          <Row><Text style={s.value}>{t.biometric}</Text>
            <Switch value={app.biometricEnabled} trackColor={{ true: colors.gold }}
              onValueChange={(v) => run(async () => {
                // Changing the second factor requires the PIN (and the
                // biometric itself when disabling it) — an unlocked phone
                // alone must not weaken wallet security.
                if (!pin) throw new Error(t.exportNeedsPin);
                if (!v && app.biometricEnabled && !(await biometricGate(t.biometric))) throw new Error(t.authRequired);
                await verifyPin(pin); setPin('');
                app.setBiometricEnabled(v);
              })} /></Row>
          <Field value={pin} onChangeText={setPin} placeholder={t.enterPin} keyboardType="number-pad" secureTextEntry />
          <Field value={newPin} onChangeText={setNewPin} placeholder={t.changePin} keyboardType="number-pad" secureTextEntry />
          <GhostButton label={t.changePin} disabled={busy || !app.meta} onPress={() => run(async () => {
            const weak = pinPolicyError(newPin);
            if (weak) throw new Error(weak);
            if (app.biometricEnabled && !(await biometricGate(t.changePin))) throw new Error(t.authRequired);
            await changePin(pin, newPin); setPin(''); setNewPin(''); Alert.alert(t.success);
          })} />
          <GhostButton label={seed ? t.hide : t.viewSeed} disabled={!app.meta} onPress={() => {
            if (seed) return setSeed(null);
            run(async () => {
              if (app.biometricEnabled && !(await biometricGate(t.viewSeed))) throw new Error(t.authRequired);
              setSeed(await app.revealSecret(pin));
            });
          }} />
          {seed && <>
            <Sub>{t.seedScreenshotWarn} {t.seedAutoHide}</Sub>
            <Text style={{ color: colors.warn, lineHeight: 22 }}>{seed}</Text>
          </>}
          <GhostButton label={t.exportBackup} disabled={!app.meta} onPress={() => run(async () => {
            if (!pin) throw new Error(t.exportNeedsPin);
            if (app.biometricEnabled && !(await biometricGate(t.exportBackup))) throw new Error(t.authRequired);
            await verifyPin(pin); setPin('');
            const backup = await exportBackup();
            await copySensitive(backup);
            Alert.alert(t.exportBackup, t.clipboardWarn);
            await Share.share({ message: backup, title: 'LuminaSouls DEX encrypted backup' });
          })} />
          <GhostButton label={t.lock} disabled={!app.unlocked} onPress={app.lock} />
          <GoldButton danger label={t.deleteWallet} disabled={!app.meta} onPress={() => Alert.alert(t.deleteWallet, t.deleteWarn, [
            { text: t.cancel, style: 'cancel' },
            { text: t.confirm, style: 'destructive', onPress: () => run(async () => {
              if (!pin) throw new Error(t.exportNeedsPin);
              await verifyPin(pin); setPin('');
              await app.removeWallet();
            }) },
          ])} />
        </Card>
        <Card>
          <Title>{t.connectExternal}</Title>
          <Sub>{t.wcStub}</Sub>
          <GhostButton label={t.metamask} onPress={() => void Linking.openURL('https://metamask.app.link/')} />
          <GhostButton label={t.okx} onPress={() => void Linking.openURL('okx://wallet/dapp/url').catch(() => Linking.openURL('https://www.okx.com/web3'))} />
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
