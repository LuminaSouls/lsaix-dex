import React from 'react';
import { Linking, Pressable, ScrollView, Text } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useApp } from '../state/AppContext';
import { Card, DemoBanner, Row, Screen, Sub, TestnetBadge, Title, s } from '../components/ui';
import { OFFICIAL_LINKS } from '../config/contracts';
import { colors } from '../theme';

export default function More() {
  const app = useApp(); const { t } = app;
  const nav = useNavigation<{ navigate: (name: string, params?: object) => void }>();
  const item = (glyph: string, label: string, sub: string, onPress: () => void) => (
    <Pressable onPress={onPress} style={{ paddingVertical: 12, borderBottomColor: colors.border, borderBottomWidth: 1 }}>
      <Row><Text style={{ fontSize: 22 }}>{glyph}</Text>
        <Text style={[s.value, { flex: 1 }]}>{label}</Text><Text style={{ color: colors.gold, fontSize: 18 }}>›</Text></Row>
      <Sub>{sub}</Sub>
    </Pressable>
  );
  return (
    <Screen>
      <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 24 }}>
        <Title>✦ {t.more}</Title>
        <TestnetBadge compact />
        <DemoBanner />
        <Card>
          {item('♛', t.aboutUs, t.ecosystem, () => nav.navigate('About'))}
          {item('◎', t.howToUse, t.info, () => nav.navigate('Info', { section: 'howto', nonce: Date.now() }))}
          {item('⬡', t.projectLinks, t.officialLinks, () => nav.navigate('Info', { section: 'links', nonce: Date.now() }))}
          {item('◐', t.transparencyFees, t.transparency, () => nav.navigate('Info', { section: 'transparency', nonce: Date.now() }))}
          {item('⛨', t.securityAudit, t.security, () => nav.navigate('Info', { section: 'security', nonce: Date.now() }))}
          {item('✉', t.helpSupport, t.officialLinks, () => nav.navigate('Info', { section: 'help', nonce: Date.now() }))}
          {item('⚙', t.settings, t.settingsNetworkLangSecurity, () => nav.navigate('Settings'))}
          {(app.adminUnlocked || app.isOwner) && item('🛡', t.adminTitle, app.demoMode ? t.adminDemoNote : t.uniqueUsers, () => nav.navigate('Admin'))}
          {!app.adminUnlocked && item('🔒', t.adminTitle, t.adminLocked, () => nav.navigate('Admin'))}
        </Card>
        <Card>
          <Title>{t.officialLinks}</Title>
          {([
            [t.website, OFFICIAL_LINKS.website], [t.chatTitle, OFFICIAL_LINKS.lsAiXChat],
            [t.xAccount, OFFICIAL_LINKS.x], [t.discord, OFFICIAL_LINKS.discord], [t.github, OFFICIAL_LINKS.github],
          ] as [string, string][]).map(([label, url]) => (
            <Pressable key={url} onPress={() => void Linking.openURL(url)} style={{ paddingVertical: 8, borderBottomColor: colors.border, borderBottomWidth: 1 }}>
              <Row><Text style={s.value}>{label}</Text><Text style={{ color: colors.gold, fontWeight: '700' }}>↗</Text></Row>
              <Text style={s.label}>{url}</Text>
            </Pressable>
          ))}
        </Card>
        <Sub>{t.disclaimer}</Sub>
      </ScrollView>
    </Screen>
  );
}
