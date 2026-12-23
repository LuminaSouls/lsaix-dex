import React, { useState } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, Text, View } from 'react-native';
import { useApp } from '../state/AppContext';
import { ErrorText, Field, LanguagePicker, Screen, localizeError } from '../components/ui';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { PENDING_REF_KEY } from '../components/Referral';
import { TermsCheckbox } from '../components/Legal';
import { colors, glow, radius } from '../theme';

const logoImg = require('../../assets/logo.webp');

/**
 * Google-only sign-in. One screen, one button: after Google succeeds a
 * wallet is created automatically for that account (see AppContext /
 * provisionGoogleWallet) and the app opens — no الرمز السري, no seed, no import.
 */
export default function Onboarding() {
  const app = useApp(); const { t } = app;
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [refCode, setRefCode] = useState('');
  const preparing = !!app.googleProfile && !app.unlocked;
  const signIn = async () => {
    setBusy(true); setErr(null);
    try {
      if (!app.googleConfigured) throw new Error(t.googleSetupNeeded);
      await app.googleSignIn();
    } catch (e) {
      setErr(localizeError(t, e instanceof Error ? e.message : String(e)));
    } finally { setBusy(false); }
  };
  return (
    <Screen>
      <ScrollView contentContainerStyle={{
        flexGrow: 1, justifyContent: 'center', gap: 18,
        paddingHorizontal: 22, paddingVertical: 28, width: '100%', maxWidth: 560, alignSelf: 'center',
      }}>
        <View style={{ alignItems: 'center', gap: 8 }}>
          <Image source={logoImg} accessibilityLabel="LuminaSouls DEX"
            style={{ width: 96, height: 96, borderRadius: 48, borderWidth: 2, borderColor: colors.gold }} />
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
              Sepolia Testnet
            </Text>
          </View>
        </View>
        <View style={{
          backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1,
          borderRadius: radius + 6, padding: 22, gap: 14, width: '100%', maxWidth: '100%', minWidth: 0, ...glow,
        }}>
          <Text style={{ color: colors.text, fontSize: 21, lineHeight: 27, fontWeight: '800', textAlign: 'center', flexShrink: 1 }}>
            {t.loginTitle}
          </Text>
          <Text style={{ color: colors.muted, fontSize: 14, lineHeight: 21, textAlign: 'center', flexShrink: 1 }}>
            {t.loginNote}
          </Text>
          <ErrorText text={err ?? (app.error ? localizeError(t, app.error) : null)} />
          {preparing ? (
            <View style={{ alignItems: 'center', gap: 10, paddingVertical: 8 }}>
              {!!app.googleProfile?.picture && (
                <Image source={{ uri: app.googleProfile.picture }}
                  style={{ width: 52, height: 52, borderRadius: 26, borderWidth: 2, borderColor: colors.gold }} />
              )}
              <Text style={{ color: colors.text, fontWeight: '700', textAlign: 'center', flexShrink: 1, maxWidth: '100%' }}>
                {app.googleProfile?.name} · {app.googleProfile?.email}
              </Text>
              <ActivityIndicator color={colors.gold} />
              <Text style={{ color: colors.muted, textAlign: 'center', flexShrink: 1 }}>{t.googlePreparingWallet}</Text>
            </View>
          ) : (<>
            <Field value={refCode} maxLength={80} autoCapitalize="characters" autoCorrect={false}
              placeholder={app.lang === 'ar' ? 'رمز دعوة صديق (اختياري)' : 'Friend invite code (optional)'}
              onChangeText={(v) => { const c = v.toUpperCase(); setRefCode(c); void AsyncStorage.setItem(PENDING_REF_KEY, c); }} />
            <TermsCheckbox agreed={agreed} setAgreed={setAgreed} />
            <Pressable
              onPress={() => void signIn()}
              disabled={busy || !agreed}
              style={({ pressed }) => ({
                backgroundColor: colors.gold, borderRadius: 16,
                paddingVertical: 16, paddingHorizontal: 20,
                flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12, width: '100%', maxWidth: '100%', minWidth: 0,
                opacity: busy || !agreed ? 0.45 : pressed ? 0.85 : 1, ...glow,
              })}>
              <View style={{
                width: 28, height: 28, flexShrink: 0, borderRadius: 14, backgroundColor: '#fff',
                alignItems: 'center', justifyContent: 'center',
              }}>
                <Text style={{ color: '#4285F4', fontSize: 17, fontWeight: '900' }}>G</Text>
              </View>
              <Text style={{ color: colors.goldText, fontSize: 17, lineHeight: 23, fontWeight: '900', flexShrink: 1, minWidth: 0, textAlign: 'center' }}>
                {busy ? '…' : t.googleSignIn}
              </Text>
            </Pressable>
          </>)}
          {!app.googleConfigured && (
            <Text style={{ color: colors.warn, fontSize: 13, lineHeight: 19, textAlign: 'center' }}>
              {t.googleSetupNeeded}
            </Text>
          )}
          <Text style={{ color: colors.muted, fontSize: 12, lineHeight: 18, textAlign: 'center' }}>
            {t.googleProfileOnly}
          </Text>
        </View>
        <View style={{ alignItems: 'center' }}><LanguagePicker /></View>
      </ScrollView>
    </Screen>
  );
}
