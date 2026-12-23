import React from 'react';
import { ScrollView } from 'react-native';
import { useApp } from '../state/AppContext';
import { DemoBanner, Screen, Sub, TestnetBadge, Title } from '../components/ui';
import { ReferralCard } from '../components/Referral';

/** Standalone Invite-a-friend page: invite link + code, copy/share,
 *  register a code, and my referrals — reachable from the drawer,
 *  Home quick actions and More (not buried inside Rewards only). */
export default function Referral() {
  const app = useApp();
  const ar = app.lang === 'ar';
  return (
    <Screen>
      <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 24 }}>
        <Title>🎁 {ar ? 'دعوة صديق' : 'Invite a friend'}</Title>
        <TestnetBadge compact />
        <DemoBanner />
        <Sub>
          {ar
            ? 'شارك رابط الدعوة أو رمزك مع أصدقائك: تحصل على نقاط ويحصلون على نقاط بعد اعتماد الإدارة، وتظهر جميع إحالاتك هنا.'
            : 'Share your invite link or code with friends: you earn points and they earn points after admin approval, and all your referrals show here.'}
        </Sub>
        <ReferralCard showBadges />
      </ScrollView>
    </Screen>
  );
}
