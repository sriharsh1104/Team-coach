import React from 'react';
import { createMaterialTopTabNavigator } from '@react-navigation/material-top-tabs';
import { useFloatingTabChatOpen } from '../navigation/floatingTabVisibility';
import { ChatHubScreen } from './chat/ChatHubScreen';
import { StatusScreen } from './StatusScreen';
import { GamesHubScreen } from './games/GamesHubScreen';
import { GoLiveScreen } from './live/GoLiveScreen';
import { VoiceChannelScreen, GuildVoiceScreen } from './voice/VoiceChannelScreen';
import { useTheme } from '../theme/ThemeContext';

// A local param list, independent of MainStackParamList — every screen
// hosted here (GamesHubScreen, GoLiveScreen, VoiceChannelScreen/
// GuildVoiceScreen) ignores its own typed stack props in favour of
// useNavigation()/useFocusEffect(), so none of this needs to line up with
// the real stack's screen names; the `name`s below are the route ids.
type HomeTabParamList = {
  Home: undefined;
  Status: undefined;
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
 * Swipeable hubs for Chat · Status · Games · Go Live · Voice. The visible chrome is
 * the docked FloatingMainTabBar — the material top tab bar stays hidden so
 * it does not leave a leftover indicator line under the header.
 */
export function HomeSwipeTabs({ voiceKind, onChatLoadError }: Props) {
  const { colors } = useTheme();
  // Open conversation must not swipe away to Games / Go Live / Call.
  const chatOpen = useFloatingTabChatOpen();
  return (
    <Tab.Navigator
      screenOptions={{
        tabBarScrollEnabled: false,
        // FloatingMainTabBar replaces this UI; height 0 + no indicator
        // removes the leftover white line under the shell header.
        tabBarStyle: {
          height: 0,
          overflow: 'hidden',
          elevation: 0,
          shadowOpacity: 0,
          backgroundColor: colors.bg,
        },
        tabBarItemStyle: { height: 0 },
        tabBarLabelStyle: { height: 0, fontSize: 0 },
        tabBarIndicatorStyle: { height: 0 },
        tabBarShowLabel: false,
        tabBarShowIcon: false,
        swipeEnabled: !chatOpen,
      }}
    >
      <Tab.Screen name="Home">
        {() => <ChatHubScreen onLoadError={onChatLoadError} />}
      </Tab.Screen>
      <Tab.Screen name="Status">{() => <StatusScreen />}</Tab.Screen>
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
