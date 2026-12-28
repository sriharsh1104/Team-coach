import React from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react-native';
import { NavigationContainer } from '@react-navigation/native';
import { OrgHomeScreen } from '../OrgHomeScreen';
import * as orgApi from '../../api/org';
import { useAuth } from '../../auth/AuthContext';

jest.mock('../../api/org');
jest.mock('../../auth/AuthContext');
jest.mock('../../layout/SectionLayoutContext', () => ({
  useSectionLayout: () => ({
    layout: 'drawer',
    setLayout: jest.fn(),
    ready: true,
  }),
}));
jest.mock('../../ui/toastBus', () => ({
  emitToast: jest.fn(),
}));
jest.mock('../../ui/errorBus', () => ({
  showAppError: jest.fn(),
}));
jest.mock('../chat/ChatHubScreen', () => {
  const ReactLib = require('react');
  const { Text, Pressable } = require('react-native');
  return {
    ChatHubScreen: function MockChatHub(props: { onLoadError?: (e: unknown) => void }) {
      return ReactLib.createElement(
        ReactLib.Fragment,
        null,
        ReactLib.createElement(Text, null, 'Embedded Team Chat'),
        ReactLib.createElement(
          Pressable,
          {
            onPress: () => props.onLoadError?.(new Error('boom')),
          },
          ReactLib.createElement(Text, null, 'Simulate Chat Load Error'),
        ),
      );
    },
  };
});

const mockedOrgApi = orgApi as jest.Mocked<typeof orgApi>;
const mockedUseAuth = useAuth as jest.Mock;
const navigation = {
  navigate: jest.fn(),
  dispatch: jest.fn(),
  isFocused: jest.fn(() => true),
  addListener: jest.fn(() => jest.fn()),
} as any;

const detail = {
  id: 'org-1',
  name: 'Alpha Squad',
  orgCode: '75HCP3AB',
  freeFireGuildId: '3015174327',
  referralLink: 'token',
  myRole: 'COACH',
  isOwner: true,
  canInviteRoster: true,
  socialHandles: {
    contactEmail: 'alpha@example.com',
    instagramUrl: 'https://instagram.com/alpha',
    discordUrl: null,
    youtubeUrl: null,
    kickUrl: null,
    telegramUrl: null,
  },
  members: [
    {
      userId: 'user-1',
      name: 'Owner Coach',
      avatarUrl: null,
      role: 'COACH',
      isOwner: true,
    },
    {
      userId: 'user-2',
      name: 'Teammate',
      avatarUrl: null,
      role: 'PLAYER',
      isOwner: false,
    },
  ],
};

const logout = jest.fn();
const refreshOrg = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  mockedOrgApi.getMyOrg.mockResolvedValue(detail as any);
  mockedUseAuth.mockReturnValue({
    logout,
    refreshOrg,
    user: { id: 'user-1', name: 'Owner Coach', email: 'a@b.com' },
    org: { id: 'org-1', name: 'Alpha Squad', role: 'COACH', isOwner: true },
  });
});

describe('OrgHomeScreen', () => {
  it('defaults to the embedded team chat and shows org header', async () => {
    render(
      <NavigationContainer>
        <OrgHomeScreen navigation={navigation} route={{} as any} />
      </NavigationContainer>,
    );

    await screen.findByText('Org Code: 75HCP3AB');
    expect(screen.getByText(/UID 3015174327/)).toBeTruthy();
    expect(screen.queryByText(/Member\(s\)/)).toBeNull();
    expect(screen.getByText('Alpha Squad')).toBeTruthy();
    expect(screen.getByText('Embedded Team Chat')).toBeTruthy();
  });

  it('opens the owner sidebar with every section collapsed by default', async () => {
    render(
      <NavigationContainer>
        <OrgHomeScreen navigation={navigation} route={{} as any} />
      </NavigationContainer>,
    );
    await screen.findByText('Alpha Squad');

    fireEvent.press(screen.getByLabelText('Open Menu'));

    expect(screen.getByText('Sacred Esports')).toBeTruthy();
    expect(screen.getByText('Esports Arena')).toBeTruthy();
    expect(screen.getByText('Organization')).toBeTruthy();
    expect(screen.getByText('Guild')).toBeTruthy();
    // Sub-items stay hidden until the section header is tapped — Organization
    // included, same as every other collapsible section.
    expect(screen.queryByText('Guild Roster')).toBeNull();
    expect(screen.queryByText(/^Roster$/)).toBeNull();
    expect(screen.queryByText('Org Links')).toBeNull();
    expect(screen.queryByText('Org Settings')).toBeNull();
    expect(screen.queryByText('Tryout requests')).toBeNull();

    fireEvent.press(screen.getByLabelText('Organization section'));
    expect(screen.getAllByText('Org Links').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Content Creators').length).toBeGreaterThan(0);
    expect(screen.getByText('Tryout requests')).toBeTruthy();
    expect(screen.getByText('Org Settings')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Organization section'));
    expect(screen.queryByText('Org Settings')).toBeNull();
    expect(screen.queryByText('Tryout requests')).toBeNull();

    fireEvent.press(screen.getByLabelText('Esports Arena section'));
    expect(screen.getByText(/^Roster$/)).toBeTruthy();

    fireEvent.press(screen.getByLabelText('Guild section'));
    expect(screen.getByText('Guild Roster')).toBeTruthy();
    expect(screen.getAllByText('Content Creators').length).toBeGreaterThan(0);
  });

  it('gives non-owners the Guild Roster too, but not Org Settings', async () => {
    mockedUseAuth.mockReturnValue({
      logout,
      refreshOrg,
      user: { id: 'user-2', name: 'Teammate', email: 'a@b.com' },
      org: { id: 'org-1', name: 'Alpha Squad', role: 'PLAYER', isOwner: false },
    });
    mockedOrgApi.getMyOrg.mockResolvedValue({
      ...detail,
      isOwner: false,
      canInviteRoster: false,
      myRole: 'PLAYER',
    } as any);
    render(
      <NavigationContainer>
        <OrgHomeScreen navigation={navigation} route={{} as any} />
      </NavigationContainer>,
    );
    await screen.findByText('Alpha Squad');

    fireEvent.press(screen.getByLabelText('Open Menu'));
    fireEvent.press(screen.getByLabelText('Esports Arena section'));
    expect(screen.getByText(/^Roster$/)).toBeTruthy();
    expect(screen.queryByText('Org Settings')).toBeNull();

    fireEvent.press(screen.getByLabelText('Organization section'));
    expect(screen.getAllByText('Org Links').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Content Creators').length).toBeGreaterThan(0);
    expect(screen.queryByText('Org Settings')).toBeNull();

    fireEvent.press(screen.getByLabelText('Guild section'));
    // Every member can see the Guild roster and request queue — GuildScreen
    // itself is what limits accept/add/remove to owner, coach or leadership.
    expect(screen.getByText('Guild Roster')).toBeTruthy();
    // Games live in the Guild section so every member can play.
    expect(screen.getByText('Games')).toBeTruthy();

    fireEvent.press(screen.getByLabelText('Tracker section'));
    // Personal Tracker section — Health + Day Planner.
    expect(screen.getByText('Health')).toBeTruthy();
    expect(screen.getByText('Day Planner')).toBeTruthy();
  });

  it('navigates to Roster from the sidebar', async () => {
    render(
      <NavigationContainer>
        <OrgHomeScreen navigation={navigation} route={{} as any} />
      </NavigationContainer>,
    );
    await screen.findByText('Alpha Squad');

    fireEvent.press(screen.getByLabelText('Open Menu'));
    fireEvent.press(screen.getByLabelText('Esports Arena section'));
    // SideDrawer closes then fires onPress on the next animation frame.
    await act(async () => {
      fireEvent.press(screen.getByText('Roster'));
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => resolve());
      });
    });
    // Drawer items push/navigate so Android back can reverse history.
    expect(navigation.navigate).toHaveBeenCalledWith('Members', undefined);
  });

  it('gives non-owner coaches the Guild Roster too, but not Org Settings', async () => {
    mockedUseAuth.mockReturnValue({
      logout,
      refreshOrg,
      user: { id: 'user-3', name: 'Coach', email: 'c@b.com' },
      org: { id: 'org-1', name: 'Alpha Squad', role: 'COACH', isOwner: false },
    });
    mockedOrgApi.getMyOrg.mockResolvedValue({
      ...detail,
      isOwner: false,
      canInviteRoster: false,
      myRole: 'COACH',
    } as any);
    render(
      <NavigationContainer>
        <OrgHomeScreen navigation={navigation} route={{} as any} />
      </NavigationContainer>,
    );
    await screen.findByText('Alpha Squad');

    fireEvent.press(screen.getByLabelText('Open Menu'));
    expect(screen.getByText('Guild')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Guild section'));
    expect(screen.getByText('Guild Roster')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Esports Arena section'));
    expect(screen.queryByText('Org Settings')).toBeNull();
    fireEvent.press(screen.getByLabelText('Organization section'));
    expect(screen.getAllByText('Org Links').length).toBeGreaterThan(0);
    expect(screen.queryByText('Org Settings')).toBeNull();
  });

  it('opens the Settings hub from the gear', async () => {
    render(
      <NavigationContainer>
        <OrgHomeScreen navigation={navigation} route={{} as any} />
      </NavigationContainer>,
    );
    await screen.findByText('Alpha Squad');

    fireEvent.press(screen.getByLabelText('Account Settings'));
    expect(navigation.navigate).toHaveBeenCalledWith('Settings');
  });

  it('shows the shared error dialog when the embedded chat hub fails to load', async () => {
    const { showAppError } = require('../../ui/errorBus');
    render(
      <NavigationContainer>
        <OrgHomeScreen navigation={navigation} route={{} as any} />
      </NavigationContainer>,
    );
    await screen.findByText('Embedded Team Chat');

    await act(async () => {
      fireEvent.press(screen.getByText('Simulate Chat Load Error'));
    });

    expect(showAppError).toHaveBeenCalledWith(expect.any(Error), 'Could not load chats');
  });
});
