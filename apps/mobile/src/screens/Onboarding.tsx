import React, { useState } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, Text, View } from 'react-native';
import { useApp } from '../state/AppContext';
import { ErrorText, Field, LanguagePicker, Screen, localizeError } from '../components/ui';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { PENDING_REF_KEY } from '../components/Referral';
import { TermsCheckbox } from '../components/Legal';
import { colors, glow, radius } from '../theme';
import Svg, { Path } from 'react-native-svg';

/** Official multicolor Google "G" mark. */
function GoogleG({ size = 22 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48">
      <Path fill="#FFC107" d="M43.6 20.1H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 8 3l5.7-5.7C34.3 6.1 29.3 4 24 4 13 4 4 13 4 24s9 20 20 20 20-9 20-20c0-1.3-.1-2.6-.4-3.9z" />
      <Path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 8 3l5.7-5.7C34.3 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <Path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <Path fill="#1976D2" d="M43.6 20.1H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C36.9 39.2 44 34 44 24c0-1.3-.1-2.6-.4-3.9z" />
    </Svg>
  );
}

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
                backgroundColor: '#ffffff', borderRadius: 999, minHeight: 56,
                paddingVertical: 16, paddingHorizontal: 20,
                flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12, width: '100%', maxWidth: '100%', minWidth: 0,
                opacity: busy || !agreed ? 0.45 : pressed ? 0.85 : 1, ...glow,
              })}>
<GoogleG />
              <Text style={{ color: '#1f1f1f', fontSize: 16, lineHeight: 22, fontWeight: '700', flexShrink: 1, minWidth: 0, textAlign: 'center' }}>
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
