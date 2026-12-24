import React, { useEffect, useRef, useState } from 'react';
import { useRoute } from '@react-navigation/native';
import { Alert, ScrollView, Switch, Text, View } from 'react-native';
import { useApp } from '../state/AppContext';
import {
  Card, ErrorText, Field, GhostButton, GoldButton, MainnetBanner,
  Row, Screen, Sub, TestnetBadge, Title, localizeError, s, LanguagePicker } from '../components/ui';
import { copySensitive } from '../utils/security';
import { CHAINS } from '../config/chains';
import { biometricGate } from '../wallet/biometric';
import { colors } from '../theme';
import { ProfileEditor } from '../components/ProfileEditor';
import { accountFromSecret } from '../wallet/storage';
import {
  changeWalletPassword, hasWalletPassword, setWalletPassword,
  verifyWalletPassword, walletPasswordError,
} from '../wallet/password';
import { uidForAddress } from '../wallet/uid';
import {
  backupPasswordUploadError, hasArabicPasswordText, normalizePasswordText,
} from '../wallet/passwordText';

export default function Settings() {
  const app = useApp(); const { t } = app;
  // Drawer deep-link: { section: 'kyc', nonce } scrolls to the KYC card.
  const route = useRoute<{ key: string; name: string; params?: { section?: string; nonce?: number } }>();
  const scrollRef = useRef<{ scrollTo: (o: { y: number; animated?: boolean }) => void } | null>(null);
  const kycY = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (route.params?.section !== 'kyc') return undefined;
    const id = setTimeout(() => {
      if (kycY.current !== undefined) {
        scrollRef.current?.scrollTo({ y: Math.max(0, kycY.current - 8), animated: true });
      }
    }, 350);
    return () => clearTimeout(id);
  }, [route.params?.section, route.params?.nonce]);
  const [seed, setSeed] = useState<string | null>(null);
  const [privKey, setPrivKey] = useState<string | null>(null);
  const [backupPassword, setBackupPassword] = useState('');
  const [backupPassword2, setBackupPassword2] = useState('');
  const [driveRestorePassword, setDriveRestorePassword] = useState('');
  const [driveFoundAddress, setDriveFoundAddress] = useState<string | null>(null);
  const [driveSearched, setDriveSearched] = useState(false);
  const [backupMsg, setBackupMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [walletPassword, setWalletPasswordInput] = useState('');
  const [walletPassword2, setWalletPassword2] = useState('');
  const [changeOld, setChangeOld] = useState('');
  const [changeNew, setChangeNew] = useState('');
  const [changeNew2, setChangeNew2] = useState('');
  const [hasPassword, setHasPassword] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    void hasWalletPassword(app.address).then((v) => { if (live) setHasPassword(v); });
    return () => { live = false; };
  }, [app.address]);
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
      <ScrollView ref={(r) => { scrollRef.current = r as typeof scrollRef.current; }} contentContainerStyle={{ gap: 14, paddingBottom: 28 }}>
        <Title>✦ {t.settings}</Title>
        <TestnetBadge compact /><MainnetBanner /><ErrorText text={err} />
        <ProfileEditor />

        {/* ---- KYC placeholder: locked, coming soon. No identity
             documents are requested or collected until this opens. ---- */}
        <View onLayout={(e) => { kycY.current = e.nativeEvent.layout.y; }}>
        <Card>
          <Row>
            <Title>🔒 {app.lang === 'ar' ? 'التحقق من الهوية (KYC)' : 'Identity Verification (KYC)'}</Title>
            <Text style={{ color: colors.warn, fontWeight: '900' }}>
              🔒 {app.lang === 'ar' ? 'قريبًا' : 'Coming soon'}
            </Text>
          </Row>
          <Sub>{app.lang === 'ar'
            ? 'التحقق من الهوية غير متاح بعد. عندما يفتح ستتمكن من تأكيد هويتك من هنا؛ حاليًا لا نطلب أي مستندات هوية ولا نجمعها.'
            : 'Identity verification is not available yet. When it opens you will be able to verify your identity here; for now we do not request or collect any identity documents.'}</Sub>
          <GoldButton
            label={app.lang === 'ar'
              ? '🔒 ابدأ التحقق من الهوية — قريبًا'
              : '🔒 Start identity verification — coming soon'}
            disabled onPress={() => undefined} />
        </Card>
        </View>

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
            {!!app.address && !!uidForAddress(app.address) && (<>
              <Text style={[s.value, { flex: 1 }]}>{t.walletUidLabel}</Text>
              <Text selectable style={{ color: colors.gold, fontSize: 13, fontWeight: '800' }}>
                {uidForAddress(app.address)}</Text>
              <Sub>{t.walletUidNote}</Sub>
            </>)}
          </View>
          <Sub>{t.walletLocalNote}</Sub>
        </Card>

        {/* ---- Recover another wallet. The owner/admin wallet section
             is intentionally not shown in Settings. ---- */}
        <Card>
          <Title>{t.restoreOtherWallet}</Title>
          <Sub>{t.restoreOtherNote}</Sub>
          <GhostButton label={t.restorePhrase} disabled={busy}
            onPress={() => { setRestoreMode('mnemonic'); setRestoreText(''); }} />
          <GhostButton label={t.restoreKey} disabled={busy}
            onPress={() => { setRestoreMode('privateKey'); setRestoreText(''); }} />
          {!!restoreMode && (<>
            <Sub>{restoreMode === 'mnemonic' ? t.seedWarn : t.keyWarn}</Sub>
            <Sub>{app.lang === 'ar'
              ? '⚠️ لا تضع هنا عبارة أو مفتاح محفظة OKX أو MetaMask أو أي محفظة أخرى. المحفظة المستعادة تُضاف منفصلة ومحافظك الحالية تبقى كما هي.'
              : '⚠️ Do not put an OKX, MetaMask or any other wallet phrase/key here. The restored wallet is added separately; your current wallets stay untouched.'}</Sub>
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
              onPress={() => run(async () => {
                if (app.biometricEnabled
                  && !(await biometricGate(t.restoreOtherWallet))) {
                  throw new Error(t.authRequired);
                }
                await app.saveAndOpenWallet(restoreMode, restoreText.trim());
                setRestoreText(''); setRestoreMode(null);
              })} />
          </>)}
        </Card>

        {/* ---- Optional encrypted Google Drive backup ---- */}
        <Card>
          <Title>{t.cloudBackup}</Title>
          <Sub>{t.driveOptionalNote}</Sub>
          <Sub>{t.cloudBackupNote}</Sub>
          <Sub>{app.lang === 'ar'
            ? 'كلمة سر نسخة Drive: اخترها الآن واكتبها مرتين بحروف وأرقام إنجليزية فقط (كبيرة وصغيرة) — كلمة سر عربية لن تُقبل عند الرفع. هي اللي هتفتح النسخة عند الاستعادة، وممكن تكون مختلفة عن الرقم السري للمحفظة.'
            : 'Drive backup password: choose it now and type it twice using English letters and digits only (upper and lower case) — an Arabic password will not be accepted at upload. It opens the backup on restore and may differ from your wallet PIN.'}</Sub>
          <Field value={backupPassword} onChangeText={setBackupPassword}
            secureTextEntry autoCapitalize="none" autoCorrect={false} maxLength={128}
            placeholder={t.backupPassword} />
          <Field value={backupPassword2} onChangeText={setBackupPassword2}
            secureTextEntry autoCapitalize="none" autoCorrect={false} maxLength={128}
            placeholder={app.lang === 'ar'
              ? 'أعد إدخال كلمة سر نسخة Drive' : 'Re-enter the Drive backup password'} />
          {(hasArabicPasswordText(backupPassword)
            || hasArabicPasswordText(backupPassword2)) && (
            <ErrorText text={app.lang === 'ar'
              ? 'كلمة سر عربية غير مقبولة عند الرفع: اكتبها بحروف وأرقام إنجليزية فقط.'
              : 'An Arabic backup password is not accepted at upload: use English letters and digits only.'} />)}
          {!!backupPassword2
            && normalizePasswordText(backupPassword) !== normalizePasswordText(backupPassword2) && (
            <ErrorText text={t.walletPasswordMismatch} />)}
          <Sub>{t.backupPasswordNote}</Sub>
          {hasPassword && (<>
            <Sub>{t.walletPasswordEnter}</Sub>
            <Field value={walletPassword} onChangeText={setWalletPasswordInput}
              secureTextEntry autoCapitalize="none" autoCorrect={false} maxLength={128}
              placeholder={t.walletPasswordLabel} />
            <Title>{app.lang === 'ar'
              ? 'تغيير كلمة سر المحفظة أو الرقم السري'
              : 'Change wallet password or PIN'}</Title>
            <Sub>{app.lang === 'ar'
              ? 'اكتب الرقم السري القديم، ثم الجديد مرتين. إن نسيت القديم فلا حل عندنا: لا نحفظ كلمة سرك أبدًا ولا نستطيع إعادة تعيينها — عبارة الاسترداد هي طريقك للعودة.'
              : 'Enter the old password/PIN, then the new one twice. If you forgot the old one there is no fix on our side: we never store your password and cannot reset it — the recovery phrase is your way back.'}</Sub>
            <Field value={changeOld} onChangeText={setChangeOld}
              secureTextEntry autoCapitalize="none" autoCorrect={false} maxLength={128}
              placeholder={app.lang === 'ar' ? 'الرقم السري القديم' : 'Old password or PIN'} />
            <Field value={changeNew} onChangeText={setChangeNew}
              secureTextEntry autoCapitalize="none" autoCorrect={false} maxLength={128}
              placeholder={app.lang === 'ar' ? 'الرقم السري الجديد' : 'New password or PIN'} />
            <Field value={changeNew2} onChangeText={setChangeNew2}
              secureTextEntry autoCapitalize="none" autoCorrect={false} maxLength={128}
              placeholder={app.lang === 'ar'
                ? 'أعد إدخال الرقم السري الجديد'
                : 'Re-enter the new password or PIN'} />
            {!!changeNew && walletPasswordError(changeNew) && (
              <ErrorText text={walletPasswordError(changeNew) === 'WALLET_PASSWORD_TOO_WEAK'
                ? t.walletPasswordWeak : t.walletPasswordShort} />)}
            {!!changeNew2 && normalizePasswordText(changeNew) !== normalizePasswordText(changeNew2) && (
              <ErrorText text={t.walletPasswordMismatch} />)}
            <GoldButton
              label={app.lang === 'ar' ? 'تغيير الرقم السري' : 'Change password'}
              busy={busy}
              disabled={!changeOld || !!walletPasswordError(changeNew)
                || normalizePasswordText(changeNew) !== normalizePasswordText(changeNew2) || !app.address}
              onPress={() => run(async () => {
                if (!(await biometricGate(t.walletPasswordTitle))) {
                  throw new Error('WALLET_PASSWORD_WRONG');
                }
                await changeWalletPassword(app.address!, changeOld, changeNew);
                setChangeOld(''); setChangeNew(''); setChangeNew2('');
                setBackupMsg(app.lang === 'ar'
                  ? 'تم تغيير الرقم السري ✓' : 'Password changed ✓');
              })} />
          </>)}
          {!!backupMsg && <Sub>{backupMsg}</Sub>}
          <GoldButton label={t.cloudBackupUpload} busy={busy}
            disabled={!!backupPasswordUploadError(backupPassword)
              || hasArabicPasswordText(backupPassword2) || !app.meta
              || normalizePasswordText(backupPassword) !== normalizePasswordText(backupPassword2)
              || (!!hasPassword && !walletPassword)}
            onPress={() => run(async () => {
              // Uploading exports the secret (encrypted): wallet
              // password + phone fingerprint gate it first.
              if (hasPassword && app.address
                && !(await verifyWalletPassword(app.address, walletPassword))) {
                throw new Error('WALLET_PASSWORD_WRONG');
              }
              if (!(await biometricGate(t.cloudBackup))) {
                throw new Error('WALLET_PASSWORD_WRONG');
              }
              await app.cloudBackupUpload(backupPassword);
              setBackupPassword(''); setBackupPassword2('');
              setWalletPasswordInput('');
              setBackupMsg(t.cloudBackupDone);
            })} />
          {!driveSearched && (
            <GhostButton label={t.driveGoogleFirst} disabled={busy}
              onPress={() => run(async () => {
                const found = await app.cloudBackupFind();
                setDriveFoundAddress(found);
                setDriveSearched(true);
                setBackupMsg(found ? null : t.cloudBackupNone);
              })} />
          )}
          {driveSearched && driveFoundAddress && (<>
            <Sub>✓ {t.driveFoundWallet}: {driveFoundAddress}</Sub>
            <Sub>{t.driveEnterRegisteredPassword}</Sub>
            <Sub>{app.lang === 'ar'
              ? 'دي كلمة سر نسخة Drive اللي اخترتها وقت رفع النسخة، وممكن تكون مختلفة عن الرقم السري للمحفظة.'
              : 'This is the Drive backup password you chose when uploading; it may differ from your wallet PIN.'}</Sub>
            <Field value={driveRestorePassword} onChangeText={setDriveRestorePassword}
              secureTextEntry autoCapitalize="none" autoCorrect={false} maxLength={128}
              placeholder={t.backupPassword} />
            <GhostButton label={t.cloudBackupRestore}
              disabled={busy || driveRestorePassword.length < 6}
              onPress={() => run(async () => {
                await app.cloudBackupRestore(driveRestorePassword);
                setDriveRestorePassword('');
                setBackupMsg(t.success);
              })} />
          </>)}
          {driveSearched && !driveFoundAddress && (
            <GhostButton
              label={app.lang === 'ar' ? 'جرّب حساب Google آخر' : 'Try another Google account'}
              disabled={busy}
              onPress={() => run(async () => {
                const found = await app.cloudBackupFind();
                setDriveFoundAddress(found);
                setDriveSearched(true);
                setBackupMsg(found ? null : t.cloudBackupNone);
              })} />
          )}
          {driveSearched && (
            <GhostButton label={t.back} disabled={busy}
              onPress={() => {
                setDriveSearched(false); setDriveFoundAddress(null);
                setDriveRestorePassword('');
              }} />
          )}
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
          <Title>{t.walletPasswordTitle}</Title>
          {hasPassword === false && !!app.address && (<>
            <Sub>{t.walletPasswordNote}</Sub>
            <Field value={walletPassword} onChangeText={setWalletPasswordInput}
              secureTextEntry autoCapitalize="none" autoCorrect={false} maxLength={128}
              placeholder={t.walletPasswordLabel} />
            <Field value={walletPassword2} onChangeText={setWalletPassword2}
              secureTextEntry autoCapitalize="none" autoCorrect={false} maxLength={128}
              placeholder={t.walletPasswordConfirm} />
            {!!walletPassword && walletPasswordError(walletPassword) && (
              <ErrorText text={walletPasswordError(walletPassword) === 'WALLET_PASSWORD_TOO_WEAK'
                ? t.walletPasswordWeak : t.walletPasswordShort} />)}
            {!!walletPassword2 && normalizePasswordText(walletPassword) !== normalizePasswordText(walletPassword2) && (
              <ErrorText text={t.walletPasswordMismatch} />)}
            <GoldButton label={t.walletPasswordSet} busy={busy}
              disabled={!!walletPasswordError(walletPassword)
                || normalizePasswordText(walletPassword) !== normalizePasswordText(walletPassword2)}
              onPress={() => run(async () => {
                if (!(await biometricGate(t.walletPasswordTitle))) {
                  throw new Error('WALLET_PASSWORD_WRONG');
                }
                await setWalletPassword(app.address!, walletPassword);
                setHasPassword(true);
                setWalletPassword2('');
                setBackupMsg(t.walletPasswordSaved);
              })} />
          </>)}
          {hasPassword && (<>
            <Sub>{t.walletPasswordEnter}</Sub>
            <Field value={walletPassword} onChangeText={setWalletPasswordInput}
              secureTextEntry autoCapitalize="none" autoCorrect={false} maxLength={128}
              placeholder={t.walletPasswordLabel} />
          </>)}
          <GhostButton label={seed ? t.hide : t.viewSeed}
            disabled={!app.meta || (!!hasPassword && !walletPassword)} onPress={() => {
            if (seed) return setSeed(null);
            Alert.alert(t.viewSeed, t.privateKeyWarn, [
              { text: t.cancel, style: 'cancel' },
              { text: t.privateKeyConfirm, style: 'destructive', onPress: () => run(async () => {
                if (!(await biometricGate(t.viewSeed))) throw new Error(t.authRequired);
                setSeed(await app.revealSecret(walletPassword));
                setWalletPasswordInput('');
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
          <GhostButton label={privKey ? t.hide : t.exportPrivateKey}
            disabled={!app.meta || (!!hasPassword && !walletPassword)} onPress={() => {
            if (privKey) return setPrivKey(null);
            Alert.alert(t.exportPrivateKey, t.privateKeyWarn, [
              { text: t.cancel, style: 'cancel' },
              { text: t.privateKeyConfirm, style: 'destructive', onPress: () => run(async () => {
                if (!(await biometricGate(t.exportPrivateKey))) throw new Error(t.authRequired);
                setPrivKey(await app.revealPrivateKey(walletPassword));
                setWalletPasswordInput('');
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
        </Card>

        <Card>
          <Title>{t.about}</Title>
          <Sub>LuminaSouls DEX · LS AI X / LuminaSouls · v1.0.0</Sub>
          <Sub>{t.disclaimer}</Sub>
        </Card>
      </ScrollView>
    </Screen>
  );
}
