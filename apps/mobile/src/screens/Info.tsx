import React, { useEffect, useRef } from 'react';
import { Linking, Pressable, ScrollView, Text, View } from 'react-native';
import { useRoute } from '@react-navigation/native';
import { useApp } from '../state/AppContext';
import { Card, DemoBanner, Row, Screen, Sub, TestnetBadge, Title, s } from '../components/ui';
import { OFFICIAL_LINKS, SUPPORT_EMAIL } from '../config/contracts';
import { infoSections, REPO_URL, type InfoSection } from '../content/info';
import { colors } from '../theme';

/** Shared Info screen: How to Use / Project Links & Accounts /
 *  Transparency & Fees / Security & Audit / Help & Support.
 *  Drawer deep-links via route params { section, nonce } and we scroll to it. */
export default function Info() {
  const app = useApp(); const { t, lang } = app;
  const route = useRoute<{ key: string; name: string; params?: { section?: InfoSection; nonce?: number } }>();
  const scrollRef = useRef<{ scrollTo: (o: { y: number; animated?: boolean }) => void } | null>(null);
  const offsets = useRef<Partial<Record<InfoSection, number>>>({});
  const section = route.params?.section;
  const nonce = route.params?.nonce;
  useEffect(() => {
    if (!section) return undefined;
    const id = setTimeout(() => {
      const y = offsets.current[section];
      if (y !== undefined) scrollRef.current?.scrollTo({ y: Math.max(0, y - 8), animated: true });
    }, 350);
    return () => clearTimeout(id);
  }, [section, nonce]);

  const open = (url: string) => void Linking.openURL(url).catch(() => undefined);
  const links: [string, string][] = [
    [t.website, OFFICIAL_LINKS.website],
    [t.chatTitle, OFFICIAL_LINKS.lsAiXChat],
    [t.xAccount, OFFICIAL_LINKS.x],
    [t.discord, OFFICIAL_LINKS.discord],
    [t.github, OFFICIAL_LINKS.github],
    [t.repoLink, REPO_URL],
  ];
  const linkRow = (label: string, url: string) => (
    <Pressable key={url} onPress={() => open(url)}
      style={{ paddingVertical: 8, borderBottomColor: colors.border, borderBottomWidth: 1 }}>
      <Row><Text style={[s.value, { flex: 1 }]}>{label}</Text>
        <Text style={{ color: colors.gold, fontWeight: '700' }}>{t.openLink} ↗</Text></Row>
      <Text style={s.label}>{url}</Text>
    </Pressable>
  );

  return (
    <Screen>
      <ScrollView ref={(r) => { scrollRef.current = r as typeof scrollRef.current; }} contentContainerStyle={{ gap: 12, paddingBottom: 24 }}>
        <Title>✦ {t.info}</Title>
        <TestnetBadge compact />
        <DemoBanner />
        {infoSections(lang).map((sec) => (
          <View key={sec.id} onLayout={(e) => { offsets.current[sec.id] = e.nativeEvent.layout.y; }}>
            <Card style={section === sec.id ? { borderColor: colors.gold } : undefined}>
              <Title>{sec.icon} {sec.title}</Title>
              <Sub>{sec.intro}</Sub>
              {sec.blocks.map((b) => (
                <View key={b.h} style={{ gap: 4 }}>
                  <Text style={[s.value, { color: colors.gold }]}>{b.h}</Text>
                  {b.lines.map((line, i) => <Sub key={i}>• {line}</Sub>)}
                </View>
              ))}
              {sec.id === 'links' && (
                <View>
                  {links.map(([label, url]) => linkRow(label, url))}
                  {linkRow(`${t.supportEmail}: ${SUPPORT_EMAIL}`, `mailto:${SUPPORT_EMAIL}`)}
                  <Text style={[s.value, { color: colors.gold, marginTop: 8 }]}>{t.contractsOnExplorer}</Text>
                  <Sub>{t.contractsAfterDeploy}</Sub>
                  <Pressable onPress={() => open('https://sepolia.etherscan.io')}
                    style={{ paddingVertical: 8 }}>
                    <Text style={{ color: colors.gold, fontWeight: '700' }}>sepolia.etherscan.io ↗</Text>
                  </Pressable>
                </View>
              )}
              {sec.id === 'transparency' && (
                <View>{linkRow(t.transparencyRepo, REPO_URL)}</View>
              )}
              {sec.id === 'help' && (
                <View>
                  {linkRow(`${t.supportEmail}: ${SUPPORT_EMAIL}`, `mailto:${SUPPORT_EMAIL}`)}
                  {linkRow(t.xAccount, OFFICIAL_LINKS.x)}
                  {linkRow(t.discord, OFFICIAL_LINKS.discord)}
                </View>
              )}
            </Card>
          </View>
        ))}
        <Sub>{t.disclaimer}</Sub>
      </ScrollView>
    </Screen>
  );
}
