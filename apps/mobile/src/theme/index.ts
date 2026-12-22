export const colors = {
  bg: '#160a2e', bg2: '#1d0f3d', bg3: '#120722', card: '#241447', card2: '#2d1a56',
  surface: '#1a0d38', surface2: '#22124a',
  border: '#4a2f7d', borderSoft: 'rgba(155,107,255,0.32)',
  gold: '#F5C451', gold2: '#ffd97a', goldDark: '#c9932b', goldText: '#2a1a05',
  text: '#FFF7E6', muted: '#C9B8E8', muted2: '#9d8ac4', violet: '#9B6BFF', violetGlow: '#7c4dff',
  danger: '#ff7a7a', success: '#7be3a8', warn: '#ffd27a',
};
export const radius = 18;
export const radii = { sm: 10, md: 14, lg: 18, xl: 24, pill: 999 } as const;
export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const glow = {
  shadowColor: colors.gold, shadowOpacity: 0.45, shadowRadius: 14,
  shadowOffset: { width: 0, height: 0 }, elevation: 8,
} as const;
export const cardShadow = {
  shadowColor: '#050210', shadowOpacity: 0.5, shadowRadius: 18,
  shadowOffset: { width: 0, height: 8 }, elevation: 6,
} as const;
