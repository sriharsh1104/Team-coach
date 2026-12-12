import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Text, View, StyleSheet } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as orgApi from '../api/org';
import { useAuth } from '../auth/AuthContext';
import { OrgDetail } from '../api/types';
import { guildLabelFor } from '../api/profileGames';
import { CacheKeys, revalidate } from '../api/queryCache';
import { MainStackParamList } from '../navigation/types';
import { useOrgRealtimeOptional } from '../realtime/OrgRealtimeProvider';
import { Screen } from '../brand/Screen';
import { SideDrawer, SideDrawerSection } from '../ui/SideDrawer';
import { SoftPressable } from '../ui/SoftPressable';
import { AppIcon } from '../ui/AppIcon';
import { AppShellHeader } from '../ui/AppShellHeader';
import { updateOrgHeaderCache } from '../ui/HeaderOrgInfo';
import { emitToast } from '../ui/toastBus';
import { goToSection } from '../navigation/goToSection';
import {
  announcementsItem,
  useUnreadAnnouncements,
} from '../navigation/announcementsDrawerItem';
import { achievementsItem } from '../navigation/achievementsDrawerItem';
import { trackerDrawerSection } from '../navigation/trackerDrawerItems';
import { streamingDrawerSection } from '../navigation/streamingDrawerSection';
import { withActiveDrawerItem } from '../navigation/drawerActive';
import { useBlockExitOnRoot } from '../navigation/useBlockExitOnRoot';
import { ExitConfirmModal } from '../ui/ExitConfirmModal';
import { useRecording } from '../recording/RecordingContext';
import { HomeSwipeTabs } from './HomeSwipeTabs';
import { useTheme } from '../theme/ThemeContext';

type Props = NativeStackScreenProps<MainStackParamList, 'OrgHome'>;

export function OrgHomeScreen({ navigation }: Props) {
  const { org, user } = useAuth();
  const { colors: theme } = useTheme();
  const [detail, setDetail] = useState<OrgDetail | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const realtime = useOrgRealtimeOptional();
  const isOwner = !!org?.isOwner;
  const { exitModalVisible, confirmExit, cancelExit } = useBlockExitOnRoot(navigation);
  const { startRecording } = useRecording();

  const copyOrgCode = async () => {
    if (!detail?.orgCode) return;
    await Clipboard.setStringAsync(detail.orgCode);
    emitToast('Org code copied', 1500);
  };

  const copyGuildUid = async () => {
    if (!detail?.freeFireGuildId) return;
    await Clipboard.setStringAsync(detail.freeFireGuildId);
    emitToast('Guild UID copied', 1500);
  };

  const load = useCallback(async (opts?: { force?: boolean }) => {
    try {
      await revalidate(
        CacheKeys.orgDetail(),
        () => orgApi.getMyOrg(),
        (data) => {
          setDetail(data);
          updateOrgHeaderCache(data);
        },
        opts,
      );
    } catch {
      emitToast('Could not load org details');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const unsub = navigation.addListener('focus', () => {
      void load();
    });
    return unsub;
  }, [navigation, load]);

  useEffect(() => {
    if (!realtime) return;
    return realtime.subscribe((event) => {
      if (event.type === 'members.changed') void load({ force: true });
    });
  }, [realtime, load]);

  // Mirrors web AppShell: Esports Arena for roster, Guild for everyone in it,
  // Account for everyone. GuildScreen itself limits the accept/add/remove
  // controls to owner, coach, or guild leadership — every member still sees
  // the roster and the join-request queue.
  const unreadAnnouncements = useUnreadAnnouncements(menuOpen, 'OrgHome');

  const drawerSections = useMemo((): SideDrawerSection[] => {
    const arenaItems = [
      {
        key: 'members',
        label: 'Roster',
        icon: 'people-outline' as const,
        onPress: () => goToSection(navigation, 'OrgHome', { screen: 'Members' }),
      },
      {
        key: 'media',
        label: 'Media',
        icon: 'images-outline' as const,
        onPress: () => goToSection(navigation, 'OrgHome', { screen: 'MediaFeed' }),
      },
      {
        key: 'stats',
        label: 'Stats & Schedule',
        icon: 'bar-chart-outline' as const,
        onPress: () =>
          goToSection(navigation, 'OrgHome', {
            screen: 'Stats',
            params: { mode: 'BR' },
          }),
      },
      {
        key: 'maps',
        label: 'Maps',
        icon: 'map-outline' as const,
        onPress: () => goToSection(navigation, 'OrgHome', { screen: 'Maps' }),
      },
      {
        key: 'ruleBook',
        label: 'Rule Book',
        icon: 'book-outline' as const,
        onPress: () => goToSection(navigation, 'OrgHome', { screen: 'RuleBook' }),
      },
      {
        key: 'pointsTable',
        label: 'Points Table',
        icon: 'trophy-outline' as const,
        onPress: () =>
          goToSection(navigation, 'OrgHome', { screen: 'PointsTable' }),
      },
    ];

    const sections: SideDrawerSection[] = [
      {
        key: 'chat',
        label: 'Chat',
        items: [
          {
            key: 'teamChat',
            label: 'Chat',
            icon: 'chatbubble-outline' as const,
            // Pop/navigate back to OrgHome (embeds ChatHubScreen) so history
            // stays intact for the system back button.
            onPress: () => goToSection(navigation, 'OrgHome'),
          },
        ],
      },
      {
        key: 'arena',
        label: 'Esports Arena',
        split: true,
        collapsedByDefault: true,
        items: arenaItems,
      },
      {
        // Org Links for everyone; Content Creators (owner adds on that
        // screen); Org Settings only for the owner.
        key: 'organization',
        label: 'Organization',
        split: true,
        collapsedByDefault: true,
        items: [
          {
            key: 'socialHandles',
            label: 'Org Links',
            icon: 'share-social-outline' as const,
            onPress: () =>
              goToSection(navigation, 'OrgHome', { screen: 'SocialHandles' }),
          },
          {
            key: 'contentCreators',
            label: 'Content Creators',
            icon: 'star-outline' as const,
            onPress: () =>
              goToSection(navigation, 'OrgHome', {
                screen: 'ContentCreators',
              }),
          },
          ...(isOwner
            ? [
                {
                  key: 'orgSettings',
                  label: 'Org Settings',
                  icon: 'settings-outline' as const,
                  onPress: () =>
                    goToSection(navigation, 'OrgHome', {
                      screen: 'OrgSettings',
                    }),
                },
              ]
            : []),
        ],
      },
    ];

    // Games live under Guild so every guild member can play, and every
    // member can open the Guild Roster too — GuildScreen gates the
    // accept/add/remove controls on its own (owner, coach, or leadership).
    const guildLabel = guildLabelFor(detail?.game ?? 'FREE_FIRE');
    sections.push({
      key: 'guild',
      label: guildLabel,
      split: true,
      collapsedByDefault: true,
      items: [
        announcementsItem(navigation, 'OrgHome', unreadAnnouncements),
        achievementsItem(navigation, 'OrgHome'),
        {
          key: 'guildHome',
          label: `${guildLabel} Roster`,
          icon: 'people-outline' as const,
          onPress: () => goToSection(navigation, 'OrgHome', { screen: 'Guild' }),
        },
        {
          // Same CC list — guild / game members browse who creates content.
          key: 'contentCreators',
          label: 'Content Creators',
          icon: 'star-outline' as const,
          onPress: () =>
            goToSection(navigation, 'OrgHome', { screen: 'ContentCreators' }),
        },
        {
          key: 'games',
          label: 'Games',
          icon: 'game-controller-outline' as const,
          onPress: () => goToSection(navigation, 'OrgHome', { screen: 'Games' }),
        },
      ],
    });

    sections.push(streamingDrawerSection(navigation, 'OrgHome', startRecording));

    sections.push(trackerDrawerSection(navigation, 'OrgHome'));

    return withActiveDrawerItem(sections, 'teamChat');
  }, [
    navigation,
    isOwner,
    startRecording,
    unreadAnnouncements,
    detail?.game,
  ]);

  return (
    <Screen padBottom={false}>
      <AppShellHeader
        title={org?.name ?? detail?.name ?? 'Team Chat'}
        showPing
        onMenu={() => setMenuOpen(true)}
        onSettings={() => navigation.navigate('Settings')}
        subtitle={
          detail?.orgCode ? (
            <View style={styles.subtitleRow}>
              <SoftPressable
                onPress={() => void copyOrgCode()}
                accessibilityRole="button"
                accessibilityLabel="Copy Org Code"
                hitSlop={8}
                pressScale={0.97}
                style={styles.orgCodeChip}
              >
                <AppIcon name="copy-outline" size={12} color={theme.link} />
                <Text style={[styles.orgCode, { color: theme.link }]}>
                  Org Code: {detail.orgCode}
                </Text>
              </SoftPressable>
              {detail.freeFireGuildId ? (
                <SoftPressable
                  onPress={() => void copyGuildUid()}
                  accessibilityRole="button"
                  accessibilityLabel="Copy Guild UID"
                  hitSlop={8}
                  pressScale={0.97}
                  style={styles.orgCodeChip}
                >
                  <Text style={[styles.subtitle, { color: theme.textMuted }]}>
                    {' · '}
                  </Text>
                  <Text style={[styles.orgCode, { color: theme.link }]}>
                    Guild UID: {detail.freeFireGuildId}
                  </Text>
                </SoftPressable>
              ) : null}
            </View>
          ) : detail?.freeFireGuildId ? (
            <SoftPressable
              onPress={() => void copyGuildUid()}
              accessibilityRole="button"
              accessibilityLabel="Copy Guild UID"
              hitSlop={8}
              pressScale={0.97}
              style={styles.orgCodeChip}
            >
              <Text style={[styles.orgCode, { color: theme.link }]}>
                Guild UID: {detail.freeFireGuildId}
              </Text>
            </SoftPressable>
          ) : undefined
        }
      />

      <View style={styles.chat}>
        <HomeSwipeTabs
          voiceKind="team"
          onChatLoadError={() => emitToast('Could not load chats')}
        />
      </View>

      <SideDrawer
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        title="Sacred Esports"
        subtitle={org?.name ?? detail?.name ?? user?.name}
        sections={drawerSections}
      />

      <ExitConfirmModal
        visible={exitModalVisible}
        onStay={cancelExit}
        onExit={confirmExit}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  subtitleRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    marginTop: 2,
    gap: 4,
  },
  orgCodeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  orgCode: {
    fontSize: 12,
    fontWeight: '700',
  },
  subtitle: { fontSize: 12 },
  chat: { flex: 1 },
});
