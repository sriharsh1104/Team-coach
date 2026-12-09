import React from 'react';
import { createMaterialTopTabNavigator } from '@react-navigation/material-top-tabs';
import { ChatHubScreen } from './chat/ChatHubScreen';
import { GamesHubScreen } from './games/GamesHubScreen';
import { GoLiveScreen } from './live/GoLiveScreen';
import { VoiceChannelScreen, GuildVoiceScreen } from './voice/VoiceChannelScreen';
import { useTheme } from '../theme/ThemeContext';

// A local param list, independent of MainStackParamList — every screen
// hosted here (GamesHubScreen, GoLiveScreen, VoiceChannelScreen/
// GuildVoiceScreen) ignores its own typed stack props in favour of
// useNavigation()/useFocusEffect(), so none of this needs to line up with
// the real stack's screen names; the `name`s below are the route ids,
// `options.tabBarLabel` is what's actually shown.
type HomeTabParamList = {
  Home: undefined;
  Games: undefined;
  GoLive: undefined;
  Voice: undefined;
};

const Tab = createMaterialTopTabNavigator<HomeTabParamList>();

type Props = {
  /** Which Voice screen this org/guild context swipes to. */
  voiceKind: 'team' | 'guild';
  onChatLoadError: () => void;
};

/**
 * WhatsApp-style swipeable top tabs for the four things every member jumps
 * between most — Home (chat list), Games, Go Live and Voice — instead of
 * only reaching them one tap at a time through the hamburger drawer. Each
 * tab is the exact same screen component the drawer still pushes
 * separately elsewhere (unchanged) — `navigate()` calls inside them that
 * target a stack-level screen (e.g. GamesHubScreen → 'GameRoom') resolve up
 * through this tab navigator to the parent stack automatically, same as any
 * nested-navigator setup in React Navigation.
 */
export function HomeSwipeTabs({ voiceKind, onChatLoadError }: Props) {
  const { colors } = useTheme();
  return (
    <Tab.Navigator
      screenOptions={{
        tabBarScrollEnabled: false,
        tabBarStyle: { backgroundColor: colors.bg, elevation: 0, shadowOpacity: 0 },
        tabBarIndicatorStyle: { backgroundColor: colors.chrome, height: 3 },
        tabBarActiveTintColor: colors.text,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarLabelStyle: { fontSize: 12, fontWeight: '800', textTransform: 'none' },
        tabBarPressColor: colors.surface,
      }}
    >
      <Tab.Screen name="Home">
        {() => <ChatHubScreen onLoadError={onChatLoadError} />}
      </Tab.Screen>
      <Tab.Screen name="Games">{() => <GamesHubScreen />}</Tab.Screen>
      <Tab.Screen name="GoLive" options={{ tabBarLabel: 'Go Live' }}>
        {/* GoLiveScreen's typed stack props are declared but never read — see its own `_props` param. */}
        {() => <GoLiveScreen {...({} as React.ComponentProps<typeof GoLiveScreen>)} />}
      </Tab.Screen>
      <Tab.Screen name="Voice">
        {() => (voiceKind === 'team' ? <VoiceChannelScreen /> : <GuildVoiceScreen />)}
      </Tab.Screen>
    </Tab.Navigator>
  );
}
