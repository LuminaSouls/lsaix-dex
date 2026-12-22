import React, { useMemo, useState } from 'react';
import { Alert, Linking, ScrollView, Text, View } from 'react-native';
import { isAddress, type Address } from 'viem';
import { useApp } from '../state/AppContext';
import { Card, DemoBanner, ErrorText, Field, GhostButton, GoldButton, PromoBanner, Row, Screen, Sub, TestnetBadge, Title, localizeError, s } from '../components/ui';
import { colors } from '../theme';
import { newMnemonic, saveWallet, accountFromSecret, importBackup, pinPolicyError, deleteWallet, type SecretKind } from '../wallet/storage';
import { biometricGate } from '../wallet/biometric';
import { walletConnectProjectId } from '../config/contracts';

type Step = 'home' | 'pin' | 'seed' | 'confirm' | 'importSeed' | 'importKey' | 'external' | 'restore' | 'unlock';
export default function Onboarding() {
  const app = useApp(); const { t } = app;
  const [step, setStep] = useState<Step>(app.meta ? 'unlock' : 'home');
  const [pin, setPin] = useState(''); const [pin2, setPin2] = useState('');
  const [secret, setSecret] = useState(''); const [kind, setKind] = useState<SecretKind>('mnemonic');
  const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const [picks, setPicks] = useState<Record<number, string>>({});
  const [isNew, setIsNew] = useState(false);
  const [extAddr, setExtAddr] = useState(''); const [backup, setBackup] = useState('');
  const words = useMemo(() => secret.trim().split(/\s+/).filter(Boolean), [secret]);
  const challenge = useMemo(() => [1, 5, 9].filter((i) => i < words.length), [words.length]);
  const optionsFor = (idx: number) => {
    const correct = words[idx]!;
    const others = words.filter((w, i) => i !== idx && w !== correct).slice(0, 2);
    return [correct, ...others].sort();
  };
  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setErr(null);
    try { await fn(); } catch (e) { setErr(localizeError(t, e instanceof Error ? e.message : String(e))); } finally { setBusy(false); }
  };
  const finishSave = () => run(async () => {
    const meta = await saveWallet(kind, secret, pin);
    app.adoptWallet(meta, accountFromSecret(kind, secret), kind);
    setSecret(''); setPin(''); setPin2('');
  });
  const header = (
    <>
      <Text style={{ color: colors.gold, fontSize: 44, textAlign: 'center' }}>♛</Text>
      <Text style={{ color: colors.text, fontSize: 28, fontWeight: '900', textAlign: 'center' }}>{t.app}</Text>
      <Text style={{ color: colors.muted, textAlign: 'center' }}>{t.tagline}</Text>
      <PromoBanner height={150} />
      <TestnetBadge />
      <DemoBanner />
    </>
  );
  const pinFields = (confirm: boolean) => (
    <>
      <Field value={pin} onChangeText={setPin} placeholder={t.enterPin} keyboardType="number-pad" secureTextEntry maxLength={12} />
      {confirm && <Field value={pin2} onChangeText={setPin2} placeholder={t.confirmPin} keyboardType="number-pad" secureTextEntry maxLength={12} />}
    </>
  );
  return (
    <Screen>
      <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 32 }}>
        {header}
        <ErrorText text={err} />
        {step === 'home' && (
          <Card>
            <Title>{t.loginTitle}</Title>
            <Sub>{t.loginNote}</Sub>
            {app.googleProfile ? (
              <>
                <Sub>✓ {t.googleSignedInAs}: {app.googleProfile.name} ({app.googleProfile.email})</Sub>
                <Sub>{t.googleNoWalletYet}</Sub>
              </>
            ) : (
              <>
                <GoldButton busy={busy} label={`G  ${t.googleSignIn}`} onPress={() => run(async () => {
                  if (!app.googleConfigured) throw new Error(t.googleSetupNeeded);
                  await app.googleSignIn();
                })} />
                <Sub>{t.googleProfileOnly}</Sub>
                {!app.googleConfigured && <Sub>{t.googleSetupNeeded}</Sub>}
              </>
            )}
            <GoldButton label={t.createWallet} onPress={() => { setKind('mnemonic'); setIsNew(true); setSecret(newMnemonic()); setStep('pin'); }} />
            <GhostButton label={t.importSeed} onPress={() => { setKind('mnemonic'); setIsNew(false); setSecret(''); setStep('importSeed'); }} />
            <GhostButton label={t.importKey} onPress={() => { setKind('privateKey'); setIsNew(false); setSecret(''); setStep('importKey'); }} />
            <GhostButton label={t.importBackup} onPress={() => setStep('restore')} />
            <GhostButton label={t.connectExternal} onPress={() => setStep('external')} />
            <GhostButton label={t.exploreDemo} onPress={app.enterGuest} />
            <Sub>{t.disclaimer}</Sub>
          </Card>
        )}
        {step === 'unlock' && (
          <Card>
            <Title>{t.unlock}</Title>
            <Sub>{app.meta?.address}</Sub>
            {pinFields(false)}
            <GoldButton busy={busy} label={t.unlock} onPress={() => run(async () => {
              if (app.biometricEnabled && !(await biometricGate(t.unlock))) throw new Error(t.authRequired);
              await app.unlock(pin); // throttled; PIN_LOCKED/PIN_WIPED surface as-is
              setPin('');
            })} />
            <GhostButton label={t.exploreDemo} onPress={app.enterGuest} />
            <GhostButton label={t.forgotPin} onPress={() => Alert.alert(t.forgotPin, t.resetWalletWarn, [
              { text: t.cancel, style: 'cancel' },
              { text: t.confirm, style: 'destructive', onPress: () => run(async () => {
                await deleteWallet(); await app.removeWallet(); setStep('home');
              }) },
            ])} />
          </Card>
        )}
        {(step === 'importSeed' || step === 'importKey') && (
          <Card>
            <Title>{step === 'importSeed' ? t.importSeed : t.importKey}</Title>
            {step === 'importKey' && <Sub>{t.keyWarn}</Sub>}
            <Field value={secret} onChangeText={setSecret} placeholder={step === 'importSeed' ? t.pasteSeed : t.pasteKey} multiline autoCapitalize="none" autoCorrect={false} maxLength={512} />
            <GoldButton label={t.continue} onPress={() => {
              try { accountFromSecret(kind, secret); setStep('pin'); }
              catch { setErr(step === 'importSeed' ? t.invalidSeed : t.invalidKey); }
            }} />
            <GhostButton label={t.back} onPress={() => setStep('home')} />
          </Card>
        )}
        {step === 'pin' && (
          <Card>
            <Title>{t.setPin}</Title>
            {pinFields(true)}
            <GoldButton label={t.continue} onPress={() => {
              const weak = pinPolicyError(pin);
              if (weak) return setErr(localizeError(t, weak));
              if (pin !== pin2) return setErr(t.pinMismatch);
              setErr(null); if (isNew) setStep('seed'); else void finishSave();
            }} />
            <GhostButton label={t.back} onPress={() => setStep('home')} />
          </Card>
        )}
        {step === 'seed' && (
          <Card>
            <Title>{t.seedTitle}</Title>
            <Sub>{t.seedWarn} {t.seedScreenshotWarn}</Sub>
            {kind === 'mnemonic' ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {words.map((w, i) => (
                  <View key={i} style={{ backgroundColor: colors.bg2, borderColor: colors.border, borderWidth: 1, borderRadius: 10, padding: 8 }}>
                    <Text style={{ color: colors.muted, fontSize: 11 }}>{i + 1}</Text>
                    <Text style={{ color: colors.text, fontWeight: '700' }}>{w}</Text>
                  </View>
                ))}
              </View>
            ) : <Sub>{t.keyWarn}</Sub>}
            <GoldButton label={t.continue} busy={busy} onPress={() => (kind === 'mnemonic' ? setStep('confirm') : void finishSave())} />
          </Card>
        )}
        {step === 'confirm' && (
          <Card>
            <Title>{t.confirmWords}</Title>
            {challenge.map((idx) => (
              <View key={idx} style={{ gap: 6 }}>
                <Text style={s.label}>#{idx + 1}</Text>
                <Row>{optionsFor(idx).map((opt) => (
                  <GhostButton key={opt} label={picks[idx] === opt ? `✓ ${opt}` : opt} onPress={() => setPicks({ ...picks, [idx]: opt })} />
                ))}</Row>
              </View>
            ))}
            <GoldButton label={t.done} busy={busy} disabled={challenge.some((i) => picks[i] !== words[i])} onPress={() => void finishSave()} />
            <GhostButton label={t.back} onPress={() => setStep('seed')} />
          </Card>
        )}
        {step === 'restore' && (
          <Card>
            <Title>{t.importBackup}</Title>
            <Field value={backup} onChangeText={setBackup} placeholder={t.pasteBackup} multiline autoCapitalize="none" maxLength={16384} />
            <Field value={pin} onChangeText={setPin} placeholder={t.backupPin} keyboardType="number-pad" secureTextEntry maxLength={12} />
            <GoldButton label={t.done} busy={busy} onPress={() => run(async () => {
              const meta = await importBackup(backup, pin);
              const { unlockWallet } = await import('../wallet/storage');
              const r = await unlockWallet(pin);
              app.adoptWallet(meta, r.account, r.kind); setBackup(''); setPin('');
            })} />
            <GhostButton label={t.back} onPress={() => setStep('home')} />
          </Card>
        )}
        {step === 'external' && (
          <Card>
            <Title>{t.connectExternal}</Title>
            <Sub>{walletConnectProjectId ? t.wcStub : t.wcStub}</Sub>
            <Sub>{t.okxNote}</Sub>
            <GoldButton label={t.metamask} onPress={() => void Linking.openURL('https://metamask.app.link/').catch(() => Alert.alert(t.error))} />
            <GhostButton label={t.okx} onPress={() => void Linking.openURL('okx://wallet/dapp/url').catch(() => Linking.openURL('https://www.okx.com/web3').catch(() => Alert.alert(t.error)))} />
            <Field value={extAddr} onChangeText={setExtAddr} placeholder={t.externalAddr} autoCapitalize="none" autoCorrect={false} maxLength={42} />
            <Sub>{t.watchOnlyNote}</Sub>
            <GoldButton label={t.save} onPress={() => {
              if (!isAddress(extAddr.trim())) return setErr(t.externalAddr);
              app.setExternal(extAddr.trim() as Address); app.enterGuest();
            }} />
            <GhostButton label={t.back} onPress={() => setStep('home')} />
          </Card>
        )}
      </ScrollView>
    </Screen>
  );
}
