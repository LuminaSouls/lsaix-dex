import React, { useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import {
  NavigationContainer, DarkTheme, createNavigationContainerRef,
} from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppProvider, useApp } from './src/state/AppContext';
import Onboarding from './src/screens/Onboarding';
import Swap from './src/screens/Swap';
// Heavy screens are required lazily on first render so cold start only
// evaluates the wallet start + swap path (fast open, PancakeSwap-style).
const lazyScreen = (load: () => { default: React.ComponentType }) => {
  let Comp: React.ComponentType | null = null;
  return function LazyScreen(props: object) {
    if (!Comp) Comp = load().default;
    return <Comp {...props} />;
  };
};
const Home = lazyScreen(() => require('./src/screens/Home'));
const Pools = lazyScreen(() => require('./src/screens/Pools'));
const Stake = lazyScreen(() => require('./src/screens/Stake'));
const Launch = lazyScreen(() => require('./src/screens/Launch'));
const Rewards = lazyScreen(() => require('./src/screens/Rewards'));
const Futures = lazyScreen(() => require('./src/screens/Futures'));
const Wallet = lazyScreen(() => require('./src/screens/Wallet'));
const More = lazyScreen(() => require('./src/screens/More'));
const About = lazyScreen(() => require('./src/screens/About'));
const NftMint = lazyScreen(() => require('./src/screens/NftMint'));
const Referral = lazyScreen(() => require('./src/screens/Referral'));
const Admin = lazyScreen(() => require('./src/screens/Admin'));
const Settings = lazyScreen(() => require('./src/screens/Settings'));
const Info = lazyScreen(() => require('./src/screens/Info'));
import { colors } from './src/theme';
import { BannedScreen, NavIcon, WarnedBanner, type NavIconName } from './src/components/ui';
import { Drawer, GlobalHeader } from './src/components/Drawer';

const Tab = createBottomTabNavigator();
const Stack = createNativeStackNavigator();
const navigationRef = createNavigationContainerRef();

function MoreStack() {
  const app = useApp();
  return (
    <Stack.Navigator screenOptions={{
      headerStyle: { backgroundColor: colors.bg2 }, headerTintColor: colors.gold,
      contentStyle: { backgroundColor: colors.bg },
    }}>
      <Stack.Screen name="MoreHome" component={More} options={{ headerShown: false }} />
      <Stack.Screen name="About" component={About} options={{ title: app.t.aboutUs }} />
      <Stack.Screen name="Referral" component={Referral} options={{ title: app.t.inviteFriend }} />
      <Stack.Screen name="NftMint" component={NftMint} options={{ title: app.t.nftMint }} />
      <Stack.Screen name="Admin" component={Admin} options={{ title: app.t.adminTitle }} />
      {/* No native stack header here: GlobalHeader already sits above
          every screen and Settings renders its own title, so a second
          header only added a large empty band at the top. */}
      <Stack.Screen name="Settings" component={Settings} options={{ title: app.t.settings, headerShown: false }} />
      <Stack.Screen name="Info" component={Info} options={{ title: app.t.info }} />
    </Stack.Navigator>
  );
}
function Root() {
  const app = useApp(); const insets = useSafeAreaInsets();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [currentRoute, setCurrentRoute] = useState('Trade');
  const [lastDrawerKey, setLastDrawerKey] = useState<string | null>(null);
  const routeRef = useRef('Trade');
  // Opening the app opens the saved local wallet; only show the start
  // screen once boot finished and no wallet is open (no Google sign-in).
  if (!app.booted) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ color: colors.gold, fontSize: 28, fontWeight: '900' }}>✦ LuminaSouls DEX</Text>
        <Text style={{ color: colors.muted, marginTop: 8 }}>Robinhood Chain Testnet</Text>
      </SafeAreaView>
    );
  }
  if (!app.unlocked || app.addingWallet) return <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}><Onboarding /></SafeAreaView>;
  // Banned: platform blocked except appeal + official links (BannedScreen).
  if (app.modRecord?.status === 2) {
    return <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}><BannedScreen /></SafeAreaView>;
  }
  const icon = (name: NavIconName) => ({ color }: { color: string }) => <NavIcon name={name} color={color} />;
  // Full label, auto-shrinking font instead of truncation (5 tabs @360px).
  const tabLabel = (label: string) => ({ color }: { color: string }) => (
    <Text numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}
      style={{ color, fontSize: 11, lineHeight: 13, minHeight: 26, fontWeight: '700', textAlign: 'center', paddingHorizontal: 2 }}>{label}</Text>
  );
  const syncRoute = () => {
    const name = (navigationRef.getCurrentRoute() as { name?: string } | undefined)?.name ?? 'Trade';
    if (name !== routeRef.current) {
      routeRef.current = name;
      setCurrentRoute(name);
    }
  };
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <SafeAreaView edges={['top']} style={{ backgroundColor: colors.bg2 }}>
        <GlobalHeader onMenu={() => setDrawerOpen(true)} />
      </SafeAreaView>
      <WarnedBanner />
      <NavigationContainer
        ref={navigationRef}
        onReady={syncRoute}
        onStateChange={syncRoute}
        theme={{ ...DarkTheme, colors: { ...DarkTheme.colors, background: colors.bg, card: colors.bg2, text: colors.text, border: colors.border, primary: colors.gold } }}>
        <Tab.Navigator initialRouteName="Trade" screenOptions={{
          headerShown: false, freezeOnBlur: true, lazy: true,
          tabBarStyle: { backgroundColor: colors.bg2, borderTopColor: 'rgba(245,196,81,0.22)', height: 72 + insets.bottom, paddingTop: 5, paddingBottom: 6 + insets.bottom, paddingHorizontal: 2 },
          tabBarActiveTintColor: colors.gold, tabBarInactiveTintColor: '#E6DBFF',
          tabBarItemStyle: { flex: 1, minWidth: 0, paddingHorizontal: 2 },
        }}>
          {/* Home is reachable from the drawer; hidden from the tab bar. */}
          <Tab.Screen name="Home" component={Home}
            options={{ title: app.t.home, tabBarButton: () => null, tabBarItemStyle: { display: 'none', flex: 0, width: 0, minWidth: 0, paddingHorizontal: 0, margin: 0 } }} />
          <Tab.Screen name="Trade" component={Swap} options={{ title: app.t.swap, tabBarLabel: tabLabel(app.t.swap), tabBarIcon: icon('swap') }} />
          <Tab.Screen name="Pools" component={Pools} options={{ title: app.t.pools, tabBarLabel: tabLabel(app.t.pools), tabBarIcon: icon('pools') }} />
          <Tab.Screen name="Stake" component={Stake} options={{ title: app.t.stake, tabBarLabel: tabLabel(app.t.stake), tabBarIcon: icon('stake') }} />
          <Tab.Screen name="Launch" component={Launch} options={{ title: app.t.launch, tabBarLabel: tabLabel(app.t.launch), tabBarIcon: icon('launch') }} />
          <Tab.Screen name="Futures" component={Futures} options={{ title: app.t.futures, tabBarLabel: tabLabel(app.t.futures), tabBarIcon: icon('futures') }} />
          <Tab.Screen name="Rewards" component={Rewards} options={{ title: app.t.rewards, tabBarLabel: tabLabel(app.t.rewards), tabBarIcon: icon('rewards') }} />
          <Tab.Screen name="Wallet" component={Wallet} options={{ title: app.t.wallet, tabBarButton: () => null, tabBarItemStyle: { display: 'none', flex: 0, width: 0, minWidth: 0, paddingHorizontal: 0, margin: 0 } }} />
          <Tab.Screen name="More" component={MoreStack} options={{ title: app.t.more, tabBarButton: () => null, tabBarItemStyle: { display: 'none', flex: 0, width: 0, minWidth: 0, paddingHorizontal: 0, margin: 0 } }} />
        </Tab.Navigator>
      </NavigationContainer>
      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        navigate={(name, params) => {
          if (navigationRef.isReady()) {
            (navigationRef.navigate as (n: string, p?: object) => void)(name, params);
          }
        }}
        currentRoute={currentRoute}
        lastKey={lastDrawerKey}
        onSelect={setLastDrawerKey}
      />
    </View>
  );
}
export default function App() {
  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <AppProvider><Root /></AppProvider>
    </SafeAreaProvider>
  );
}
