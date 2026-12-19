import type { SideDrawerItem, SideDrawerSection } from '../ui/SideDrawer';

/** Map MainStack / nested tab route name → SideDrawer item key. */
export function drawerItemKeyForRoute(
  routeName: string | undefined,
  home?: 'OrgHome' | 'GuildHome',
): string | null {
  switch (routeName) {
    case 'OrgHome':
      return 'teamChat';
    case 'GuildHome':
      return 'guildChat';
    case 'Home':
      // Nested HomeSwipeTabs chat hub — org vs guild depends on which stack.
      return home === 'GuildHome' ? 'guildChat' : 'teamChat';
    case 'Members':
      return 'members';
    case 'MediaFeed':
      return 'media';
    case 'Stats':
    case 'Scrims':
    case 'AddEditScrim':
      return 'stats';
    case 'Voice':
    case 'GuildVoice':
      // Voice lives in Org/Guild chat headers now — no drawer item.
      return null;
    case 'Status':
      return null;
    case 'Games':
    case 'GameRoom':
      return 'games';
    case 'GoLive':
      return 'goLive';
    case 'ContentEdit':
      return 'contentEdit';
    case 'Health':
      return 'health';
    case 'DailyRoutine':
      return 'dailyRoutine';
    case 'Maps':
      return 'maps';
    case 'RuleBook':
      return 'ruleBook';
    case 'PointsTable':
      return 'pointsTable';
    case 'OrgSettings':
      return 'orgSettings';
    case 'TryoutRequests':
      return 'tryoutRequests';
    case 'Guild':
      return 'guildHome';
    case 'Profile':
      return 'profile';
    case 'SocialHandles':
      return 'socialHandles';
    case 'ContentCreators':
    case 'ContentCreatorProfile':
      return 'contentCreators';
    case 'Employees':
      return 'employees';
    case 'Announcements':
      return 'announcements';
    case 'Achievements':
      return 'achievements';
    case 'Admin':
      return 'admin';
    case 'Settings':
      return 'settings';
    case 'AccountSettings':
      return 'accountSettings';
    case 'Chat':
      return 'teamChat';
    default:
      return null;
  }
}

export function withActiveDrawerItem(
  sections: SideDrawerSection[],
  activeKey: string | null,
): SideDrawerSection[] {
  if (!activeKey) return sections;
  return sections.map((section) => ({
    ...section,
    items: section.items.map(
      (item): SideDrawerItem => ({
        ...item,
        active: item.key === activeKey,
      }),
    ),
  }));
}
