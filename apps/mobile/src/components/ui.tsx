import React, { useState } from 'react';
import { ActivityIndicator, Image, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { isAddress, type Address } from 'viem';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { colors, radius, glow } from '../theme';
import { useApp } from '../state/AppContext';
import { tokenBySymbol, tokenDisplayName, SEPOLIA_FAUCETS, type TokenSymbol } from '../config/tokens';
import { fmt, fmtCountdown, fmtDate } from '../utils/format';
import { OFFICIAL_LINKS } from '../config/contracts';
import { Linking } from 'react-native';
import { LANGS, type Dict } from '../i18n';
import Svg, { Circle, Ellipse, Path, Polygon, Rect, Text as SvgText } from 'react-native-svg';

export function Screen({ children }: { children: React.ReactNode }) {
  return <View style={s.screen}>{children}</View>;
}
/** Official Sepolia ETH faucet links (gas money for transactions). */
export function SepoliaFaucetButtons() {
  const { t } = useApp();
  return (
    <View style={{ gap: 8 }}>
      <Sub>⛽ {t.getSepoliaEth}:</Sub>
      {SEPOLIA_FAUCETS.map((f) => (
        <GhostButton key={f.url} label={`${f.name} ↗`} onPress={() => void Linking.openURL(f.url)} />
      ))}
    </View>
  );
}
export function Card({ children, style }: { children: React.ReactNode; style?: object }) {
  return <View style={[s.card, style]}>{children}</View>;
}
export function Title({ children }: { children: React.ReactNode }) {
  const { rtl } = useApp();
  return <Text style={[s.title, { textAlign: rtl ? 'right' : 'left' }]}>{children}</Text>;
}
export function Sub({ children }: { children: React.ReactNode }) {
  const { rtl } = useApp();
  return <Text style={[s.sub, { textAlign: rtl ? 'right' : 'left' }]}>{children}</Text>;
}
export function Row({ children, style }: { children: React.ReactNode; style?: object }) {
  const { rtl } = useApp();
  return <View style={[{ flexDirection: rtl ? 'row-reverse' : 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'nowrap', maxWidth: '100%' }, style]}>{children}</View>;
}
/** Numbers/symbols always render LTR, even inside Arabic RTL text. */
export function Num({ children, style }: { children: React.ReactNode; style?: object }) {
  return <Text style={[{ writingDirection: 'ltr', textAlign: 'left' }, style]}>{children}</Text>;
}
export function GoldButton({ label, onPress, disabled, busy, danger, compact, fill }: { label: string; onPress: () => void; disabled?: boolean; busy?: boolean; danger?: boolean; compact?: boolean; fill?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={disabled || busy} style={({ pressed }) => [s.goldBtn, compact && s.goldBtnCompact, fill && s.btnFill, glow, danger && s.dangerBtn, (disabled || busy) && s.disabled, pressed && { opacity: 0.85 }]}>
      {busy ? <ActivityIndicator color={colors.goldText} /> : <Text numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75} style={[s.goldBtnText, compact && s.goldBtnTextCompact]}>{label}</Text>}
    </Pressable>
  );
}
export function GhostButton({ label, onPress, disabled, grow, compact, fill }: { label: string; onPress: () => void; disabled?: boolean; grow?: boolean; compact?: boolean; fill?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} style={({ pressed }) => [s.ghostBtn, compact && s.ghostBtnCompact, fill && s.btnFill, grow && { flex: 1, minWidth: 0 }, disabled && s.disabled, pressed && { opacity: 0.8 }]}>
      <Text numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75} style={[s.ghostText, compact && s.ghostTextCompact]}>{label}</Text>
    </Pressable>
  );
}
/** Accept/reject pair with identical pixel geometry: both cells flex 1
 *  from a 0 basis with a 10px gap; both buttons fill their cell at
 *  exactly 54px high, 14px radius, 1px border, same padding and type. */
export function ConfirmPair({ rejectLabel, onReject, confirmLabel, onConfirm, busy, disabled, danger }: {
  rejectLabel: string; onReject: () => void;
  confirmLabel: string; onConfirm: () => void;
  busy?: boolean; disabled?: boolean; danger?: boolean;
}) {
  const { rtl } = useApp();
  return (
    <View style={{ flexDirection: rtl ? 'row-reverse' : 'row', gap: 10, alignItems: 'stretch', width: '100%' }}>
      <View style={{ flex: 1, flexBasis: 0, minWidth: 0 }}>
        <GhostButton fill label={rejectLabel} disabled={disabled || busy} onPress={onReject} />
      </View>
      <View style={{ flex: 1, flexBasis: 0, minWidth: 0 }}>
        <GoldButton fill danger={danger} busy={busy} disabled={disabled} label={confirmLabel} onPress={onConfirm} />
      </View>
    </View>
  );
}
/** Official multicolor Google "G" mark. */
export function GoogleG({ size = 22 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48">
      <Path fill="#FFC107" d="M43.6 20.1H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 8 3l5.7-5.7C34.3 6.1 29.3 4 24 4 13 4 4 13 4 24s9 20 20 20 20-9 20-20c0-1.3-.1-2.6-.4-3.9z" />
      <Path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 8 3l5.7-5.7C34.3 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <Path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <Path fill="#1976D2" d="M43.6 20.1H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C36.9 39.2 44 34 44 24c0-1.3-.1-2.6-.4-3.9z" />
    </Svg>
  );
}
export function GoogleButton({ label, onPress, disabled, busy }: {
  label: string; onPress: () => void; disabled?: boolean; busy?: boolean;
}) {
  return (
    <Pressable onPress={onPress} disabled={disabled || busy}
      style={({ pressed }) => ({
        backgroundColor: '#ffffff', borderColor: '#dadce0', borderWidth: 1, borderRadius: 999,
        height: 56, minHeight: 56, paddingHorizontal: 20, width: '100%', maxWidth: '100%', minWidth: 0,
        flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12,
        opacity: disabled || busy ? 0.72 : pressed ? 0.85 : 1,
      })}>
      <GoogleG />
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}
        style={{ color: '#1f1f1f', fontSize: 16, lineHeight: 22, fontWeight: '700', flexShrink: 1, minWidth: 0, textAlign: 'center' }}>
        {busy ? '…' : label}
      </Text>
    </Pressable>
  );
}
export function Field(props: React.ComponentProps<typeof TextInput>) {
  const { rtl, t } = useApp();
  const ltrField = !!props.keyboardType && props.keyboardType !== 'default'
    || props.autoCapitalize === 'none' || props.autoCapitalize === 'characters';
  const fallbackPlaceholder = props.keyboardType === 'decimal-pad' ? '0.0'
    : props.keyboardType === 'number-pad' || props.keyboardType === 'numeric' ? '0'
      : t.enterAmount;
  return <TextInput placeholderTextColor={colors.muted} placeholder={fallbackPlaceholder} {...props}
    style={[s.input, ltrField
      ? { textAlign: 'left', writingDirection: 'ltr' }
      : { textAlign: rtl ? 'right' : 'left' }, props.style]} />;
}
export function DemoBanner() {
  const { t, demoMode } = useApp();
  if (!demoMode) return null;
  return <Text style={{ color: colors.muted, fontSize: 12, textAlign: 'center' }}>✦ {t.demo}</Text>;
}
export function MainnetBanner() {
  const { t, chainId } = useApp();
  if (chainId !== 1) return null;
  return <View style={s.locked}><Text style={s.lockedText}>🔒 {t.mainnetLocked}</Text></View>;
}
/** One slim Sepolia Testnet pill — no banner art, no stacked warning boxes. */
export function TestnetBadge({ compact: _compact }: { compact?: boolean }) {
  return (
    <View style={{ alignItems: 'center', width: '100%', maxWidth: '100%' }}>
      <View style={{
        flexDirection: 'row', alignItems: 'center', gap: 8, maxWidth: '100%', flexShrink: 1,
        borderWidth: 1, borderColor: 'rgba(245,196,81,0.55)', borderRadius: 999,
        paddingVertical: 6, paddingHorizontal: 14, backgroundColor: 'rgba(245,196,81,0.08)',
      }}>
        <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colors.gold }} />
        <Text style={{ color: colors.gold, fontWeight: '800', fontSize: 13, flexShrink: 1, textAlign: 'center' }}>Sepolia Testnet</Text>
      </View>
    </View>
  );
}
export function ErrorText({ text }: { text: string | null }) {
  if (!text) return null;
  return <Text style={s.error}>{text}</Text>;
}
const soulLogoImg = require('../../assets/logo.webp');

/** Real token logos drawn as embedded SVG in official brand colors;
 *  SOUL uses the project logo. Unknown/custom tokens keep a glyph badge. */
export function TokenIcon({ symbol, size = 28 }: { symbol: TokenSymbol; size?: number }) {
  const tok = tokenBySymbol(symbol);
  if (symbol === 'SOUL') {
    return <Image source={soulLogoImg} accessibilityLabel="SOUL"
      style={{ width: size, height: size, borderRadius: size / 2, borderWidth: 1, borderColor: 'rgba(245,196,81,0.65)' }} />;
  }
  const ethDiamond = (bg: string) => (
    <Svg width={size} height={size} viewBox="0 0 32 32">
      <Circle cx="16" cy="16" r="16" fill={bg} />
      <Polygon points="16,4.5 9,16.5 16,20" fill="#E8ECFF" />
      <Polygon points="16,4.5 23,16.5 16,20" fill="#B9C4F5" />
      <Polygon points="9,18.5 16,27.5 16,22" fill="#D6DCFB" />
      <Polygon points="23,18.5 16,27.5 16,22" fill="#8FA2F0" />
    </Svg>
  );
  switch (symbol) {
    case 'ETH': return ethDiamond('#627EEA');
    case 'WETH': return ethDiamond('#E75A97');
    case 'tUSDC': return (
      <Svg width={size} height={size} viewBox="0 0 32 32">
        <Circle cx="16" cy="16" r="16" fill="#2775CA" />
        <Path d="M10.5 8.5a9.5 9.5 0 0 0 0 15" stroke="#fff" strokeWidth="1.8" fill="none" strokeLinecap="round" />
        <Path d="M21.5 8.5a9.5 9.5 0 0 1 0 15" stroke="#fff" strokeWidth="1.8" fill="none" strokeLinecap="round" />
        <SvgText x="16" y="21.5" fontSize="15" fontWeight="800" fill="#fff" textAnchor="middle">$</SvgText>
      </Svg>
    );
    case 'tUSDT': return (
      <Svg width={size} height={size} viewBox="0 0 32 32">
        <Circle cx="16" cy="16" r="16" fill="#26A17B" />
        <Path d="M8.5 8.5h15v3.4h-5.4v3h3.6v2.9h-3.6V25h-3.4v-7.2H11v-2.9h3.7v-3H8.5z" fill="#fff" />
      </Svg>
    );
    case 'tDAI': return (
      <Svg width={size} height={size} viewBox="0 0 32 32">
        <Circle cx="16" cy="16" r="16" fill="#F5AC37" />
        <Polygon points="16,5.5 25.5,16 16,26.5 6.5,16" fill="none" stroke="#fff" strokeWidth="2.2" />
        <Polygon points="16,11 20.8,16 16,21 11.2,16" fill="#fff" />
      </Svg>
    );
    case 'tWBTC': return (
      <Svg width={size} height={size} viewBox="0 0 32 32">
        <Circle cx="16" cy="16" r="16" fill="#F7931A" />
        <SvgText x="16" y="22.5" fontSize="17" fontWeight="900" fill="#fff" textAnchor="middle">₿</SvgText>
      </Svg>
    );
    case 'tLINK': return (
      <Svg width={size} height={size} viewBox="0 0 32 32">
        <Circle cx="16" cy="16" r="16" fill="#2A5ADA" />
        <Polygon points="16,5 25,10.5 25,21.5 16,27 7,21.5 7,10.5" fill="none" stroke="#fff" strokeWidth="2.6" />
      </Svg>
    );
    default: return (
      <View style={{
        width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center',
        backgroundColor: tok.color, borderColor: 'rgba(255,247,230,0.35)', borderWidth: 1,
      }}>
        <Text style={{ color: '#1d0f3d', fontWeight: '900', fontSize: size * 0.52 }}>{tok.glyph}</Text>
      </View>
    );
  }
}
export type NavIconName = 'swap' | 'pools' | 'stake' | 'launch' | 'rewards'
  | 'home' | 'referral' | 'badges' | 'leaderboard' | 'checkin' | 'promo'
  | 'wallet' | 'portfolio' | 'history' | 'faucet' | 'nftmint' | 'about'
  | 'howto' | 'links' | 'transparency' | 'security' | 'settings' | 'admin'
  | 'help' | 'signout' | 'send' | 'receive';
/** Professional SVG icons (bottom nav + drawer share these exact glyphs),
 *  one consistent stroke style — no emoji/unicode symbols. */
export function NavIcon({ name, color, size = 23 }: { name: NavIconName; color: string; size?: number }) {
  const p = { stroke: color, strokeWidth: 1.9, fill: 'none', strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {name === 'swap' && <>
        <Path d="M4 8h12.5M13.5 4.5 17 8l-3.5 3.5" {...p} />
        <Path d="M20 16H7.5M10.5 12.5 7 16l3.5 3.5" {...p} />
      </>}
      {name === 'pools' && <>
        <Path d="M12 3.2c3.4 4.1 5.8 7.4 5.8 10.7a5.8 5.8 0 1 1-11.6 0C6.2 10.6 8.6 7.3 12 3.2z" {...p} />
        <Path d="M9.2 14.2a2.9 2.9 0 0 0 2 3.4" {...p} />
      </>}
      {name === 'stake' && <>
        <Ellipse cx="10.5" cy="5.8" rx="6.5" ry="2.7" {...p} />
        <Path d="M4 5.8v5.4c0 1.5 2.9 2.7 6.5 2.7 1.1 0 2.2-.1 3.1-.3" {...p} />
        <Path d="M4 11.2v5.4c0 1.5 2.9 2.7 6.5 2.7.8 0 1.5-.1 2.2-.2" {...p} />
        <Path d="M15.8 14.6v-1.5a2.4 2.4 0 0 1 4.8 0v1.5" {...p} />
        <Rect x="14.6" y="14.6" width="7.2" height="5.8" rx="1.6" fill={color} />
        <Circle cx="18.2" cy="17.5" r="1" fill={colors.bg2} />
      </>}
      {name === 'launch' && <>
        <Path d="M12 2.8c2.9 1.9 4.4 5.2 4.4 8.7L12 15.9l-4.4-4.4C7.6 8 9.1 4.7 12 2.8z" {...p} />
        <Circle cx="12" cy="8.8" r="1.7" {...p} />
        <Path d="M7.6 11.5 4.4 14.7l3.2.5M16.4 11.5l3.2 3.2-3.2.5" {...p} />
        <Path d="M10.1 17.6c.4 1.6 1 2.9 1.9 4 .9-1.1 1.5-2.4 1.9-4" {...p} />
      </>}
      {name === 'rewards' && (
        <Path d="M12 3.4l2.6 5.3 5.8.8-4.2 4.1 1 5.8L12 16.7l-5.2 2.7 1-5.8L3.6 9.5l5.8-.8z" {...p} />
      )}
      {name === 'home' && <>
        <Path d="M4 11l8-7 8 7" {...p} />
        <Path d="M6.2 9.2V20h11.6V9.2" {...p} />
        <Path d="M10 20v-5h4v5" {...p} />
      </>}
      {name === 'referral' && <>
        <Rect x="4" y="10" width="16" height="3.6" rx="0.8" {...p} />
        <Path d="M5.5 13.6V20h13v-6.4M12 10v10" {...p} />
        <Path d="M12 10c-1.6-3.6-6.2-3.2-6.2-.6 0 2.1 3.4 1.7 6.2.6zM12 10c1.6-3.6 6.2-3.2 6.2-.6 0 2.1-3.4 1.7-6.2.6z" {...p} />
      </>}
      {name === 'badges' && <>
        <Path d="M12 3l7.6 4.4v8.2L12 20l-7.6-4.4V7.4z" {...p} />
        <Path d="M12 8.2l1.2 2.4 2.6.4-1.9 1.8.5 2.6-2.4-1.2-2.4 1.2.5-2.6-1.9-1.8 2.6-.4z" {...p} />
      </>}
      {name === 'leaderboard' && <>
        <Path d="M7 4h10v5.2a5 5 0 0 1-10 0z" {...p} />
        <Path d="M7 5.2H4.2a2.9 2.9 0 0 0 3 3.9M17 5.2h2.8a2.9 2.9 0 0 1-3 3.9" {...p} />
        <Path d="M12 14.2V17M9.8 17h4.4l.6 3.2H9.2zM7.5 20.2h9" {...p} />
      </>}
      {name === 'checkin' && <>
        <Rect x="4" y="5" width="16" height="15" rx="2" {...p} />
        <Path d="M4 10h16M8 3v4M16 3v4M9 15.2l2 2 4-4.2" {...p} />
      </>}
      {name === 'promo' && <>
        <Path d="M4 4h7.2L20 12.8 12.8 20 4 11.2z" {...p} />
        <Circle cx="8.2" cy="8.2" r="1.6" {...p} />
      </>}
      {name === 'wallet' && <>
        <Rect x="3.5" y="6" width="17" height="13" rx="2.5" {...p} />
        <Path d="M14.5 12.4h6v3.8h-6a1.9 1.9 0 0 1 0-3.8z" {...p} />
        <Circle cx="17.2" cy="14.3" r="0.9" fill={color} />
      </>}
      {name === 'portfolio' && <>
        <Circle cx="12" cy="12" r="8.5" {...p} />
        <Path d="M12 3.5V12h8.5M12 12l6 6" {...p} />
      </>}
      {name === 'history' && <>
        <Path d="M4.6 8.2A8.5 8.5 0 1 1 3.6 13" {...p} />
        <Path d="M3.4 3.8v4.4h4.4M12 8v4.2l3 2" {...p} />
      </>}
      {name === 'faucet' && <>
        <Path d="M5 6.8h6M8 6.8V21M5 21h6" {...p} />
        <Path d="M8 11h7a3 3 0 0 1 3 3v1.2" {...p} />
        <Path d="M18 17.6c1.1 1.4 1.7 2.4 1.7 3.3a1.7 1.7 0 1 1-3.4 0c0-.9.6-1.9 1.7-3.3z" {...p} />
      </>}
      {name === 'nftmint' && <>
        <Rect x="4" y="5" width="16" height="14" rx="2" {...p} />
        <Circle cx="9" cy="10" r="1.6" {...p} />
        <Path d="M4 17.2l5-5 3.4 3.4L15.8 12l4.2 4.2" {...p} />
      </>}
      {name === 'about' && <>
        <Circle cx="12" cy="12" r="8.8" {...p} />
        <Path d="M12 11v5" {...p} />
        <Circle cx="12" cy="7.8" r="1" fill={color} />
      </>}
      {name === 'howto' && <>
        <Path d="M12 6.2C10 4.7 7.5 4.2 4 4.2v13.6c3.5 0 6 .5 8 2 2-1.5 4.5-2 8-2V4.2c-3.5 0-6 .5-8 2z" {...p} />
        <Path d="M12 6.2v13.6" {...p} />
      </>}
      {name === 'links' && <>
        <Path d="M10 14a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7" {...p} />
        <Path d="M14 10a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" {...p} />
      </>}
      {name === 'transparency' && <>
        <Path d="M2.6 12S6 5.6 12 5.6 21.4 12 21.4 12 18 18.4 12 18.4 2.6 12 2.6 12z" {...p} />
        <Circle cx="12" cy="12" r="3" {...p} />
      </>}
      {name === 'security' && <>
        <Path d="M12 3l7 2.6v5.9c0 4.5-3 7.6-7 9.5-4-1.9-7-5-7-9.5V5.6z" {...p} />
        <Path d="M9.2 12l2 2 3.8-4" {...p} />
      </>}
      {name === 'settings' && <>
        <Circle cx="12" cy="12" r="6.4" {...p} />
        <Circle cx="12" cy="12" r="2.8" {...p} />
        <Path d="M12 2.6v3M12 18.4v3M2.6 12h3M18.4 12h3M5.4 5.4l2.1 2.1M16.5 16.5l2.1 2.1M18.6 5.4l-2.1 2.1M7.5 16.5l-2.1 2.1" {...p} />
      </>}
      {name === 'admin' && <>
        <Path d="M5.5 21V4" {...p} />
        <Path d="M5.5 5h11L14 8.6l2.5 3.6h-11" {...p} />
      </>}
      {name === 'help' && <>
        <Rect x="3.5" y="5.5" width="17" height="13" rx="2" {...p} />
        <Path d="M4.2 7.2L12 13l7.8-5.8" {...p} />
      </>}
      {name === 'signout' && <>
        <Path d="M12 3v8" {...p} />
        <Path d="M6.4 6.4a8 8 0 1 0 11.2 0" {...p} />
      </>}
      {name === 'send' && <>
        <Path d="M12 15.5v-11M7.6 8.6 12 4.2l4.4 4.4" {...p} />
        <Path d="M4.6 15.8v2.8a1.8 1.8 0 0 0 1.8 1.8h11.2a1.8 1.8 0 0 0 1.8-1.8v-2.8" {...p} />
      </>}
      {name === 'receive' && <>
        <Path d="M12 4.5v11M7.6 11.4 12 15.8l4.4-4.4" {...p} />
        <Path d="M4.6 15.8v2.8a1.8 1.8 0 0 0 1.8 1.8h11.2a1.8 1.8 0 0 0 1.8-1.8v-2.8" {...p} />
      </>}
    </Svg>
  );
}
export function TokenBadge({ symbol }: { symbol: TokenSymbol }) {
  return (
    <View style={s.badge}>
      <TokenIcon symbol={symbol} size={24} />
      <Text style={s.badgeText}>{symbol}</Text>
    </View>
  );
}
/** Language picker: pill button opening a sheet with all 12 languages in
 *  their native names. Selection persists via AppContext.setLang. */
export function LanguagePicker({ compact }: { compact?: boolean }) {
  const app = useApp(); const { t } = app;
  const [open, setOpen] = useState(false);
  const current = LANGS.find((l) => l.id === app.lang) ?? LANGS[0]!;
  return (
    <>
      <Pressable onPress={() => setOpen(true)} accessibilityRole="button" accessibilityLabel={t.language}
        style={({ pressed }) => [s.langPill, pressed && { opacity: 0.8 }]}>
        <Text style={{ color: colors.gold, fontSize: 15 }}>🌐</Text>
        <Text style={{ color: colors.text, fontWeight: '800', fontSize: 14 }}>{current.label}</Text>
        <Text style={{ color: colors.gold, fontSize: 14 }}>▾</Text>
      </Pressable>
      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <Pressable style={s.overlay} onPress={() => setOpen(false)}>
          <Pressable style={s.sheet} onPress={() => undefined}>
            <Title>{t.language}</Title>
            <ScrollView style={{ maxHeight: 460 }}>
              {LANGS.map((l) => {
                const active = app.lang === l.id;
                return (
                  <Pressable key={l.id} onPress={() => { app.setLang(l.id); setOpen(false); }}
                    accessibilityRole="button" accessibilityState={{ selected: active }}
                    style={({ pressed }) => [s.langRow, active && s.langRowActive, pressed && { opacity: 0.8 }]}>
                    <Text style={{ flex: 1, color: active ? colors.gold : colors.text, fontSize: 16, fontWeight: active ? '900' : '600' }}>{l.label}</Text>
                    {active && <Text style={{ color: colors.gold, fontWeight: '900', fontSize: 16 }}>✓</Text>}
                  </Pressable>
                );
              })}
            </ScrollView>
            {!compact && <GhostButton label={t.cancel} onPress={() => setOpen(false)} />}
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}
export function TokenPicker({ value, onChange, exclude }: { value: TokenSymbol; onChange: (s: TokenSymbol) => void; exclude?: TokenSymbol }) {
  const app = useApp(); const { t, balances } = app;
  const [open, setOpen] = useState(false);
  const [importAddr, setImportAddr] = useState(''); const [importErr, setImportErr] = useState<string | null>(null); const [importing, setImporting] = useState(false);
  const [query, setQuery] = useState(''); const [favs, setFavs] = useState<string[]>([]);
  React.useEffect(() => { AsyncStorage.getItem('lsaix.favTokens.v1').then((r) => { if (r) setFavs(JSON.parse(r) as string[]); }).catch(() => undefined); }, []);
  const toggleFav = (sym: string) => {
    const next = favs.includes(sym) ? favs.filter((x) => x !== sym) : [...favs, sym];
    setFavs(next); void AsyncStorage.setItem('lsaix.favTokens.v1', JSON.stringify(next));
  };
  const visibleTokens = app.tokens
    .filter((tok) => tok.symbol !== exclude)
    .filter((tok) => !query || tok.symbol.toLowerCase().includes(query.toLowerCase()) || tok.name.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => Number(favs.includes(b.symbol)) - Number(favs.includes(a.symbol)));
  return (
    <>
      <Pressable onPress={() => setOpen(true)} style={s.picker}><TokenBadge symbol={value} /><Text style={s.chev}>▾</Text></Pressable>
      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <Pressable style={s.overlay} onPress={() => setOpen(false)}>
          <Pressable style={s.sheet} onPress={() => undefined}>
            <Title>{t.selectToken}</Title>
            <Field value={query} onChangeText={setQuery} placeholder={t.searchToken} autoCapitalize="none" autoCorrect={false} />
            <ScrollView style={{ maxHeight: 380 }} keyboardShouldPersistTaps="handled">
            {visibleTokens.length === 0 && <Sub>{t.noTokensFound}</Sub>}
            {visibleTokens.map((tok) => (
              <Pressable key={tok.symbol} style={s.tokenRow} onPress={() => { onChange(tok.symbol); setOpen(false); }}>
                <TokenBadge symbol={tok.symbol} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.tokenName} numberOfLines={1}>{tokenDisplayName(tok, app.lang)}{tok.custom ? ` · ${t.customToken}` : ` · ${t.testToken}`}</Text>
                  <Text style={s.sub}>{t.balance}: {fmt(balances[tok.symbol] ?? 0n, tok.decimals, 4)}</Text>
                </View>
                <Pressable onPress={() => toggleFav(tok.symbol)} style={{ padding: 10, minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ color: favs.includes(tok.symbol) ? colors.gold : colors.muted, fontSize: 18 }}>{favs.includes(tok.symbol) ? '★' : '☆'}</Text>
                </Pressable>
                {tok.custom && (
                  <Pressable onPress={() => void app.removeCustomToken(tok.symbol)} style={{ padding: 10, minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
                    <Text style={{ color: colors.danger, fontWeight: '800', fontSize: 18 }}>✕</Text>
                  </Pressable>
                )}
              </Pressable>
            ))}
            </ScrollView>
            <Title>{t.importToken}</Title>
            <Field value={importAddr} onChangeText={setImportAddr} placeholder={t.importTokenAddr} autoCapitalize="none" autoCorrect={false} />
            <ErrorText text={importErr} />
            <GoldButton label={t.importBtn} busy={importing} disabled={!isAddress(importAddr.trim())} onPress={() => {
              setImporting(true); setImportErr(null);
              app.importCustomToken(importAddr.trim() as Address)
                .then((tok) => { onChange(tok.symbol); setImportAddr(''); setOpen(false); })
                .catch((e) => setImportErr(localizeError(t, e instanceof Error ? e.message : String(e))))
                .finally(() => setImporting(false));
            }} />
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}
export const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg, padding: 16, gap: 14, width: '100%', maxWidth: 760, alignSelf: 'center' },
  card: { width: '100%', maxWidth: '100%', minWidth: 0, backgroundColor: colors.card, borderColor: 'rgba(155,107,255,0.38)', borderWidth: 1, borderRadius: 24, padding: 16, gap: 12, shadowColor: '#050210', shadowOpacity: 0.5, shadowRadius: 18, shadowOffset: { width: 0, height: 8 }, elevation: 6 },
  title: { flexShrink: 1, minWidth: 0, lineHeight: 28, color: colors.text, fontSize: 22, fontWeight: '900', letterSpacing: 0.2 },
  sub: { color: colors.muted, fontSize: 13, lineHeight: 20, flexShrink: 1 },
  goldBtn: { backgroundColor: colors.gold, borderColor: 'transparent', borderWidth: 1, borderRadius: 999, paddingVertical: 0, paddingHorizontal: 20, alignItems: 'center', justifyContent: 'center', height: 54, minHeight: 54, maxHeight: 54, maxWidth: '100%', flexShrink: 1 },
  dangerBtn: { backgroundColor: colors.danger },
  goldBtnText: { color: colors.goldText, fontWeight: '800', fontSize: 15, lineHeight: 19, letterSpacing: 0.2, textAlign: 'center', flexShrink: 1, minWidth: 0 },
  // Web `.btn.sm.primary`: min-height 44, padding 4/12, 13px, pill radius.
  goldBtnCompact: { height: 44, minHeight: 44, maxHeight: 44, paddingVertical: 0, paddingHorizontal: 12, borderRadius: 999 },
  goldBtnTextCompact: { fontSize: 13, lineHeight: 18, fontWeight: '700' },
  ghostBtn: { borderColor: 'rgba(245,196,81,0.65)', borderWidth: 1, borderRadius: 999, paddingVertical: 0, paddingHorizontal: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg2, height: 54, minHeight: 54, maxHeight: 54, maxWidth: '100%', flexShrink: 1 },
  ghostBtnCompact: { height: 44, minHeight: 44, maxHeight: 44, paddingHorizontal: 12 },
  btnFill: { width: '100%', height: 54, minHeight: 54, maxHeight: 54, borderRadius: 14, paddingHorizontal: 12, flexShrink: 0 },
  ghostText: { color: colors.gold, fontWeight: '800', fontSize: 15, lineHeight: 19, textAlign: 'center', flexShrink: 1, minWidth: 0 },
  ghostTextCompact: { fontSize: 13, lineHeight: 18, fontWeight: '700' },
  disabled: { opacity: 0.72 },
  input: { maxWidth: '100%', minWidth: 0, backgroundColor: colors.bg2, borderColor: 'rgba(155,107,255,0.45)', borderWidth: 1, borderRadius: 16, color: colors.text, paddingVertical: 14, paddingHorizontal: 16, fontSize: 15, minHeight: 52 },
  demo: { backgroundColor: '#3a2a08', borderColor: colors.goldDark, borderWidth: 1, borderRadius: 12, padding: 10, gap: 2 },
  demoTitle: { color: colors.gold, fontWeight: '800' },
  demoText: { color: colors.warn, fontSize: 12, lineHeight: 17 },
  locked: { backgroundColor: '#3d1030', borderColor: colors.danger, borderWidth: 1, borderRadius: 12, padding: 10 },
  lockedText: { color: '#ffb3c8', fontSize: 13, lineHeight: 19 },
  error: { color: colors.danger, fontSize: 13, lineHeight: 18 },
  badge: { flexDirection: 'row', gap: 7, alignItems: 'center', maxWidth: '100%', flexShrink: 1, borderWidth: 1, borderColor: 'rgba(155,107,255,0.4)', borderRadius: 999, paddingVertical: 4, paddingStart: 4, paddingEnd: 12, backgroundColor: colors.card2 },
  badgeText: { color: colors.text, fontWeight: '800', flexShrink: 1, minWidth: 0 },
  picker: { flexDirection: 'row', alignItems: 'center', gap: 2, maxWidth: '100%', flexShrink: 1, minWidth: 0 },
  langPill: { flexDirection: 'row', alignItems: 'center', gap: 7, maxWidth: '100%', flexShrink: 1, borderWidth: 1, borderColor: 'rgba(245,196,81,0.55)', borderRadius: 999, paddingVertical: 8, paddingHorizontal: 14, backgroundColor: colors.card2, minHeight: 40 },
  langRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 13, paddingHorizontal: 14, borderRadius: 14, borderWidth: 1, borderColor: 'transparent' },
  langRowActive: { backgroundColor: 'rgba(245,196,81,0.14)', borderColor: colors.goldDark },
  chev: { color: colors.gold, fontSize: 18 },
  overlay: { flex: 1, backgroundColor: 'rgba(10,4,24,0.7)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: colors.bg2, borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 20, gap: 10, maxHeight: '92%', borderColor: colors.border, borderWidth: 1, width: '100%', maxWidth: 520, alignSelf: 'center' },
  tokenRow: { flexDirection: 'row', alignItems: 'center', gap: 12, maxWidth: '100%', minWidth: 0, paddingVertical: 10, borderBottomColor: colors.border, borderBottomWidth: StyleSheet.hairlineWidth },
  tokenName: { color: colors.text, fontWeight: '700', flexShrink: 1 },
  testnet: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#2a1a05', borderColor: colors.gold, borderWidth: 1, borderRadius: 12, padding: 8 },
  testnetText: { color: colors.gold, fontWeight: '800', fontSize: 12, lineHeight: 17, flex: 1 },
  label: { color: colors.muted, fontSize: 13, lineHeight: 18, flexShrink: 1, minWidth: 0 },
  value: { color: colors.text, fontSize: 15, lineHeight: 21, fontWeight: '700', flexShrink: 1, minWidth: 0 },
  bigAmount: { color: colors.text, fontSize: 26, lineHeight: 32, fontWeight: '800', flexShrink: 1, minWidth: 0 },
});

/** Map internal error codes / contract errors to a message in the selected
 *  UI language. Raw RPC/viem payloads are NEVER shown to the user. */
export function localizeError(t: Dict, msg: string): string {
  if (msg.startsWith('PIN_LOCKED:')) return `${t.pinLocked} ${msg.split(':')[1]} ${t.seconds}`;
  const has = (...needles: string[]) => needles.some((n) => msg.includes(n));
  if (has('TransferFromFailed', '0x7939f424', 'ERC20InsufficientAllowance', 'ERC20InsufficientBalance', 'TRANSFER_FROM_FAILED')) return t.transferFromFailed;
  if (has('ApproveFailed', 'ALLOWANCE_FAILED')) return t.allowanceFailed;
  if (has('InsufficientSoulForFee', 'NEED_SOUL_FEE')) return t.needSoulFee;
  if (has('InsufficientFaucetBalance', 'FAUCET_EMPTY')) return t.faucetEmpty;
  if (has('CooldownActive', 'COOLDOWN')) return t.faucetWait;
  if (has('InsufficientAAmount', 'InsufficientBAmount', '0x8dc525d1', '0xef71d091')) return t.liquidityRatio;
  if (has('InsufficientLiquidity', 'LIQUIDITY_TOO_LOW')) return t.liquidityTooLow;
  if (has('InsufficientOutputAmount', 'SLIPPAGE', 'Expired', 'ExcessiveInputAmount')) return t.swapBalanceChanged;
  if (has('NO_ROUTE', 'PairNotFound', 'SoulFeePairMissing')) return t.noRoute;
  if (has('OWNER_ONLY', 'OwnableUnauthorizedAccount', 'ADMIN_ONLY')) return t.ownerOnly;
  if (has('MAINNET_LOCKED')) return t.mainnetLocked;
  const map: Record<string, string> = {
    WRONG_PIN: t.wrongPin, PIN_WIPED: t.pinWiped, PIN_TOO_SHORT: t.pinTooShort,
    PIN_TOO_WEAK: t.pinTooWeak, CODE_INVALID_ATTEMPT: t.codeInvalidAttempt,
    CODE_INVALID: t.codeInvalid, CODE_INACTIVE: t.codeInactive, CODE_EXPIRED: t.codeExpired,
    CODE_FULL: t.codeFull, CODE_ALREADY: t.codeAlready, FAUCET_ABUSE: t.faucetAbuse,
    NO_SEPOLIA_ETH: t.needSepoliaEth, BANNED: t.bannedTitle, Banned: t.bannedTitle,
    INVALID_AMOUNT: t.invalidAmount, INVALID_LOGO_URL: t.invalidLogo,
    REFERRAL_INVALID: t.referralInvalid, REFERRAL_SELF: t.referralSelf,
    REFERRAL_ALREADY: t.referralAlready,
  };
  if (map[msg]) return map[msg];
  if (/user rejected|denied|rejected the request/i.test(msg)) return t.txRejected;
  if (/insufficient funds|exceeds balance|INSUFFICIENT/i.test(msg)) return t.insufficient;
  if (/network|fetch|timeout|RPC|HTTP request failed/i.test(msg)) return t.networkError;
  return t.error;
}
export function WarnedBanner() {
  const app = useApp(); const { t } = app;
  if (!app.modRecord || app.modRecord.status !== 1 || app.warnDismissed) return null;
  return (
    <View style={[s.locked, { margin: 12, marginBottom: 0 }]}>
      <Text style={s.lockedText}>⚠ {t.warnedTitle}: {app.modRecord.lastReason || t.warnedBody}</Text>
      <Text style={s.lockedText}>{t.warnedBody} ({t.modWarnings}: {app.modRecord.warningCount})</Text>
      <Pressable onPress={app.dismissWarning} style={{ paddingVertical: 6 }}>
        <Text style={{ color: colors.gold, fontWeight: '800' }}>{t.dismiss}</Text>
      </Pressable>
    </View>
  );
}
const escrowStatusKey = (st: number) =>
  st === 1 ? 'escrowStatusAppeal' : st === 2 ? 'escrowStatusReturned'
    : st === 3 ? 'escrowStatusRejected' : st === 4 ? 'escrowStatusReleased' : 'escrowStatusSeized';
/** Full banned screen: reason/date, حساب الاحتجاز case + appeal form, appeal links.
 *  Platform use is blocked except this screen (appeal + official links). */
export function BannedScreen() {
  const app = useApp(); const { t } = app;
  const rec = app.modRecord;
  const c = app.escrowCase;
  const [text, setText] = useState(''); const [evidence, setEvidence] = useState('');
  const [contact, setContact] = useState(''); const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  if (!rec || rec.status !== 2) return null;
  const soul = c ? (typeof c.soul === 'bigint' ? c.soul : BigInt(c.soul)) : 0n;
  const eth = c ? (typeof c.eth === 'bigint' ? c.eth : BigInt(c.eth)) : 0n;
  return (
    <Screen>
      <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 32 }}>
        <Title>⛔ {t.bannedTitle}</Title>
        <TestnetBadge compact />
        <Card>
          <Sub>{t.bannedBody}</Sub>
          <Row><Text style={s.label}>{t.bannedReason}</Text><Text style={s.value}>{rec.lastReason || '—'}</Text></Row>
          <Row><Text style={s.label}>{t.bannedDate}</Text><Text style={s.value}>{fmtDate(rec.updatedAt)}</Text></Row>
          <Sub>{t.bannedLiquidityNote}</Sub>
        </Card>
        {c && (
          <Card>
            <Title>{t.escrowTitle} · {t.caseId} #{c.id}</Title>
            <Sub>{t.escrowCopy}</Sub>
            <Row><Text style={s.label}>{t.escrowSeized}</Text>
              <Text style={s.value}>{c.points} {t.escrowPoints} · {fmt(soul, 18, 4)} {t.escrowSoul} · {fmt(eth, 18, 4)} {t.escrowEth}</Text></Row>
            <Row><Text style={s.label}>{t.modStatus}</Text><Text style={s.value}>{t[escrowStatusKey(c.status)]}</Text></Row>
            <Row><Text style={s.label}>{t.escrowDeadline}</Text>
              <Text style={s.value}>{fmtDate(c.appealDeadline)} ({t.timeLeft}: {fmtCountdown(c.appealDeadline - Date.now())})</Text></Row>
            <Row><Text style={s.label}>{t.escrowGrace}</Text><Text style={s.value}>{fmtDate(c.graceEndsAt)}</Text></Row>
          </Card>
        )}
        {c && c.status === 0 && (
          <Card>
            <Title>{t.appealTitle}</Title>
            <Field value={text} onChangeText={setText} placeholder={t.appealExplain} multiline maxLength={2000} />
            <Field value={evidence} onChangeText={setEvidence} placeholder={t.appealEvidence}
              autoCapitalize="none" autoCorrect={false} maxLength={512} />
            <Field value={contact} onChangeText={setContact} placeholder={t.appealContact}
              autoCapitalize="none" maxLength={120} />
            <ErrorText text={msg} />
            {!confirming ? (
              <GoldButton label={t.appealSubmit} disabled={!text.trim()}
                onPress={() => setConfirming(true)} />
            ) : (
              <View style={{ gap: 8 }}>
                <Title>{t.appealTitle}</Title>
                <Row><Text style={s.label}>{t.txFrom}</Text><Text style={s.value}>{app.address ?? '—'}</Text></Row>
                <Row><Text style={s.label}>{t.caseId}</Text><Text style={s.value}>#{c.id}</Text></Row>
                <Row><Text style={s.label}>{t.faucetEstFee}</Text>
                  <Text style={s.value}>{app.demoMode ? '~0.0003 Sepolia ETH' : t.gasPaidInEth}</Text></Row>
                <ConfirmPair rejectLabel={t.reject} onReject={() => setConfirming(false)}
                  confirmLabel={t.confirm} busy={busy} onConfirm={() => {
                    setBusy(true); setMsg(null);
                    app.doSubmitAppeal(c.id, text, evidence.trim(), contact.trim())
                      .then(() => { setMsg(t.appealSent); setConfirming(false); })
                      .catch((e) => setMsg(localizeError(t, e instanceof Error ? e.message : String(e))))
                      .finally(() => setBusy(false));
                  }} />
              </View>
            )}
          </Card>
        )}
        <Card>
          <Sub>{t.bannedAppeal}</Sub>
          <GhostButton label={t.appealX} onPress={() => void Linking.openURL(OFFICIAL_LINKS.x)} />
          <GhostButton label={t.appealDiscord} onPress={() => void Linking.openURL(OFFICIAL_LINKS.discord)} />
          <GhostButton label={t.website} onPress={() => void Linking.openURL(OFFICIAL_LINKS.website)} />
          {app.demoMode && app.address && (<>
            <GhostButton label={t.demoUnbanSelf}
              onPress={() => setConfirming(true)} />
            {confirming && !c && (
              <GoldButton label={t.confirm} busy={busy} onPress={() => {
                setBusy(true);
                app.doModAction('unban', app.address!, 'demo self-test')
                  .catch((e) => setMsg(localizeError(t, e instanceof Error ? e.message : String(e))))
                  .finally(() => { setBusy(false); setConfirming(false); });
              }} />
            )}
          </>)}
        </Card>
      </ScrollView>
    </Screen>
  );
}
