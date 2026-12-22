import React from 'react';
import { Linking, Pressable, Text } from 'react-native';
import { useApp } from '../state/AppContext';
import { OFFICIAL_LINKS, SUPPORT_EMAIL } from '../config/contracts';
import { Row, s } from './ui';
import { colors } from '../theme';

/** Every official LuminaSouls ecosystem link, in one place.
 *  Used by the drawer, About, More and Info so no surface misses a link. */
export function officialLinkItems(ar: boolean): [string, string][] {
  const L = OFFICIAL_LINKS;
  return [
    [ar ? 'الموقع الرسمي' : 'Official website', L.website],
    [ar ? 'منصة التداول DEX' : 'DEX platform', L.dex],
    ['X — @LuminaSoulsNFT', L.x],
    [ar ? 'إنستجرام — @luminasoulsnft' : 'Instagram — @luminasoulsnft', L.instagram],
    [ar ? 'ديسكورد' : 'Discord', L.discord],
    ['LuminaSouls AI', L.ai],
    [ar ? 'بوت تيليجرام' : 'Telegram bot', L.telegramBot],
    [ar ? 'LS Chat (ويب)' : 'LS Chat (web)', L.lsChat],
    [ar ? 'LS Chat أندرويد (APK)' : 'LS Chat Android (APK)', L.lsChatApk],
    ['LS AI X', L.lsAiXChat],
    ['OpenSea', L.opensea],
    ['GitHub', L.github],
    [`${ar ? 'الدعم' : 'Support'}: ${SUPPORT_EMAIL}`, `mailto:${SUPPORT_EMAIL}`],
    [ar ? 'صفحة الدعم' : 'Support page', L.supportPage],
  ];
}

export function OfficialLinksList({ onOpen }: { onOpen?: () => void }) {
  const app = useApp();
  const items = officialLinkItems(app.lang === 'ar');
  return (
    <>
      {items.map(([label, url]) => (
        <Pressable key={url} accessibilityRole="link" accessibilityLabel={label}
          onPress={() => { onOpen?.(); void Linking.openURL(url).catch(() => undefined); }}
          style={{ paddingVertical: 8, borderBottomColor: colors.border, borderBottomWidth: 1 }}>
          <Row>
            <Text style={[s.value, { flex: 1 }]}>{label}</Text>
            <Text style={{ color: colors.gold, fontWeight: '700' }}>↗</Text>
          </Row>
          <Text style={[s.label, { writingDirection: 'ltr', textAlign: 'left' }]} numberOfLines={1}>
            {url.replace('mailto:', '')}
          </Text>
        </Pressable>
      ))}
    </>
  );
}
