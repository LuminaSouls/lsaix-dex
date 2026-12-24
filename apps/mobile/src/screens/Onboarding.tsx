import React, { useMemo, useState } from 'react';
import { Alert, Image, Pressable, ScrollView, Text, View } from 'react-native';
import { getRandomBytes } from 'expo-crypto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useApp } from '../state/AppContext';
import {
  ErrorText, Field, GhostButton, GoldButton, LanguagePicker, Screen, Sub, Title,
  localizeError,
} from '../components/ui';
import { PENDING_REF_KEY } from '../components/Referral';
import { TermsCheckbox } from '../components/Legal';
import { accountFromSecret, newMnemonic } from '../wallet/storage';
import { isChallengeCorrect, makePhraseChallenge, type PhraseChallenge } from '../wallet/challenge';
import { copySensitive } from '../utils/security';
import { walletPasswordError } from '../wallet/password';
import { normalizePasswordText } from '../wallet/passwordText';
import { shortAddr } from '../utils/format';
import { biometricGate } from '../wallet/biometric';
import { uidForAddress } from '../wallet/uid';
import { colors, glow, radius } from '../theme';

const logoImg = require('../../assets/logo.webp');

type Mode = 'home' | 'create' | 'verify' | 'restorePhrase' | 'restoreKey' | 'restoreDrive';

/** Crypto-backed rng for picking challenge positions / shuffling chips. */
const cryptoRng = (): (() => number) => {
  const bytes = getRandomBytes(64);
  let i = 0;
  return () => {
    const v = ((bytes[i % 64] as number) << 8) | (bytes[(i + 1) % 64] as number);
    i += 2;
    return v / 65536;
  };
};

/**
 * Start screen — NO Google sign-in. Create a new local wallet (phrase
 * shown with warning + copy, then a 3-word shuffled order check that
 * must be correct to finish), recover with a phrase / private key, or
 * optionally restore the encrypted Google Drive backup. A saved wallet
 * reopens from here after lock/exit (and automatically on app open).
 */
export default function Onboarding() {
  const app = useApp(); const { t } = app;
  const [mode, setMode] = useState<Mode>('home');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [refCode, setRefCode] = useState('');
  const [phrase, setPhrase] = useState('');
  const [challenge, setChallenge] = useState<PhraseChallenge | null>(null);
  const [picked, setPicked] = useState<number[]>([]); // chip indexes
  const [verifyErr, setVerifyErr] = useState<string | null>(null);
  const [restoreText, setRestoreText] = useState('');
  const [backupPassword, setBackupPassword] = useState('');
  const [driveFoundAddress, setDriveFoundAddress] = useState<string | null>(null);
  const [driveSearched, setDriveSearched] = useState(false);
  const [copied, setCopied] = useState(false);
  const [walletPassword, setWalletPassword] = useState('');
  const [walletPassword2, setWalletPassword2] = useState('');

  const run = (fn: () => Promise<void>) => {
    setBusy(true); setErr(null);
    fn().catch((e) => setErr(localizeError(t, e instanceof Error ? e.message : String(e))))
      .finally(() => setBusy(false));
  };
  /** Adding/restoring a wallet keeps every other saved wallet,
   *  fully separate — nothing is overwritten, so no warning. */
  const confirmReplace = (_nextAddress: string | null, fn: () => void) => { fn(); };

  const startCreate = () => {
    setWalletPassword(''); setWalletPassword2('');
    setPhrase(newMnemonic());
    setChallenge(null); setPicked([]); setVerifyErr(null); setCopied(false);
    setErr(null); setMode('create');
  };
  const startVerify = () => {
    setChallenge(makePhraseChallenge(phrase, cryptoRng()));
    setPicked([]); setVerifyErr(null); setMode('verify');
  };
  const pickedWords = challenge ? picked.map((i) => challenge.options[i] as string) : [];
  const verifyCorrect = !!challenge && isChallengeCorrect(challenge, pickedWords);
  const tapChip = (idx: number) => {
    if (!challenge || picked.includes(idx) || picked.length >= 3) return;
    const next = [...picked, idx];
    setPicked(next);
    if (next.length === 3) {
      const words = next.map((i) => challenge.options[i] as string);
      setVerifyErr(isChallengeCorrect(challenge, words) ? null : t.verifyWrong);
    }
  };

  const restorePreview = useMemo(() => {
    if (mode !== 'restorePhrase' && mode !== 'restoreKey') return null;
    const text = restoreText.trim();
    if (!text) return null;
    try {
      return accountFromSecret(mode === 'restorePhrase' ? 'mnemonic' : 'privateKey', text).address;
    } catch { return 'invalid'; }
  }, [mode, restoreText]);

  const card = {
    backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1,
    borderRadius: radius + 6, padding: 22, gap: 14, width: '100%' as const,
    maxWidth: '100%' as const, minWidth: 0, ...glow,
  };
  const center = { color: colors.text, fontSize: 21, lineHeight: 27, fontWeight: '800' as const, textAlign: 'center' as const, flexShrink: 1 };
  const note = { color: colors.muted, fontSize: 14, lineHeight: 21, textAlign: 'center' as const, flexShrink: 1 };

  return (
    <Screen>
      <ScrollView contentContainerStyle={{
        flexGrow: 1, justifyContent: 'center', gap: 18,
        paddingHorizontal: 22, paddingVertical: 28, width: '100%', maxWidth: 560, alignSelf: 'center',
      }} keyboardShouldPersistTaps="handled">
        <View style={{ alignItems: 'center', gap: 8 }}>
          <View style={{ borderRadius: 56, padding: 5, borderWidth: 1, borderColor: 'rgba(245,196,81,0.45)', backgroundColor: 'rgba(245,196,81,0.07)', ...glow }}>
            <Image source={logoImg} accessibilityLabel="LuminaSouls DEX"
              style={{ width: 92, height: 92, borderRadius: 46, borderWidth: 2, borderColor: colors.gold }} />
          </View>
          <Text style={{
            color: colors.text, fontSize: 34, lineHeight: 40, fontWeight: '900',
            textAlign: 'center', letterSpacing: 0.3, flexShrink: 1, maxWidth: '100%',
          }}>{t.app}</Text>
          <Text style={{ color: colors.muted, fontSize: 15, lineHeight: 21, textAlign: 'center', flexShrink: 1, maxWidth: '100%' }}>{t.tagline}</Text>
        </View>
        <View style={{ alignItems: 'center' }}>
          <View style={{
            flexDirection: 'row', alignItems: 'center', gap: 8, maxWidth: '100%', flexShrink: 1,
            borderWidth: 1, borderColor: 'rgba(245,196,81,0.55)', borderRadius: 999,
            paddingVertical: 7, paddingHorizontal: 16, backgroundColor: 'rgba(245,196,81,0.08)',
          }}>
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colors.gold }} />
            <Text style={{ color: colors.gold, fontWeight: '800', fontSize: 13, flexShrink: 1, textAlign: 'center' }}>
              Robinhood Chain Testnet
            </Text>
          </View>
        </View>

        <View style={card}>
          <ErrorText text={err ?? (app.error ? localizeError(t, app.error) : null)} />

          {mode === 'home' && (<>
            <Text style={center}>{t.loginTitle}</Text>
            <Text style={note}>{t.loginNote}</Text>
            {!!app.meta && !app.addingWallet && (<>
              <Text style={note}>{t.savedWalletNote}</Text>
              <Text selectable style={{ color: colors.gold, fontSize: 13, lineHeight: 19, textAlign: 'center', flexShrink: 1 }}>
                {app.meta.address}
              </Text>
              <GoldButton label={t.openSavedWallet} busy={busy}
                onPress={() => run(app.unlock)} />
              {app.wallets.length > 1 && app.wallets.map((w) => (
                <GhostButton key={w.address} disabled={busy}
                  label={`${app.lang === 'ar' ? 'فتح محفظة' : 'Open wallet'} ${shortAddr(w.address)}`}
                  onPress={() => run(() => app.switchWallet(w.address))} />
              ))}
            </>)}
            {app.addingWallet && (<>
              <Text style={note}>{app.lang === 'ar'
                ? 'إضافة محفظة جديدة أو استعادتها — محافظك الحالية تبقى محفوظة ومنفصلة تمامًا، وتقدر تبدّل بينها من السهم جنب العنوان فوق.'
                : 'Add or restore a wallet — your current wallets stay saved and fully separate; switch between them from the arrow next to the address at the top.'}</Text>
              <Text style={{ color: colors.warn, fontSize: 13, lineHeight: 19, textAlign: 'center' }}>
                {app.lang === 'ar'
                  ? '⚠️ لا تُدخل عبارة استرداد أو مفتاح محفظة OKX أو MetaMask أو أي محفظة أخرى.'
                  : '⚠️ Do not enter a recovery phrase or key from OKX, MetaMask or any other wallet.'}
              </Text>
            </>)}
            <Text style={{ color: colors.muted, fontSize: 13, fontWeight: '700', flexShrink: 1 }}>
              {t.inviteCodeOptional}
            </Text>
            <Field value={refCode} maxLength={80} autoCapitalize="characters" autoCorrect={false}
              placeholder="LS-XXXXXX"
              onChangeText={(v) => { const c = v.toUpperCase(); setRefCode(c); void AsyncStorage.setItem(PENDING_REF_KEY, c); }} />
            <TermsCheckbox agreed={agreed} setAgreed={setAgreed} />
            <GoldButton label={t.createWallet} disabled={!agreed} onPress={startCreate} />
            <GhostButton label={t.restorePhrase} disabled={!agreed}
              onPress={() => { setRestoreText(''); setErr(null); setMode('restorePhrase'); }} />
            <GhostButton label={t.restoreKey} disabled={!agreed}
              onPress={() => { setRestoreText(''); setErr(null); setMode('restoreKey'); }} />
            <GhostButton label={t.restoreDrive} disabled={!agreed}
              onPress={() => { setBackupPassword(''); setDriveFoundAddress(null); setDriveSearched(false); setErr(null); setMode('restoreDrive'); }} />
            <Text style={{ color: colors.muted, fontSize: 12, lineHeight: 18, textAlign: 'center' }}>
              {t.driveOptionalNote}
            </Text>
            {app.addingWallet && (
              <GhostButton label={t.back} disabled={busy}
                onPress={() => app.cancelAddWallet()} />
            )}
          </>)}

          {mode === 'create' && (<>
            <Text style={center}>{t.seedTitle}</Text>
            <Text style={{ color: colors.warn, fontSize: 14, lineHeight: 21, textAlign: 'center', flexShrink: 1 }}>
              ⚠️ {t.seedWarn} {t.seedScreenshotWarn}
            </Text>
            <View style={{
              flexDirection: app.rtl ? 'row-reverse' : 'row', flexWrap: 'wrap', gap: 8,
              width: '100%', maxWidth: '100%',
            }}>
              {phrase.split(' ').map((w, i) => (
                <View key={`${i}-${w}`} style={{
                  flexBasis: '30%', flexGrow: 1, minWidth: 0,
                  backgroundColor: colors.bg2, borderColor: colors.border, borderWidth: 1,
                  borderRadius: 12, paddingVertical: 10, paddingHorizontal: 8,
                }}>
                  <Text style={{ color: colors.muted, fontSize: 11, textAlign: 'center' }}>{i + 1}</Text>
                  <Text style={{ color: colors.text, fontWeight: '800', fontSize: 15, textAlign: 'center', flexShrink: 1 }}>{w}</Text>
                </View>
              ))}
            </View>
            <GhostButton label={t.copyPhrase} onPress={() => {
              Alert.alert(t.copyPhrase, t.copyPhraseWarn, [
                { text: t.cancel, style: 'cancel' },
                {
                  text: t.copySecret, style: 'destructive',
                  onPress: () => run(async () => {
                    await copySensitive(phrase);
                    setCopied(true);
                  }),
                },
              ]);
            }} />
            {copied && <Sub>{t.phraseCopied}</Sub>}
            <GoldButton label={`${t.wrotePhrase} — ${t.continue}`} onPress={startVerify} />
            <GhostButton label={t.back} onPress={() => setMode('home')} />
          </>)}

          {mode === 'verify' && challenge && (<>
            <Text style={center}>{t.verifyPhraseTitle}</Text>
            <Text style={note}>{t.verifyPhraseNote}</Text>
            <View style={{
              flexDirection: app.rtl ? 'row-reverse' : 'row', gap: 8,
              width: '100%', maxWidth: '100%',
            }}>
              {challenge.positions.map((pos, i) => (
                <View key={pos} style={{
                  position: 'relative', overflow: 'hidden',
                  flex: 1, minWidth: 0, minHeight: 64, borderRadius: 12,
                  borderWidth: 1, borderStyle: 'dashed', borderColor: colors.border,
                  backgroundColor: colors.bg2, alignItems: 'center', justifyContent: 'center',
                  paddingVertical: 8, paddingHorizontal: 4, gap: 2,
                }}>
                  <Text pointerEvents="none" style={{
                    position: 'absolute', top: 0, bottom: 0, left: 0, right: 0,
                    color: colors.gold, opacity: 0.16, fontSize: 46, lineHeight: 64,
                    fontWeight: '900', textAlign: 'center',
                  }}>{pos + 1}</Text>
                  <Text style={{ color: colors.gold, fontSize: 12, fontWeight: '800', textAlign: 'center', flexShrink: 1 }}>
                    {t.word} {pos + 1}
                  </Text>
                  <Text style={{ color: colors.text, fontSize: 15, fontWeight: '800', textAlign: 'center', flexShrink: 1 }}>
                    {pickedWords[i] ?? '···'}
                  </Text>
                </View>
              ))}
            </View>
            <View style={{
              flexDirection: app.rtl ? 'row-reverse' : 'row', flexWrap: 'wrap', gap: 10,
              justifyContent: 'center', width: '100%', maxWidth: '100%',
            }}>
              {challenge.options.map((w, idx) => {
                const order = picked.indexOf(idx);
                return (
                  <Pressable key={`${idx}-${w}`} onPress={() => tapChip(idx)}
                    accessibilityRole="button" accessibilityLabel={w}
                    style={({ pressed }) => ({
                      minWidth: 96, minHeight: 52, borderRadius: 999, paddingHorizontal: 16,
                      alignItems: 'center', justifyContent: 'center',
                      borderWidth: 1.5,
                      borderColor: order >= 0 ? colors.gold : colors.border,
                      backgroundColor: order >= 0 ? 'rgba(245,196,81,0.16)' : colors.bg2,
                      opacity: pressed ? 0.8 : 1,
                    })}>
                    <Text style={{ color: colors.text, fontWeight: '800', fontSize: 16, flexShrink: 1 }}>
                      {w}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <ErrorText text={verifyErr} />
            <Title>{t.walletPasswordTitle}</Title>
            <Sub>{t.walletPasswordNote}</Sub>
            <Sub>{t.walletFingerprintNote}</Sub>
            <Field value={walletPassword} onChangeText={setWalletPassword}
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
            {(() => {
              try {
                const addr = accountFromSecret('mnemonic', phrase).address;
                return (<>
                  <Sub>{t.derivedAddress}: {addr}</Sub>
                  <Sub>{t.walletUidLabel}: {uidForAddress(addr)}</Sub>
                  <Sub>{t.walletUidNote}</Sub>
                </>);
              } catch { return null; }
            })()}
            {picked.length > 0 && !verifyCorrect && (
              <GhostButton label={t.refresh} onPress={() => { setPicked([]); setVerifyErr(null); }} />
            )}
            <GoldButton label={verifyCorrect ? t.verifyDone : t.finishCreate}
              busy={busy}
              disabled={!verifyCorrect || !!walletPasswordError(walletPassword)
                || normalizePasswordText(walletPassword) !== normalizePasswordText(walletPassword2)}
              onPress={() => confirmReplace(
                accountFromSecret('mnemonic', phrase).address,
                () => run(async () => {
                  // Phone fingerprint confirms creation when enrolled
                  // (biometricGate passes through when unavailable).
                  if (!(await biometricGate(t.walletPasswordTitle))) {
                    throw new Error('WALLET_PASSWORD_WRONG');
                  }
                  await app.saveAndOpenWallet('mnemonic', phrase, walletPassword);
                  setWalletPassword(''); setWalletPassword2('');
                }),
              )} />
            <GhostButton label={t.back} onPress={() => setMode('create')} />
          </>)}

          {(mode === 'restorePhrase' || mode === 'restoreKey') && (<>
            <Title>{mode === 'restorePhrase' ? t.restorePhrase : t.restoreKey}</Title>
            <Sub>{mode === 'restorePhrase' ? t.seedWarn : t.keyWarn}</Sub>
            <Text style={{ color: colors.warn, fontSize: 13, lineHeight: 19, textAlign: 'center' }}>
              {app.lang === 'ar'
                ? '⚠️ لا تضع هنا عبارة أو مفتاح محفظة OKX أو MetaMask أو أي محفظة أخرى — محفظة LuminaSouls فقط.'
                : '⚠️ Do not put an OKX, MetaMask or any other wallet phrase/key here — LuminaSouls wallets only.'}
            </Text>
            <Field value={restoreText} onChangeText={setRestoreText} multiline
              autoCapitalize="none" autoCorrect={false} maxLength={512}
              placeholder={mode === 'restorePhrase' ? t.pasteSeed : t.pasteKey}
              style={{ minHeight: 96, textAlignVertical: 'top' }} />
            {restorePreview === 'invalid' && (
              <ErrorText text={mode === 'restorePhrase' ? t.invalidSeed : t.invalidKey} />
            )}
            {!!restorePreview && restorePreview !== 'invalid' && (
              <Sub>{t.derivedAddress}: {restorePreview}</Sub>
            )}
            <GoldButton label={mode === 'restorePhrase' ? t.restorePhrase : t.restoreKey}
              busy={busy} disabled={!restorePreview || restorePreview === 'invalid'}
              onPress={() => confirmReplace(restorePreview, () => run(async () => {
                await app.saveAndOpenWallet(
                  mode === 'restorePhrase' ? 'mnemonic' : 'privateKey', restoreText.trim());
              }))} />
            <GhostButton label={t.back} onPress={() => setMode('home')} />
          </>)}

          {mode === 'restoreDrive' && (<>
            <Title>{t.restoreDrive}</Title>
            <Sub>{t.driveOptionalNote}</Sub>
            <Sub>{t.cloudBackupNote}</Sub>
            {!driveSearched && (
              <GoldButton label={t.driveGoogleFirst} busy={busy}
                onPress={() => run(async () => {
                  const found = await app.cloudBackupFind();
                  setDriveFoundAddress(found);
                  setDriveSearched(true);
                  if (!found) setErr(t.cloudBackupNone);
                })} />
            )}
            {driveSearched && driveFoundAddress && (<>
              <Sub>✓ {t.driveFoundWallet}: {driveFoundAddress}</Sub>
              <Sub>{t.driveEnterRegisteredPassword}</Sub>
              <Sub>{app.lang === 'ar'
                ? 'دي كلمة سر نسخة Drive اللي اخترتها وقت رفع النسخة، وممكن تكون مختلفة عن الرقم السري للمحفظة اللي عملته عند إنشائها.'
                : 'This is the Drive backup password you chose when uploading the backup; it may differ from the wallet PIN you set at creation.'}</Sub>
              <Field value={backupPassword} onChangeText={setBackupPassword}
                secureTextEntry autoCapitalize="none" autoCorrect={false} maxLength={128}
                placeholder={t.backupPassword} />
              <Sub>{t.backupPasswordNote}</Sub>
              <GoldButton label={t.cloudBackupRestore} busy={busy}
                disabled={backupPassword.length < 6}
                onPress={() => confirmReplace(driveFoundAddress, () => run(async () => {
                  await app.cloudBackupRestore(backupPassword);
                }))} />
            </>)}
            {driveSearched && !driveFoundAddress && (
              <GoldButton
                label={app.lang === 'ar' ? 'جرّب حساب Google آخر' : 'Try another Google account'}
                busy={busy}
                onPress={() => run(async () => {
                  const found = await app.cloudBackupFind();
                  setDriveFoundAddress(found);
                  setDriveSearched(true);
                  setErr(found ? null : t.cloudBackupNone);
                })} />
            )}
            {/* One back button only: after a search it resets the
                Drive step (choose another account), before that it
                returns home. Two stacked "back" buttons confused. */}
            <GhostButton label={t.back} disabled={busy}
              onPress={() => {
                if (driveSearched) {
                  setDriveSearched(false); setDriveFoundAddress(null);
                  setBackupPassword(''); setErr(null);
                } else setMode('home');
              }} />
          </>)}
        </View>
        <View style={{ alignItems: 'center' }}><LanguagePicker /></View>
      </ScrollView>
    </Screen>
  );
}
