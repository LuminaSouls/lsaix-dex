import React, { useEffect, useState } from 'react';
import { Alert, ScrollView, Switch, Text, View } from 'react-native';
import { useApp } from '../state/AppContext';
import {
  Card, DemoBanner, ErrorText, Field, GhostButton, GoldButton, MainnetBanner,
  Row, Screen, Sub, TestnetBadge, Title, localizeError, s, LanguagePicker } from '../components/ui';
import { copySensitive } from '../utils/security';
import { CHAINS } from '../config/chains';
import { biometricGate } from '../wallet/biometric';
import { colors } from '../theme';
import { ProfileEditor } from '../components/ProfileEditor';
import { accountFromSecret } from '../wallet/storage';

export default function Settings() {
  const app = useApp(); const { t } = app;
  const [seed, setSeed] = useState<string | null>(null);
  const [privKey, setPrivKey] = useState<string | null>(null);
  const [backupPassword, setBackupPassword] = useState('');
  const [backupMsg, setBackupMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [restoreMode, setRestoreMode] = useState<'mnemonic' | 'privateKey' | null>(null);
  const [restoreText, setRestoreText] = useState('');
  const restorePreview = (() => {
    if (!restoreMode || !restoreText.trim()) return null;
    try { return accountFromSecret(restoreMode, restoreText.trim()).address; }
    catch { return 'invalid' as const; }
  })();
  useEffect(() => {
    if (!seed && !privKey) return undefined;
    const id = setTimeout(() => { setSeed(null); setPrivKey(null); }, 30_000);
    return () => clearTimeout(id);
  }, [seed, privKey]);
  const run = (fn: () => Promise<void>) => {
    setBusy(true); setErr(null);
    fn().catch((e) => setErr(localizeError(t, e instanceof Error ? e.message : String(e))))
      .finally(() => setBusy(false));
  };
  return (
    <Screen>
      <ScrollView contentContainerStyle={{ gap: 14, paddingBottom: 28 }}>
        <Title>✦ {t.settings}</Title>
        <TestnetBadge compact /><DemoBanner /><MainnetBanner /><ErrorText text={err} />
        <ProfileEditor />

        {/* ---- Local wallet (no Google sign-in) ---- */}
        <Card>
          <Title>⬡ {t.wallet}</Title>
          <View style={{
            backgroundColor: colors.bg2, borderColor: colors.goldDark, borderWidth: 1,
            borderRadius: 14, padding: 14, gap: 6,
          }}>
            <Row>
              <Text style={[s.value, { flex: 1 }]}>{t.wallet}</Text>
              {app.isOwner && (
                <Text style={{ color: colors.gold, fontWeight: '900' }}>⚑ {t.adminTitle}</Text>
              )}
            </Row>
            <Text selectable style={{ color: colors.text, fontSize: 12 }}>{app.address}</Text>
            <GhostButton label={t.copyAddress} disabled={!app.address}
              onPress={() => run(async () => { await copySensitive(app.address ?? ''); })} />
          </View>
          <Sub>{t.walletLocalNote}</Sub>
          <GhostButton label={t.signOut} disabled={busy} onPress={() => {
            Alert.alert(t.signOut, t.exitWalletWarn, [
              { text: t.cancel, style: 'cancel' },
              { text: t.confirm, onPress: () => run(app.signOut) },
            ]);
          }} />
        </Card>

        {/* ---- Owner / admin wallet + recover another wallet ---- */}
        <Card>
          <Title>⚑ {t.ownerAdminTitle}</Title>
          <Sub>{t.contractOwnerWallet}:</Sub>
          <Text selectable style={{ color: colors.text, fontSize: 12 }}>{app.ownerAddress}</Text>
          <Sub>{t.okxOwnerNote}</Sub>
          <Sub>{t.connectOwnerUnavailable}</Sub>
          {!!app.designatedOwner && (<>
            <Sub>{t.designatedOwnerWallet}:</Sub>
            <Text selectable style={{ color: colors.text, fontSize: 12 }}>{app.designatedOwner}</Text>
          </>)}
          {app.isOwner && <Sub>{t.ownerAdminActive}</Sub>}
          <GoldButton label={t.designateOwner} busy={busy} disabled={!app.address}
            onPress={() => Alert.alert(t.ownerAdminTitle, t.designateOwnerWarn, [
              { text: t.cancel, style: 'cancel' },
              { text: t.confirm, onPress: () => run(async () => {
                if (app.biometricEnabled
                  && !(await biometricGate(t.ownerAdminTitle))) {
                  throw new Error(t.authRequired);
                }
                await app.designateOwnerWallet();
              }) },
            ])} />
          {!!app.designatedOwner && (
            <GhostButton label={t.clearDesignatedOwner} disabled={busy}
              onPress={() => run(app.clearDesignatedOwner)} />
          )}
          <Title>{t.restoreOtherWallet}</Title>
          <Sub>{t.restoreOtherNote}</Sub>
          <GhostButton label={t.restorePhrase} disabled={busy}
            onPress={() => { setRestoreMode('mnemonic'); setRestoreText(''); }} />
          <GhostButton label={t.restoreKey} disabled={busy}
            onPress={() => { setRestoreMode('privateKey'); setRestoreText(''); }} />
          {!!restoreMode && (<>
            <Sub>{restoreMode === 'mnemonic' ? t.seedWarn : t.keyWarn}</Sub>
            <Field value={restoreText} onChangeText={setRestoreText} multiline
              autoCapitalize="none" autoCorrect={false}
              placeholder={restoreMode === 'mnemonic' ? t.pasteSeed : t.pasteKey} />
            {restorePreview === 'invalid' && (
              <ErrorText text={restoreMode === 'mnemonic' ? t.invalidSeed : t.invalidKey} />
            )}
            {!!restorePreview && restorePreview !== 'invalid' && (
              <Sub>{t.derivedAddress}: {restorePreview}</Sub>
            )}
            <GoldButton
              label={restoreMode === 'mnemonic' ? t.restorePhrase : t.restoreKey}
              busy={busy}
              disabled={!restorePreview || restorePreview === 'invalid'}
              onPress={() => Alert.alert(t.restoreOtherWallet, t.overwriteWalletWarn, [
                { text: t.cancel, style: 'cancel' },
                { text: t.confirm, style: 'destructive', onPress: () => run(async () => {
                  if (app.biometricEnabled
                    && !(await biometricGate(t.restoreOtherWallet))) {
                    throw new Error(t.authRequired);
                  }
                  await app.saveAndOpenWallet(restoreMode, restoreText.trim());
                  setRestoreText(''); setRestoreMode(null);
                }) },
              ])} />
          </>)}
        </Card>

        {/* ---- Optional encrypted Google Drive backup ---- */}
        <Card>
          <Title>{t.cloudBackup}</Title>
          <Sub>{t.driveOptionalNote}</Sub>
          <Sub>{t.cloudBackupNote}</Sub>
          <Field value={backupPassword} onChangeText={setBackupPassword}
            secureTextEntry autoCapitalize="none" autoCorrect={false} maxLength={128}
            placeholder={t.backupPassword} />
          <Sub>{t.backupPasswordNote}</Sub>
          {!!backupMsg && <Sub>{backupMsg}</Sub>}
          <GoldButton label={t.cloudBackupUpload} busy={busy}
            disabled={backupPassword.length < 6 || !app.meta}
            onPress={() => run(async () => {
              await app.cloudBackupUpload(backupPassword);
              setBackupMsg(t.cloudBackupDone);
            })} />
          <GhostButton label={t.cloudBackupRestore} disabled={busy || backupPassword.length < 6}
            onPress={() => {
              Alert.alert(t.cloudBackupRestore, t.overwriteWalletWarn, [
                { text: t.cancel, style: 'cancel' },
                {
                  text: t.confirm, style: 'destructive',
                  onPress: () => run(async () => {
                    await app.cloudBackupRestore(backupPassword);
                    setBackupMsg(t.success);
                  }),
                },
              ]);
            }} />
          <GhostButton label={t.cloudBackupDelete} disabled={busy}
            onPress={() => run(async () => {
              const deleted = await app.cloudBackupDelete();
              setBackupMsg(deleted ? t.cloudBackupDeleted : t.cloudBackupNone);
            })} />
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
          <Sub>🔒 {t.walletStaysOnDevice}</Sub>
          <GhostButton label={seed ? t.hide : t.viewSeed} disabled={!app.meta} onPress={() => {
            if (seed) return setSeed(null);
            Alert.alert(t.viewSeed, t.privateKeyWarn, [
              { text: t.cancel, style: 'cancel' },
              { text: t.privateKeyConfirm, style: 'destructive', onPress: () => run(async () => {
                if (!(await biometricGate(t.viewSeed))) throw new Error(t.authRequired);
                setSeed(await app.revealSecret());
              }) },
            ]);
          }} />
          {seed && <>
            <Sub>{t.seedScreenshotWarn} {t.seedAutoHide}</Sub>
            <Text selectable style={{ color: colors.warn, lineHeight: 22 }}>{seed}</Text>
            <GhostButton label={t.copySecret} onPress={() => run(async () => {
              await copySensitive(seed); Alert.alert(t.clipboardWarn);
            })} />
          </>}
          <GhostButton label={privKey ? t.hide : t.exportPrivateKey} disabled={!app.meta} onPress={() => {
            if (privKey) return setPrivKey(null);
            Alert.alert(t.exportPrivateKey, t.privateKeyWarn, [
              { text: t.cancel, style: 'cancel' },
              { text: t.privateKeyConfirm, style: 'destructive', onPress: () => run(async () => {
                if (!(await biometricGate(t.exportPrivateKey))) throw new Error(t.authRequired);
                setPrivKey(await app.revealPrivateKey());
              }) },
            ]);
          }} />
          {privKey && <>
            <Sub>⚠️ {t.seedScreenshotWarn} {t.secretAutoHide}</Sub>
            <Text selectable style={{ color: colors.warn, lineHeight: 22, fontSize: 12 }}>{privKey}</Text>
            <GhostButton label={t.copySecret} onPress={() => run(async () => {
              await copySensitive(privKey); Alert.alert(t.clipboardWarn);
            })} />
          </>}
          <GoldButton danger label={t.deleteWallet} disabled={!app.meta}
            onPress={() => Alert.alert(t.deleteWallet, t.deleteWalletWarn2, [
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
