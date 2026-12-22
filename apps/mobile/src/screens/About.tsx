import React from 'react';
import { Image, Linking, Pressable, ScrollView, Text, View } from 'react-native';
import { useApp } from '../state/AppContext';
import { Card, DemoBanner, PromoBanner, Row, Screen, Sub, TestnetBadge, Title, s } from '../components/ui';
import { OFFICIAL_LINKS, SUPPORT_EMAIL } from '../config/contracts';
import { colors } from '../theme';

export default function About() {
  const { t } = useApp();
  const open = (url: string) => void Linking.openURL(url).catch(() => undefined);
  const links: [string, string][] = [
    [t.website, OFFICIAL_LINKS.website],
    [t.chatTitle, OFFICIAL_LINKS.lsAiXChat],
    [t.xAccount, OFFICIAL_LINKS.x],
    [t.discord, OFFICIAL_LINKS.discord],
    [t.github, OFFICIAL_LINKS.github],
  ];
  return (
    <Screen>
      <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 24 }}>
        <Title>♛ {t.aboutUs}</Title>
        <PromoBanner height={170} />
        <Image source={require('../../assets/app-preview.jpg')}
          style={{ width: '100%', height: 320, borderRadius: 16 }} resizeMode="cover" />
        <TestnetBadge />
        <DemoBanner />
        <Title>{t.ecosystem}</Title>
        <Card>
          <Row><Text style={{ fontSize: 26 }}>✦</Text><Text style={[s.value, { flex: 1 }]}>{t.nftTitle}</Text>
            <View style={{ backgroundColor: colors.gold, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 }}>
              <Text style={{ color: colors.goldText, fontWeight: '800', fontSize: 12 }}>{t.mintSoon}</Text>
            </View></Row>
          <Sub>{t.nftDesc}</Sub>
          <Pressable onPress={() => open(OFFICIAL_LINKS.website)}><Text style={{ color: colors.gold, fontWeight: '700' }}>{OFFICIAL_LINKS.website} ↗</Text></Pressable>
        </Card>
        <Card>
          <Row><Text style={{ fontSize: 26 }}>💬</Text><Text style={[s.value, { flex: 1 }]}>{t.chatTitle}</Text></Row>
          <Sub>{t.chatDesc}</Sub>
          <Pressable onPress={() => open(OFFICIAL_LINKS.lsAiXChat)}><Text style={{ color: colors.gold, fontWeight: '700' }}>{OFFICIAL_LINKS.lsAiXChat} ↗</Text></Pressable>
        </Card>
        <Card>
          <Row><Text style={{ fontSize: 26 }}>⇅</Text><Text style={[s.value, { flex: 1 }]}>{t.dexTitle}</Text></Row>
          <Sub>{t.dexDesc}</Sub>
          <TestnetBadge compact />
        </Card>
        <Card>
          <Title>{t.officialLinks}</Title>
          {links.map(([label, url]) => (
            <Pressable key={url} onPress={() => open(url)} style={{ paddingVertical: 8, borderBottomColor: colors.border, borderBottomWidth: 1 }}>
              <Row>
                <Text style={s.value}>{label}</Text>
                <Text style={{ color: colors.gold, fontWeight: '700' }}>{t.openLink} ↗</Text>
              </Row>
              <Text style={s.label}>{url}</Text>
            </Pressable>
          ))}
        </Card>
        <Card>
          <Title>🔎 {t.transparency}</Title>
          <Sub>{t.transparencyBody}</Sub>
          <Sub>{t.googlePrivacy}</Sub>
          <Pressable onPress={() => open(`mailto:${SUPPORT_EMAIL}`)}>
            <Text style={{ color: colors.gold, fontWeight: '700' }}>{SUPPORT_EMAIL}</Text>
          </Pressable>
          <Sub>{t.escrowCopy}</Sub>
          <Pressable onPress={() => open('https://github.com/LuminaSouls/lsaix-dex')}>
            <Text style={{ color: colors.gold, fontWeight: '700' }}>{t.transparencyRepo} ↗</Text>
            <Text style={s.label}>https://github.com/LuminaSouls/lsaix-dex</Text>
          </Pressable>
        </Card>
        <Sub>{t.disclaimer}</Sub>
      </ScrollView>
    </Screen>
  );
}
