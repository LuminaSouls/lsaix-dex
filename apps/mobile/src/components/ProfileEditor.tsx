import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Image, Pressable, Text, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { useApp } from '../state/AppContext';
import { Card, Field, GhostButton, GoldButton, Row, Sub, Title, s } from './ui';
import { colors } from '../theme';
import { badgesDeployed } from '../config/contracts';
import { demoBadgeView, fetchBadges, safeBadgeImageUri, type BadgeView } from '../chain/badges';
import { sanitizeText } from '../utils/security';
import { shortAddr } from '../utils/format';
import { badgeArtKey, badgeDisplayName } from '../chain/referral';
import { BADGE_ART, BADGE_ART_DATA } from './badgeArt';
import { useGridLayout } from './useGridLayout';

/** Edit profile: display name + avatar chosen ONLY from soulbound NFT
 *  badges this wallet already owns (locked/unminted are never offered),
 *  or a picture uploaded from the device. Saved locally per account. */
export function ProfileEditor() {
  const app = useApp();
  const ar = app.lang === 'ar';
  const L = {
    title: ar ? 'تعديل الملف الشخصي' : 'Edit profile',
    name: ar ? 'اسم العرض' : 'Display name',
    namePh: ar ? 'أدخل اسم العرض…' : 'Write your name…',
    avatar: ar ? 'صورة الملف الشخصي من شاراتك' : 'Profile picture from your NFT badges',
    hint: ar
      ? 'اختر صورة من الشارات التي قمت بسكها وحصلت عليها فقط، أو حمّل صورة من جهازك. لا يُسمح باستخدام الشارات المقفلة أو غير المسكوكة. تُحفظ البيانات محليًا على جهازك وترتبط بحسابك.'
      : 'Pick a picture only from badges you have minted and own, or upload your own. Locked/unminted badges are not allowed. Saved locally on your device, tied to your account.',
    none: ar ? 'لا توجد لديك شارات بعد. قم بسك شارة من قسم الشارات وستظهر هنا.' : 'No badges yet. Mint one from the Badges section and it will appear here.',
    loading: ar ? 'جارٍ تحميل شاراتك…' : 'Loading your badges…',
    googlePic: ar ? 'صورة جوجل' : 'Google picture',
    upload: ar ? '⬆ حمّل صورة من جهازك' : '⬆ Upload your own picture',
    uploadErr: ar ? 'هذه الصورة كبيرة جدًا أو غير صالحة. يرجى اختيار صورة أخرى.' : 'That image is too large or invalid, try another one.',
    save: ar ? 'حفظ الملف الشخصي' : 'Save profile',
    saved: ar ? 'تم حفظ الملف الشخصي ✅' : 'Profile saved ✅',
    signIn: ar ? 'سجّل الدخول باستخدام جوجل أولًا لتعديل ملفك الشخصي.' : 'Sign in with Google first to edit your profile.',
  };
  const [name, setName] = useState(app.userProfile.displayName);
  const [badgeId, setBadgeId] = useState<number | null>(app.userProfile.avatarBadgeId);
  const [image, setImage] = useState(app.userProfile.avatarImage);
  const [owned, setOwned] = useState<BadgeView[] | null>(null);
  const [busy, setBusy] = useState(false);
  // Website avatar grid: repeat(auto-fill, minmax(min(84px,100%),1fr)), gap 10.
  const grid = useGridLayout({ gap: 10, minItem: 84 });

  useEffect(() => {
    setName(app.userProfile.displayName);
    setBadgeId(app.userProfile.avatarBadgeId);
    setImage(app.userProfile.avatarImage);
  }, [app.userProfile]);

  const load = useCallback(async () => {
    if (app.demoMode) {
      const demo = app.demo;
      setOwned(demo ? demo.badges.list
        .filter((b) => demo.badges.owned.includes(b.id))
        .map((b) => demoBadgeView(b, true, false)) : []);
      return;
    }
    if (!badgesDeployed || !app.address || app.guest) { setOwned([]); return; }
    try {
      const all = await fetchBadges(app.address);
      const seen = new Set<string>();
      setOwned(all.filter((b) => {
        if (!b.owned) return false;
        const k = `${b.name}|${b.conditionType}|${b.threshold}`;
        if (seen.has(k)) return false;
        seen.add(k); return true;
      }));
    } catch { setOwned([]); }
  }, [app.demoMode, app.demo, app.address, app.guest]);
  useEffect(() => { void load(); }, [load]);

  if (!app.googleProfile && (!app.address || app.guest)) {
    return (
      <Card>
        <Title>✦ {L.title}</Title>
        <Sub>{L.signIn}</Sub>
      </Card>
    );
  }
  const preview = image || app.googleProfile?.picture || '';
  const previewName = sanitizeText(name, 40) || app.googleProfile?.name
    || (app.address ? shortAddr(app.address) : '');

  const pickImage = async () => {
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) { Alert.alert(L.uploadErr); return; }
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1],
        quality: 0.5, base64: true,
      });
      const asset = res.canceled ? null : res.assets?.[0];
      if (!asset?.base64) return;
      const mime = asset.mimeType && /^image\/(png|jpeg|webp|gif)$/.test(asset.mimeType)
        ? asset.mimeType : 'image/jpeg';
      const dataUri = `data:${mime};base64,${asset.base64}`;
      if (dataUri.length > 300000) { Alert.alert(L.uploadErr); return; }
      setBadgeId(null); setImage(dataUri);
    } catch { Alert.alert(L.uploadErr); }
  };

  const save = async () => {
    setBusy(true);
    try {
      await app.saveUserProfile({
        displayName: sanitizeText(name, 40),
        avatarBadgeId: badgeId,
        avatarImage: image.startsWith('data:') && image.length <= 300000
          ? image : safeBadgeImageUri(image),
      });
      Alert.alert(L.saved);
    } finally { setBusy(false); }
  };

  const tile = (active: boolean) => ({
    width: grid.itemWidth, alignItems: 'center' as const, gap: 6, padding: 8, borderRadius: 14,
    borderWidth: active ? 2 : 1, borderColor: active ? colors.gold : colors.borderSoft,
    backgroundColor: colors.bg2,
  });

  return (
    <Card>
      <Title>✦ {L.title}</Title>
      <Row>
        {preview ? (
          <Image source={{ uri: preview }} resizeMode="cover"
            style={{ width: 64, height: 64, borderRadius: 32, borderWidth: 2, borderColor: colors.gold }} />
        ) : (
          <View style={{
            width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center',
            backgroundColor: colors.card2, borderColor: colors.gold, borderWidth: 1,
          }}>
            <Text style={{ color: colors.gold, fontSize: 28, fontWeight: '900' }}>✦</Text>
          </View>
        )}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[s.value, { fontSize: 18 }]} numberOfLines={1}>{previewName}</Text>
          {!!app.googleProfile?.email && (
            <Text style={{ color: colors.muted, fontSize: 12 }} numberOfLines={1}>
              {app.googleProfile.email}
            </Text>
          )}
        </View>
      </Row>
      <Text style={s.label}>{L.name}</Text>
      <Field value={name} onChangeText={setName} maxLength={40}
        placeholder={app.googleProfile?.name || L.namePh} />
      <Text style={s.label}>{L.avatar}</Text>
      {owned === null ? (
        <Sub>{L.loading}</Sub>
      ) : owned.length === 0 ? (
        <Sub>{L.none}</Sub>
      ) : (
        <View onLayout={grid.onLayout} style={{ flexDirection: app.rtl ? 'row-reverse' : 'row', flexWrap: 'wrap', gap: 10, alignItems: 'flex-start' }}>
          <Pressable accessibilityRole="button" accessibilityState={{ selected: badgeId === null && !image }}
            onPress={() => { setBadgeId(null); setImage(''); }} style={tile(badgeId === null && !image)}>
            {app.googleProfile?.picture ? (
              <Image source={{ uri: app.googleProfile.picture }} resizeMode="cover"
                style={{ width: 56, height: 56, borderRadius: 28 }} />
            ) : (
              <Text style={{ fontSize: 28, color: colors.gold }}>✦</Text>
            )}
            <Text style={{ color: colors.text, fontSize: 13, fontWeight: '700' }} numberOfLines={1}>
              {L.googlePic}
            </Text>
          </Pressable>
          {owned.map((b) => {
            const artKey = badgeArtKey(b) ?? '';
            const uri = BADGE_ART_DATA[artKey] || safeBadgeImageUri(b.imageURI);
            const active = badgeId === b.id;
            return (
              <Pressable key={b.id} accessibilityRole="button" accessibilityState={{ selected: active }}
                onPress={() => { setBadgeId(b.id); setImage(uri); }} style={tile(active)}>
                {BADGE_ART[artKey] ? (
                  <Image source={BADGE_ART[artKey]} accessibilityLabel={badgeDisplayName(b.name, app.lang)}
                    resizeMode="cover"
                    style={{ width: 56, height: 56, borderRadius: 12, backgroundColor: '#120826' }} />
                ) : uri ? (
                  <Image source={{ uri }} accessibilityLabel={badgeDisplayName(b.name, app.lang)}
                    resizeMode="cover"
                    style={{ width: 56, height: 56, borderRadius: 12, backgroundColor: '#120826' }} />
                ) : (
                  <Text style={{ fontSize: 28, color: colors.gold }}>⬟</Text>
                )}
                <Text style={{ color: colors.text, fontSize: 13, fontWeight: '700' }} numberOfLines={1}>
                  {active ? '✓ ' : ''}{badgeDisplayName(b.name, app.lang)}
                </Text>
              </Pressable>
            );
          })}
        </View>
      )}
      <GhostButton label={L.upload} onPress={() => void pickImage()} />
      <Sub>{L.hint}</Sub>
      <GoldButton label={L.save} busy={busy} onPress={() => void save()} />
    </Card>
  );
}
