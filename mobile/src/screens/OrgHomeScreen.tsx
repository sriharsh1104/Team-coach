import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, StyleSheet } from 'react-native';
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
import { AppShellHeader } from '../ui/AppShellHeader';
import { HeaderCopyChip, updateOrgHeaderCache } from '../ui/HeaderOrgInfo';
import { emitToast } from '../ui/toastBus';
import { showAppError } from '../ui/errorBus';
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
import { useSectionLayout } from '../layout/SectionLayoutContext';

type Props = NativeStackScreenProps<MainStackParamList, 'OrgHome'>;

export function OrgHomeScreen({ navigation }: Props) {
  const { org, user } = useAuth();
  const [detail, setDetail] = useState<OrgDetail | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const realtime = useOrgRealtimeOptional();
  const isOwner = !!org?.isOwner;
  const { exitModalVisible, confirmExit, cancelExit } = useBlockExitOnRoot(navigation);
  const { startRecording } = useRecording();
  const { layout } = useSectionLayout();
  const classicDrawer = layout === 'drawer';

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
          {
            key: 'employees',
            label: 'Employees',
            icon: 'people-outline' as const,
            onPress: () =>
              goToSection(navigation, 'OrgHome', { screen: 'Employees' }),
          },
          ...(isOwner
            ? [
                {
                  key: 'tryoutRequests',
                  label: 'Tryout requests',
                  icon: 'person-add' as const,
                  onPress: () =>
                    goToSection(navigation, 'OrgHome', {
                      screen: 'TryoutRequests',
                    }),
                },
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
          key: 'employees',
          label: 'Employees',
          icon: 'people-outline' as const,
          onPress: () =>
            goToSection(navigation, 'OrgHome', { screen: 'Employees' }),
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
    <View style={styles.home}>
      <AppShellHeader
        title={org?.name ?? detail?.name ?? 'Team Chat'}
        showPing
        onMenu={() => setMenuOpen(true)}
        onSettings={() => navigation.navigate('Settings')}
        subtitle={
          detail?.orgCode ? (
            <View style={styles.subtitleRow}>
              <HeaderCopyChip
                label={`Org Code: ${detail.orgCode}`}
                value={detail.orgCode}
                accessibilityLabel="Copy Org Code"
                fontSize={12}
              />
              {detail.freeFireGuildId ? (
                <HeaderCopyChip
                  label={`· UID ${detail.freeFireGuildId}`}
                  value={detail.freeFireGuildId}
                  accessibilityLabel="Copy Guild UID"
                  fontSize={12}
                />
              ) : null}
            </View>
          ) : detail?.freeFireGuildId ? (
            <HeaderCopyChip
              label={`Guild UID: ${detail.freeFireGuildId}`}
              value={detail.freeFireGuildId}
              accessibilityLabel="Copy Guild UID"
              fontSize={12}
            />
          ) : undefined
        }
      />

      <Screen padBottom={false}>
        <View style={styles.chat}>
          <HomeSwipeTabs
            voiceKind="team"
            onChatLoadError={(err) => showAppError(err, 'Could not load chats')}
          />
        </View>
      </Screen>

      {classicDrawer ? (
        <SideDrawer
          open={menuOpen}
          onClose={() => setMenuOpen(false)}
          title="Sacred Esports"
          subtitle={org?.name ?? detail?.name ?? user?.name}
          sections={drawerSections}
        />
      ) : null}

      <ExitConfirmModal
        visible={exitModalVisible}
        onStay={cancelExit}
        onExit={confirmExit}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  home: { flex: 1 },
  subtitleRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    marginTop: 2,
    gap: 6,
    minWidth: 0,
  },
  chat: { flex: 1 },
});
