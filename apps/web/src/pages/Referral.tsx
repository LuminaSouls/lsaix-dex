import { useApp } from '../state/AppContext';
import { DemoBadge, TestnetBadge } from '../components/ui';
import { ReferralCard } from '../components/Referral';

/** Standalone Invite-a-friend page (#/referral): invite link + code,
 *  copy/share, register a code, and my referrals — reachable from the
 *  drawer and Home, not buried inside Rewards only. */
export function ReferralPage() {
  const { lang } = useApp();
  const ar = lang === 'ar';
  return (
    <>
      <div className="page-head">
        <div className="row wrap">
          <h1 style={{ margin: 0 }}>🎁 {ar ? 'دعوة صديق' : 'Invite a friend'}</h1>
          <TestnetBadge /><DemoBadge />
        </div>
        <p>
          {ar
            ? 'شارك رابط الدعوة أو رمزك مع أصدقائك: تحصل على نقاط ويحصلون على نقاط بعد اعتماد الإدارة، وتظهر جميع إحالاتك هنا.'
            : 'Share your invite link or code with friends: you earn points and they earn points after admin approval, and all your referrals show here.'}
        </p>
      </div>
      <ReferralCard showBadges />
    </>
  );
}
