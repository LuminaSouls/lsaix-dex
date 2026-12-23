import React from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useApp } from '../state/AppContext';
import {
  Card, DemoBanner, GhostButton, MainnetBanner, Row, Screen, Sub, Title, s,
} from '../components/ui';
import { colors } from '../theme';
import { fmt, fmtCompact, shortAddr } from '../utils/format';

/** Home overview (drawer “Home”; hidden from the bottom tab bar).
 *  Quick actions deep-link into the existing tabs/sections. */
export default function Home() {
  const app = useApp(); const { t } = app;
  const nav = useNavigation<{ navigate: (name: string, params?: object) => void }>();
  const go = (tab: string, section?: string) =>
    nav.navigate(tab, section ? { section, nonce: Date.now() } : undefined);
  const points = app.demoMode ? (app.demo?.rewards.points ?? 0) : null;
  const actions: [string, string, () => void][] = [
    ['⇅', t.trade, () => go('Trade')],
    ['✦', t.pools, () => go('Pools')],
    ['♛', t.stake, () => go('Stake')],
    ['↗', t.launch, () => go('Launch')],
    ['★', t.rewards, () => go('Rewards')],
    ['✓', t.checkinTitle, () => go('Rewards', 'checkin')],
    ['♜', t.leaderboard, () => go('Rewards', 'leaderboard')],
    ['⬢', t.wallet, () => go('Wallet')],
    ['⬡', t.faucet, () => go('Wallet', 'faucet')],
    ['♛', app.lang === 'ar' ? 'سك الرموز غير القابلة للاستبدال' : 'NFT Mint', () => nav.navigate('More', { screen: 'NftMint' })],
    ['🎁', app.lang === 'ar' ? 'دعوة صديق' : 'Invite a friend', () => nav.navigate('More', { screen: 'Referral' })],
    ['◎', t.howToUse, () => nav.navigate('More', { screen: 'Info', params: { section: 'howto', nonce: Date.now() } })],
  ];
  return (
    <Screen>
      <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 24 }}>
        <Title>⌂ {t.homeWelcome}</Title>
        <DemoBanner /><MainnetBanner />
        {!!app.platformSettings.announcementVisible && !!app.platformSettings.announcement && (
          <View style={{
            backgroundColor: 'rgba(245,196,81,0.10)', borderColor: 'rgba(245,196,81,0.55)',
            borderWidth: 1, borderRadius: 16, padding: 14,
          }}>
            <Text style={{ color: colors.gold, fontWeight: '700', lineHeight: 21 }}>
              ✦ {app.platformSettings.announcement}
            </Text>
          </View>
        )}
        <Sub>{t.homeNote}</Sub>
        <Card>
          <Row><Text style={s.label}>{t.address}</Text>
            <Text style={s.value}>{app.guest ? t.guest : shortAddr(app.address)}</Text></Row>
          <Row><Text style={s.label}>SOUL</Text>
            <Text style={{ color: colors.gold, fontWeight: '900' }}>
              {fmtCompact(app.balances.SOUL ?? 0n, 18)} SOUL{app.demoMode ? ` (${t.simulated})` : ''}
            </Text></Row>
          <Row><Text style={s.label}>ETH</Text>
            <Text style={s.value}>{fmtCompact(app.balances.ETH ?? 0n, 18)} ETH</Text></Row>
          {points !== null && (
            <Row><Text style={s.label}>{t.myPoints}</Text>
              <Text style={{ color: colors.gold, fontWeight: '900' }}>{points} {t.pts}</Text></Row>
          )}
          <GhostButton label={t.refresh} onPress={() => void app.refresh()} />
        </Card>
        <Title>{t.quickActions}</Title>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          {actions.map(([icon, label, onPress]) => (
            <Pressable key={label} onPress={onPress}
              style={{
                width: '47%', minWidth: 0, flexGrow: 1, backgroundColor: colors.card, borderColor: colors.border,
                borderWidth: 1, borderRadius: 16, padding: 14, gap: 6,
              }}>
              <Text style={{ color: colors.gold, fontSize: 22, fontWeight: '800' }}>{icon}</Text>
              <Text style={[s.value, { flexShrink: 1 }]}>{label}</Text>
            </Pressable>
          ))}
        </View>
        <Card>
          <Title>{t.ecosystem}</Title>
          <Sub>{t.nftDesc}</Sub>
          <Sub>{t.chatDesc}</Sub>
          <GhostButton label={t.aboutUs}
            onPress={() => nav.navigate('More', { screen: 'About' })} />
        </Card>
      </ScrollView>
    </Screen>
  );
}
