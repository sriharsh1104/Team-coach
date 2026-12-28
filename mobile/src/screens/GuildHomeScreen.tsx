import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as orgApi from '../api/org';
import { GuildDetail } from '../api/types';
import { guildLabelFor } from '../api/profileGames';
import { useAuth } from '../auth/AuthContext';
import { MainStackParamList } from '../navigation/types';
import { Screen } from '../brand/Screen';
import { SideDrawer, SideDrawerSection } from '../ui/SideDrawer';
import { AppShellHeader } from '../ui/AppShellHeader';
import { HeaderCopyChip, updateOrgHeaderCache } from '../ui/HeaderOrgInfo';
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

type Props = NativeStackScreenProps<MainStackParamList, 'GuildHome'>;

/**
 * Shell for guild-only members (joined guild, not yet on esports roster).
 * Mirrors OrgHome's sidebar so they are not stuck on a bare Guild stack screen.
 */
export function GuildHomeScreen({ navigation }: Props) {
  const { guild, user } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const [detail, setDetail] = useState<GuildDetail | null>(null);
  const { exitModalVisible, confirmExit, cancelExit } = useBlockExitOnRoot(navigation);
  const { startRecording } = useRecording();
  const { layout } = useSectionLayout();
  const classicDrawer = layout === 'drawer';

  // Guild-only members see the same top identity as roster members:
  // the org code and guild UID, for every member.
  const loadDetail = useCallback(async () => {
    try {
      const data = await orgApi.getMyGuild();
      setDetail(data);
      updateOrgHeaderCache(data);
    } catch {
      // Header identity is a nicety — the next focus retries.
    }
  }, []);

  useEffect(() => {
    void loadDetail();
    return navigation.addListener('focus', () => void loadDetail());
  }, [navigation, loadDetail]);

  const unreadAnnouncements = useUnreadAnnouncements(menuOpen, 'GuildHome');

  const guildLabel = guildLabelFor(detail?.game ?? 'FREE_FIRE');

  const drawerSections = useMemo((): SideDrawerSection[] => {
    return withActiveDrawerItem(
      [
        {
          key: 'chat',
          label: 'Chat',
          items: [
            {
              key: 'guildChat',
              label: `${guildLabel} Chat`,
              icon: 'chatbubble-outline' as const,
              // Navigate/pop back to GuildHome (embeds ChatHubScreen) so the
              // system back button can reverse the same path.
              onPress: () => goToSection(navigation, 'GuildHome'),
            },
          ],
        },
        {
          key: 'guild',
          label: guildLabel,
          split: true,
          collapsedByDefault: true,
          items: [
            announcementsItem(navigation, 'GuildHome', unreadAnnouncements),
            achievementsItem(navigation, 'GuildHome'),
            {
              key: 'guildHome',
              label: `${guildLabel} Roster`,
              icon: 'people-outline' as const,
              onPress: () =>
                goToSection(navigation, 'GuildHome', { screen: 'Guild' }),
            },
            {
              key: 'contentCreators',
              label: 'Content Creators',
              icon: 'star-outline' as const,
              onPress: () =>
                goToSection(navigation, 'GuildHome', {
                  screen: 'ContentCreators',
                }),
            },
            {
              key: 'employees',
              label: 'Employees',
              icon: 'people-outline' as const,
              onPress: () =>
                goToSection(navigation, 'GuildHome', { screen: 'Employees' }),
            },
            {
              key: 'games',
              label: 'Games',
              icon: 'game-controller-outline' as const,
              onPress: () =>
                goToSection(navigation, 'GuildHome', { screen: 'Games' }),
            },
          ],
        },
        streamingDrawerSection(navigation, 'GuildHome', startRecording),
        trackerDrawerSection(navigation, 'GuildHome'),
      ],
      'guildChat',
    );
  }, [navigation, startRecording, unreadAnnouncements, guildLabel]);

  return (
    <View style={styles.home}>
      <AppShellHeader
        title={guild?.name ?? detail?.name ?? `${guildLabel} Chat`}
        showPing
        onMenu={() => setMenuOpen(true)}
        onSettings={() => navigation.navigate('Settings')}
        subtitle={
          detail ? (
            <View style={styles.subtitleRow}>
              {detail.orgCode ? (
                <HeaderCopyChip
                  label={`${guildLabel} Code: ${detail.orgCode}`}
                  value={detail.orgCode}
                  accessibilityLabel={`Copy ${guildLabel} Code`}
                />
              ) : null}
              {detail.freeFireGuildId ? (
                <HeaderCopyChip
                  label={`· UID ${detail.freeFireGuildId}`}
                  value={detail.freeFireGuildId}
                  accessibilityLabel="Copy Guild UID"
                />
              ) : null}
            </View>
          ) : (
            `${guildLabel} · Chat`
          )
        }
      />

      <Screen padBottom={false}>
        <View style={styles.chat}>
          <HomeSwipeTabs
            voiceKind="guild"
            onChatLoadError={(err) => showAppError(err, 'Could not load chats')}
          />
        </View>
      </Screen>

      {classicDrawer ? (
        <SideDrawer
          open={menuOpen}
          onClose={() => setMenuOpen(false)}
          title="Sacred Esports"
          subtitle={guild?.name ?? user?.name}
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
    alignItems: 'center',
    flexShrink: 1,
    flexWrap: 'wrap',
    minWidth: 0,
    gap: 6,
  },
  chat: { flex: 1, minWidth: 0 },
});
