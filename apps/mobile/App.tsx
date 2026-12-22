import React, { useRef, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import {
  NavigationContainer, DarkTheme, createNavigationContainerRef,
} from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { AppProvider, useApp } from './src/state/AppContext';
import Onboarding from './src/screens/Onboarding';
import Home from './src/screens/Home';
import Swap from './src/screens/Swap';
import Pools from './src/screens/Pools';
import Stake from './src/screens/Stake';
import Launch from './src/screens/Launch';
import Rewards from './src/screens/Rewards';
import Wallet from './src/screens/Wallet';
import More from './src/screens/More';
import About from './src/screens/About';
import Admin from './src/screens/Admin';
import Settings from './src/screens/Settings';
import Info from './src/screens/Info';
import { colors } from './src/theme';
import { BannedScreen, WarnedBanner } from './src/components/ui';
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
      <Stack.Screen name="Admin" component={Admin} options={{ title: app.t.adminTitle }} />
      <Stack.Screen name="Settings" component={Settings} options={{ title: app.t.settings }} />
      <Stack.Screen name="Info" component={Info} options={{ title: app.t.info }} />
    </Stack.Navigator>
  );
}
function Root() {
  const app = useApp();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [currentRoute, setCurrentRoute] = useState('Trade');
  const [lastDrawerKey, setLastDrawerKey] = useState<string | null>(null);
  const routeRef = useRef('Trade');
  if (app.loading && !app.demo) {
    return <View style={{ flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={colors.gold} size="large" /></View>;
  }
  const needsOnboarding = !app.unlocked; // Google-only sign-in gate
  if (needsOnboarding) return <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}><Onboarding /></SafeAreaView>;
  // Banned: platform blocked except appeal + official links (BannedScreen).
  if (app.modRecord?.status === 2) {
    return <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}><BannedScreen /></SafeAreaView>;
  }
  const icon = (glyph: string) => ({ color }: { color: string }) => <Text style={{ color, fontSize: 19 }}>{glyph}</Text>;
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
          headerShown: false,
          tabBarStyle: { backgroundColor: colors.bg2, borderTopColor: 'rgba(245,196,81,0.22)', height: 62, paddingTop: 6, paddingBottom: 8 },
          tabBarActiveTintColor: colors.gold, tabBarInactiveTintColor: colors.muted,
          tabBarLabelStyle: { fontSize: 11, fontWeight: '700' },
        }}>
          {/* Home is reachable from the drawer; hidden from the tab bar. */}
          <Tab.Screen name="Home" component={Home}
            options={{ title: app.t.home, tabBarButton: () => null }} />
          <Tab.Screen name="Trade" component={Swap} options={{ title: app.t.swap, tabBarIcon: icon('⇅') }} />
          <Tab.Screen name="Pools" component={Pools} options={{ title: app.t.pools, tabBarIcon: icon('✦') }} />
          <Tab.Screen name="Stake" component={Stake} options={{ title: app.t.stake, tabBarIcon: icon('♛') }} />
          <Tab.Screen name="Launch" component={Launch} options={{ title: app.t.launch, tabBarIcon: icon('↗') }} />
          <Tab.Screen name="Rewards" component={Rewards} options={{ title: app.t.rewards, tabBarIcon: icon('★') }} />
          <Tab.Screen name="Wallet" component={Wallet} options={{ title: app.t.wallet, tabBarButton: () => null }} />
          <Tab.Screen name="More" component={MoreStack} options={{ title: app.t.more, tabBarButton: () => null }} />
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
