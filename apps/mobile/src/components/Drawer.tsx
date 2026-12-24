import React, { useEffect, useRef, useState } from 'react';
import {
  Alert, Animated, Dimensions, Image, Modal, Pressable, ScrollView, Text, View,
} from 'react-native';
import { useApp } from '../state/AppContext';
import { colors } from '../theme';
import { shortAddr } from '../utils/format';
import { LanguagePicker, NavIcon, TestnetBadge, type NavIconName } from './ui';
import type { InfoSection } from '../content/info';
import { BADGE_ART } from './badgeArt';
import { uidForAddress } from '../wallet/uid';

const logoImg = require('../../assets/logo.webp');

export type DrawerNavigate = (name: string, params?: object) => void;

interface DrawerItem {
  key: string; icon: NavIconName; label: string; route: string;
  action: () => void; danger?: boolean;
}

/** Three-line hamburger glyph drawn with views (not an emoji). */
export function HamburgerIcon() {
  return (
    <View style={{ gap: 5, alignItems: 'center', justifyContent: 'center' }}>
      {[0, 1, 2].map((i) => (
        <View key={i} style={{ width: 22, height: 2.5, borderRadius: 2, backgroundColor: colors.gold }} />
      ))}
    </View>
  );
}

/** Global header shown above every main screen. Physical LTR row so the
 *  hamburger always sits on the RIGHT, in Arabic (RTL) and English alike. */
export function GlobalHeader({ onMenu }: { onMenu: () => void }) {
  const app = useApp(); const { t } = app;
  return (
    <View style={{
      direction: 'ltr', flexDirection: 'row', alignItems: 'center', gap: 10,
      paddingHorizontal: 16, paddingVertical: 10,
      backgroundColor: colors.bg2, borderBottomColor: 'rgba(245,196,81,0.22)', borderBottomWidth: 1,
    }}>
      <Image source={logoImg} accessibilityLabel="LuminaSouls DEX"
        style={{ width: 38, height: 38, flexShrink: 0, borderRadius: 19, borderColor: colors.gold2, borderWidth: 1 }} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ color: colors.text, fontWeight: '900', fontSize: 16 }} numberOfLines={1}>
          LuminaSouls <Text style={{ color: colors.gold }}>DEX</Text>
        </Text>
        <Text style={{ color: colors.muted, fontSize: 11, fontWeight: '700' }} numberOfLines={1}>
          Robinhood Chain Testnet
        </Text>
      </View>
      {app.address ? (
        <View style={{
          borderRadius: 999, borderWidth: 1, borderColor: colors.borderSoft,
          paddingVertical: 6, paddingHorizontal: 11, backgroundColor: colors.card, flexShrink: 1, maxWidth: '40%',
        }}>
          <Text style={{ color: colors.text, fontSize: 12.5, fontWeight: '800' }}>{shortAddr(app.address)}</Text>
        </View>
      ) : null}
      <Pressable onPress={onMenu} accessibilityRole="button" accessibilityLabel={t.openMenu}
        style={({ pressed }) => ({
          width: 44, height: 44, flexShrink: 0, borderRadius: 14, alignItems: 'center', justifyContent: 'center',
          backgroundColor: colors.card, borderColor: colors.goldDark, borderWidth: 1,
          opacity: pressed ? 0.8 : 1,
        })}>
        <HamburgerIcon />
      </Pressable>
    </View>
  );
}

/** Right-side drawer (slides from the physical right in every language).
 *  The whole drawer layout is pinned to the Arabic arrangement — panel,
 *  rows and text alignment never flip with the language; only the text
 *  itself changes. Closes on item tap, backdrop tap, and Android back
 *  (Modal onRequestClose). Admin item follows the existing gating: the
 *  unlocked owner wallet only (app.adminUnlocked) — never weakened here. */
export function Drawer({ open, onClose, navigate, currentRoute, lastKey, onSelect }: {
  open: boolean;
  onClose: () => void;
  navigate: DrawerNavigate;
  currentRoute: string;
  lastKey: string | null;
  onSelect: (key: string) => void;
}) {
  const app = useApp(); const { t } = app;
  const width = Math.min(320, Dimensions.get('window').width * 0.85);
  const [mounted, setMounted] = useState(false);
  const slide = useRef(new Animated.Value(width)).current;
  const fade = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (open) {
      setMounted(true);
      slide.setValue(width); fade.setValue(0);
      Animated.parallel([
        Animated.timing(slide, { toValue: 0, duration: 240, useNativeDriver: true }),
        Animated.timing(fade, { toValue: 1, duration: 240, useNativeDriver: true }),
      ]).start();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const close = (after?: () => void) => {
    Animated.parallel([
      Animated.timing(slide, { toValue: width, duration: 200, useNativeDriver: true }),
      Animated.timing(fade, { toValue: 0, duration: 200, useNativeDriver: true }),
    ]).start(() => { setMounted(false); onClose(); after?.(); });
  };
  const go = (key: string, name: string, params?: object) => {
    onSelect(key);
    navigate(name, params);
    close();
  };
  const tabSection = (key: string, tab: string, section: string) =>
    go(key, tab, { section, nonce: Date.now() });
  const info = (key: string, section: InfoSection) =>
    go(key, 'More', { screen: 'Info', params: { section, nonce: Date.now() } });

  const main: DrawerItem[] = [
    { key: 'home', icon: 'home', label: t.home, route: 'Home', action: () => go('home', 'Home') },
    { key: 'trade', icon: 'swap', label: t.trade, route: 'Trade', action: () => go('trade', 'Trade') },
    { key: 'pools', icon: 'pools', label: t.pools, route: 'Pools', action: () => go('pools', 'Pools') },
    { key: 'stake', icon: 'stake', label: t.stake, route: 'Stake', action: () => go('stake', 'Stake') },
    { key: 'launch', icon: 'launch', label: t.launch, route: 'Launch', action: () => go('launch', 'Launch') },
    { key: 'futures', icon: 'futures', label: t.futures, route: 'Futures', action: () => go('futures', 'Futures') },
    { key: 'rewards', icon: 'rewards', label: t.rewards, route: 'Rewards', action: () => go('rewards', 'Rewards') },
    { key: 'referral', icon: 'referral', label: app.t.inviteFriend, route: 'Referral', action: () => go('referral', 'More', { screen: 'Referral' }) },
    { key: 'badges', icon: 'badges', label: t.badges, route: 'Rewards', action: () => tabSection('badges', 'Rewards', 'badges') },
    { key: 'leaderboard', icon: 'leaderboard', label: t.leaderboard, route: 'Rewards', action: () => tabSection('leaderboard', 'Rewards', 'leaderboard') },
    { key: 'promo', icon: 'promo', label: t.promoTitle, route: 'Rewards', action: () => tabSection('promo', 'Rewards', 'promo') },
    { key: 'wallet', icon: 'wallet', label: t.wallet, route: 'Wallet', action: () => go('wallet', 'Wallet') },
    { key: 'portfolio', icon: 'portfolio', label: t.portfolio, route: 'Wallet', action: () => tabSection('portfolio', 'Wallet', 'portfolio') },
    { key: 'history', icon: 'history', label: t.history, route: 'Wallet', action: () => tabSection('history', 'Wallet', 'history') },
    { key: 'faucet', icon: 'faucet', label: t.faucet, route: 'Wallet', action: () => tabSection('faucet', 'Wallet', 'faucet') },
  ];
  const infoItems: DrawerItem[] = [
    { key: 'nftmint', icon: 'nftmint', label: app.t.nftMint, route: 'NftMint', action: () => go('nftmint', 'More', { screen: 'NftMint' }) },
    { key: 'about', icon: 'about', label: t.aboutUs, route: 'About', action: () => go('about', 'More', { screen: 'About' }) },
    { key: 'howto', icon: 'howto', label: t.howToUse, route: 'Info', action: () => info('howto', 'howto') },
    { key: 'links', icon: 'links', label: t.projectLinks, route: 'Info', action: () => info('links', 'links') },
    { key: 'transparency', icon: 'transparency', label: t.transparencyFees, route: 'Info', action: () => info('transparency', 'transparency') },
    { key: 'security', icon: 'security', label: t.securityAudit, route: 'Info', action: () => info('security', 'security') },
  ];
  const account: DrawerItem[] = [
    { key: 'settings', icon: 'settings', label: t.settings, route: 'Settings', action: () => go('settings', 'More', { screen: 'Settings' }) },
    { key: 'kyc', icon: 'security', label: app.lang === 'ar' ? 'التحقق من الهوية (KYC)' : 'Identity Verification (KYC)', route: 'Settings',
      action: () => go('kyc', 'More', { screen: 'Settings', params: { section: 'kyc', nonce: Date.now() } }) },
    ...(app.adminUnlocked
      ? [{ key: 'admin', icon: 'admin', label: t.adminTitle, route: 'Admin', action: () => go('admin', 'More', { screen: 'Admin' }) } as DrawerItem]
      : []),
    { key: 'help', icon: 'help', label: t.helpSupport, route: 'Info', action: () => info('help', 'help') },
    {
      key: 'signout', icon: 'signout', label: t.signOutLock, route: '', danger: true,
      action: () => close(() => {
        Alert.alert(t.signOutLock, app.lang === 'ar'
          ? 'تسجيل الخروج يحذف المحفظة من هذا الجهاز تلقائيًا: النسخة المشفرة وكلمة سرها وبياناتها. نسخة Google Drive (إن وجدت) تبقى على Drive كما هي ولا تُمس. العودة بعبارة الاسترداد أو المفتاح الخاص أو نسخة Drive — تأكد أنك حافظ عبارة الاسترداد قبل الخروج.'
          : 'Signing out automatically deletes the wallet from this device: the encrypted copy, its password and its data. Your Google Drive backup (if any) stays on Drive untouched. Return with your recovery phrase, private key, or the Drive backup — make sure you have saved the recovery phrase before leaving.', [
          { text: t.cancel, style: 'cancel' },
          { text: t.confirm, onPress: () => { void app.signOut().catch(() => undefined); } },
        ]);
      }),
    },
  ];
  const groups: [string, DrawerItem[]][] = [
    [t.drawerMain, main], [t.drawerInfo, infoItems], [t.drawerAccount, account],
  ];
  const primaryForRoute: Record<string, string> = {
    Home: 'home', Trade: 'trade', Pools: 'pools', Stake: 'stake', Launch: 'launch', Futures: 'futures',
    Rewards: 'rewards', Wallet: 'wallet', About: 'about', Settings: 'settings', Admin: 'admin',
  };
  const isActive = (item: DrawerItem): boolean => {
    if (lastKey && item.key === lastKey && item.route === currentRoute) return true;
    return primaryForRoute[currentRoute] === item.key
      && !(lastKey && item.route === currentRoute && lastKey !== item.key);
  };

  // Profile comes from the local per-wallet profile only (no Google
  // account): saved badge/uploaded avatar, else the wallet address.
  const savedAvatar = app.userProfile.avatarImage || '';
  const badgeKey = savedAvatar.match(/badge-images\/([a-z0-9-]+)\.webp/i)?.[1]
    || (savedAvatar.includes('badges/first-day') ? 'first-day' : null);
  const avatarCandidates: (number | { uri: string })[] = [];
  if (badgeKey && BADGE_ART[badgeKey]) avatarCandidates.push(BADGE_ART[badgeKey]);
  else if (savedAvatar) avatarCandidates.push({ uri: savedAvatar });
  const [avatarIdx, setAvatarIdx] = useState(0);
  useEffect(() => { setAvatarIdx(0); }, [app.userProfile.avatarImage]);
  const avatarSource = avatarCandidates[avatarIdx];
  const profileName = app.userProfile.displayName
    || (app.address ? shortAddr(app.address) : t.guestProfile);
  const profileSub = app.address
    ? `${t.walletConnected} · ${shortAddr(app.address)}` : t.guest;

  if (!mounted && !open) return null;
  return (
    <Modal visible={mounted || open} transparent animationType="none"
      onRequestClose={() => close()} statusBarTranslucent>
      <Animated.View style={{
        position: 'absolute', top: 0, bottom: 0, left: 0, right: 0,
        backgroundColor: 'rgba(10,4,24,0.72)', opacity: fade,
      }}>
        <Pressable style={{ flex: 1 }} accessibilityLabel={t.closeMenu} onPress={() => close()} />
      </Animated.View>
      <Animated.View style={{
        position: 'absolute', top: 0, bottom: 0, right: 0, width,
        backgroundColor: colors.bg2, borderLeftColor: colors.goldDark, borderLeftWidth: 1,
        transform: [{ translateX: slide }],
        shadowColor: '#000', shadowOpacity: 0.5, shadowRadius: 18,
        shadowOffset: { width: -4, height: 0 }, elevation: 16,
      }}>
        <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 44, gap: 6, paddingBottom: 32 }}>
          <View style={{
            flexDirection: 'row-reverse', alignItems: 'center', gap: 12,
          }}>
            {avatarSource ? (
              <Image source={avatarSource} onError={() => setAvatarIdx((i) => i + 1)} resizeMode="cover"
                style={{ width: 52, height: 52, borderRadius: 26, borderWidth: 2, borderColor: colors.gold, backgroundColor: '#160b2e' }} />
            ) : (
              <View style={{
                width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center',
                backgroundColor: colors.card2, borderColor: colors.gold, borderWidth: 1,
              }}>
                <Text style={{ color: colors.gold, fontSize: 24, fontWeight: '900' }}>✦</Text>
              </View>
            )}
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={{
                color: colors.text, fontWeight: '800', fontSize: 16,
                textAlign: 'right',
              }} numberOfLines={1}>{profileName}</Text>
              <Text style={{
                color: colors.muted, fontSize: 12, textAlign: 'right',
              }} numberOfLines={1}>{profileSub}</Text>
              {!!app.address && !!uidForAddress(app.address) && (
                <Text selectable style={{
                  color: colors.text, fontSize: 13, fontWeight: '800',
                  textAlign: 'right', writingDirection: 'ltr',
                }} numberOfLines={1}>UID: {uidForAddress(app.address)}</Text>
              )}
            </View>
            <Pressable onPress={() => close()} accessibilityRole="button" accessibilityLabel={t.closeMenu}
              style={{
                width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center',
                backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1,
              }}>
              <Text style={{ color: colors.gold, fontSize: 17, fontWeight: '800' }}>✕</Text>
            </Pressable>
          </View>
          <View style={{ marginVertical: 8 }}><TestnetBadge compact /></View>
          <View style={{ alignItems: 'flex-start' }}><LanguagePicker /></View>
          {groups.map(([title, items]) => (
            <View key={title} style={{ gap: 2 }}>
              <Text style={{
                color: '#E6DBFF', fontSize: 12, fontWeight: '800', marginTop: 10, marginBottom: 4,
                textAlign: 'right',
              }}>{title}</Text>
              {items.map((item) => {
                const active = isActive(item);
                return (
                  <Pressable key={item.key} onPress={item.action}
                    accessibilityRole="button" accessibilityState={{ selected: active }}
                    style={({ pressed }) => ({
                      flexDirection: 'row-reverse', alignItems: 'center', gap: 12,
                      paddingVertical: 11, paddingHorizontal: 12, borderRadius: 12,
                      backgroundColor: active ? 'rgba(245,196,81,0.16)' : 'transparent',
                      borderColor: active ? colors.goldDark : 'transparent', borderWidth: 1,
                      opacity: pressed ? 0.75 : 1,
                    })}>
                    <View style={{ width: 26, flexShrink: 0, alignItems: 'center', justifyContent: 'center' }}>
                      <NavIcon name={item.icon} size={22}
                        color={item.danger ? colors.danger : colors.gold} />
                    </View>
                    <Text style={{
                      flex: 1, minWidth: 0, fontSize: 15, lineHeight: 21, fontWeight: active ? '800' : '600',
                      color: item.danger ? colors.danger : active ? colors.gold : colors.text,
                      textAlign: 'right',
                    }}>{item.label}</Text>
                    {active && <Text style={{ color: colors.gold, fontWeight: '900' }}>●</Text>}
                  </Pressable>
                );
              })}
            </View>
          ))}
        </ScrollView>
      </Animated.View>
    </Modal>
  );
}
