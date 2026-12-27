import React from 'react';
import { NavigationContext } from '@react-navigation/native';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react-native';
import { ChatHubScreen } from '../ChatHubScreen';
import * as chatApi from '../../../api/chat';
import * as orgApi from '../../../api/org';
import * as usersApi from '../../../api/users';
import * as voiceApi from '../../../api/voice';

jest.mock('../../../api/chat');
jest.mock('../../../api/org');
jest.mock('../../../api/users');
jest.mock('../../../api/voice');
jest.mock('../../../storage/tokenStorage', () => ({
  getToken: jest.fn().mockResolvedValue('test-token'),
}));
jest.mock('../../../auth/AuthContext', () => ({
  useAuth: () => mockAuth,
}));
jest.mock('../ChatScreen', () => {
  const React = require('react');
  const { Text } = require('react-native');
  return {
    ChatScreen: function MockChatScreen(props: any) {
      return React.createElement(
        React.Fragment,
        null,
        React.createElement(Text, null, 'Conversation: ' + props.channelKey),
        props.searchActive
          ? React.createElement(Text, null, 'In-chat search open')
          : null,
      );
    },
  };
});

jest.mock('../../../voice/useVoiceOccupancy', () => ({
  useVoiceOccupancy: () => ({
    occupancy: { room: 'team', max: 5, count: 0, participants: [] },
    refresh: jest.fn(),
  }),
}));

const mockAuth = {
  user: { id: 'user-1', name: 'Me', canDirectVoice: false } as {
    id: string;
    name: string;
    canDirectVoice: boolean;
  },
};

const mockedChatApi = chatApi as jest.Mocked<typeof chatApi>;
const mockedOrgApi = orgApi as jest.Mocked<typeof orgApi>;
const mockedUsersApi = usersApi as jest.Mocked<typeof usersApi>;
const mockedVoiceApi = voiceApi as jest.Mocked<typeof voiceApi>;

const channelsResponse = {
  channels: [
    {
      channelKey: 'org',
      type: 'ORG' as const,
      title: 'Team Chat',
      peerUserId: null,
      peerAvatarUrl: null,
      unreadCount: 2,
      lastMessageAt: '2026-01-01T00:00:00.000Z',
      lastPreview: 'gg everyone',
    },
  ],
  teammates: [
    { userId: 'user-2', name: 'Teammate', avatarUrl: null, channelKey: 'dm:user-1:user-2' },
  ],
  totalUnread: 2,
};

const orgDetail = {
  id: 'org-1',
  name: 'Alpha',
  orgCode: 'ABC',
  referralLink: 'https://x',
  myRole: 'PLAYER',
  isOwner: false,
  members: [
    {
      userId: 'user-2',
      name: 'Teammate',
      avatarUrl: null,
      role: 'PLAYER',
      isOwner: false,
      inGameRoles: [],
    },
  ],
};

let inboxListener: ((channelKey: string | null) => void) | null = null;

beforeEach(() => {
  jest.clearAllMocks();
  mockAuth.user = { id: 'user-1', name: 'Me', canDirectVoice: false };
  mockedVoiceApi.getDirectVoicePeers.mockResolvedValue({
    enabled: false,
    needsGuild: false,
    peers: [],
  });
  mockedChatApi.getChatChannels.mockResolvedValue(channelsResponse as any);
  mockedChatApi.getChatMedia.mockResolvedValue([]);
  mockedChatApi.getChatLinks.mockResolvedValue([]);
  mockedChatApi.searchChatMessages.mockResolvedValue([]);
  mockedChatApi.getChannelMeta.mockResolvedValue({
    channelKey: 'org',
    description: null,
    avatarUrl: null,
    disappearAfterSec: null,
  } as any);
  mockedChatApi.subscribeChatInbox.mockImplementation((listener) => {
    inboxListener = listener;
    return () => {
      inboxListener = null;
    };
  });
  // Presence socket — Online strip + inbox green dots.
  mockedChatApi.connectChatSocket.mockReturnValue({
    connected: true,
    emit: jest.fn(
      (
        event: string,
        _body: unknown,
        cb?: (ack: {
          ok: boolean;
          presence: Record<string, { online: boolean; lastSeenAt: null }>;
        }) => void,
      ) => {
        if (event === 'presence:get' && typeof cb === 'function') {
          cb({
            ok: true,
            presence: {
              'user-2': { online: true, lastSeenAt: null },
            },
          });
        }
      },
    ),
    on: jest.fn(),
    once: jest.fn(),
    off: jest.fn(),
  } as any);
  mockedOrgApi.getMyOrg.mockResolvedValue(orgDetail as any);
  mockedOrgApi.getMyGuild.mockResolvedValue({
    id: 'org-1',
    name: 'Alpha',
    orgCode: 'ABC',
    referralLink: 'https://x',
    myInviteCount: 0,
    myGuildRole: 'MEMBER',
    onRoster: true,
    canManageRoster: false,
    achievements: [],
    roster: [],
    members: [
      {
        userId: 'user-2',
        name: 'Teammate',
        inGameName: null,
        guildRole: 'MEMBER',
        onRoster: true,
        rosterRole: 'PLAYER',
        isOwner: false,
      },
      {
        userId: 'user-3',
        name: 'Guild Only',
        inGameName: 'GO-1',
        guildRole: 'MEMBER',
        onRoster: false,
        rosterRole: null,
        isOwner: false,
      },
    ],
  } as any);
  mockedUsersApi.getMemberProfile.mockResolvedValue({
    id: 'user-2',
    name: 'Teammate',
    avatarUrl: null,
    roles: [],
    inGameName: 'SES-SRI',
    inGameUid: null,
    phone: null,
    whatsappUrl: null,
    instagramUrl: null,
    discordUrl: null,
    youtubeUrl: null,
    kickUrl: null,
    devices: [],
    role: 'PLAYER',
    isOwner: false,
  } as any);
});

describe('ChatHubScreen', () => {
  it('filters the inbox with All, Unread, Favourites, and Groups', async () => {
    mockedChatApi.getChatChannels.mockResolvedValue({
      ...channelsResponse,
      channels: [
        channelsResponse.channels[0],
        {
          channelKey: 'dm:user-1:user-2',
          type: 'DM',
          title: 'Teammate',
          peerUserId: 'user-2',
          peerAvatarUrl: null,
          unreadCount: 0,
          lastMessageAt: '2026-01-02T00:00:00.000Z',
          lastPreview: 'hello',
        },
      ],
    } as any);
    render(<ChatHubScreen />);
    await screen.findByText('Team Chat');
    expect(screen.getByLabelText('All chats').props.accessibilityState.selected).toBe(true);

    fireEvent.press(screen.getByLabelText('Unread chats'));
    expect(screen.getByText('Team Chat')).toBeTruthy();
    expect(screen.queryByText('hello')).toBeNull();

    fireEvent.press(screen.getByLabelText('Favourites chats'));
    expect(
      screen.getByText(
        'No favourite chats. Long-press a chat to add it to Favourites.',
      ),
    ).toBeTruthy();

    fireEvent.press(screen.getByLabelText('Groups chats'));
    expect(screen.getByText('Team Chat')).toBeTruthy();

    fireEvent.press(screen.getByLabelText('All chats'));
    await screen.findByText('hello');
    fireEvent(screen.getByText('hello'), 'longPress');
    fireEvent.press(await screen.findByLabelText('Add To Favourites'));
    fireEvent.press(screen.getByLabelText('Favourites chats'));
    expect(await screen.findByText('hello')).toBeTruthy();
    expect(screen.queryByText('Team Chat')).toBeNull();
  });

  it('shows the Team Chat row with its unread badge and preview', async () => {
    render(<ChatHubScreen />);

    await screen.findByText('Team Chat');
    expect(screen.getByText(/gg everyone/)).toBeTruthy();
    expect(screen.getByText('2')).toBeTruthy();
  });

  it('refreshes unread badges live when the chat socket reports activity', async () => {
    render(<ChatHubScreen />);
    await screen.findByText('2');

    mockedChatApi.getChatChannels.mockResolvedValue({
      ...channelsResponse,
      channels: [{ ...channelsResponse.channels[0], unreadCount: 5 }],
    } as any);
    act(() => {
      inboxListener?.('org');
      inboxListener?.('org');
    });

    await screen.findByText('5');
    // Burst of events → one debounced refetch (plus the initial load).
    expect(mockedChatApi.getChatChannels).toHaveBeenCalledTimes(2);
  });

  it('shows online teammates in the Online strip (even without a prior DM)', async () => {
    render(<ChatHubScreen />);

    await screen.findByText('Online');
    await screen.findByLabelText('Teammate, online');
    expect(screen.getByLabelText('New chat')).toBeTruthy();
  });

  it('opens New chat on a solid sheet so the inbox does not show through', async () => {
    render(<ChatHubScreen />);
    await screen.findByText('Team Chat');
    fireEvent.press(screen.getByLabelText('New chat'));
    expect(await screen.findByText('Choose a contact to start messaging')).toBeTruthy();
    expect(screen.getByLabelText('Search contacts')).toBeTruthy();
  });

  it('keeps Team Chat separate from DM names and shows member count', async () => {
    mockedChatApi.getChatChannels.mockResolvedValue({
      ...channelsResponse,
      channels: [
        {
          ...channelsResponse.channels[0],
          memberCount: 2,
        },
        {
          channelKey: 'dm:user-1:user-2',
          type: 'DM' as const,
          title: 'prashant',
          peerUserId: 'user-2',
          peerAvatarUrl: null,
          memberCount: null,
          unreadCount: 0,
          lastMessageAt: '2026-01-02T00:00:00.000Z',
          lastPreview: 'hey',
        },
      ],
    } as any);
    render(<ChatHubScreen />);

    await screen.findByText('Team Chat');
    expect(screen.getByText(/2 members/)).toBeTruthy();
    expect(screen.getByText('prashant')).toBeTruthy();
    expect(screen.getByText('Direct Messages')).toBeTruthy();
  });

  it('shows "No teammates yet." when there are no other members', async () => {
    mockedChatApi.getChatChannels.mockResolvedValue({
      ...channelsResponse,
      teammates: [],
    } as any);
    render(<ChatHubScreen />);

    await screen.findByText('No teammates yet.');
  });

  it('opens the Team Chat conversation when its row is pressed', async () => {
    render(<ChatHubScreen />);
    await screen.findByText('Team Chat');

    fireEvent.press(screen.getByText('Team Chat'));

    await screen.findByText('Conversation: org');
    expect(screen.getByLabelText('Back')).toBeTruthy();
  });

  it('opens a DM conversation when an online teammate is pressed', async () => {
    render(<ChatHubScreen />);
    await screen.findByLabelText('Teammate, online');

    fireEvent.press(screen.getByLabelText('Teammate, online'));

    await screen.findByText('Conversation: dm:user-1:user-2');
  });

  it('returns to the inbox when "Back" is pressed', async () => {
    render(<ChatHubScreen />);
    await screen.findByText('Team Chat');
    fireEvent.press(screen.getByText('Team Chat'));
    await screen.findByLabelText('Back');

    fireEvent.press(screen.getByLabelText('Back'));

    await screen.findByText('Team Chat');
    expect(screen.queryByText('Conversation: org')).toBeNull();
  });

  it('BUG FIX: refetches the channel list when returning to the inbox, so a just-sent message is reflected immediately', async () => {
    mockedChatApi.getChatChannels
      .mockResolvedValueOnce(channelsResponse as any)
      .mockResolvedValueOnce({
        ...channelsResponse,
        channels: [
          { ...channelsResponse.channels[0], lastPreview: 'gg just now', unreadCount: 0 },
        ],
      } as any);
    render(<ChatHubScreen />);
    await screen.findByText(/gg everyone/);

    fireEvent.press(screen.getByText('Team Chat'));
    await screen.findByLabelText('Back');
    fireEvent.press(screen.getByLabelText('Back'));

    await waitFor(() =>
      expect(mockedChatApi.getChatChannels).toHaveBeenCalledTimes(2),
    );
    await screen.findByText(/gg just now/);
  });

  it('opens the chat media gallery from the ⋮ menu', async () => {
    render(<ChatHubScreen />);
    await screen.findByText('Team Chat');
    fireEvent.press(screen.getByText('Team Chat'));
    await screen.findByLabelText('Back');

    await act(async () => {
      fireEvent.press(screen.getByLabelText('Chat settings'));
    });
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Media'));
    });

    expect(mockedChatApi.getChatMedia).toHaveBeenCalledWith('org');
    expect(mockedChatApi.getChatLinks).toHaveBeenCalledWith('org');
    expect(screen.getByText('No media shared yet.')).toBeTruthy();
  });

  it('opens in-chat search from the ⋮ menu', async () => {
    render(<ChatHubScreen />);
    await screen.findByText('Team Chat');
    fireEvent.press(screen.getByText('Team Chat'));
    await screen.findByLabelText('Back');

    expect(screen.queryByText('In-chat search open')).toBeNull();
    expect(screen.getByText('Conversation: org')).toBeTruthy();

    await act(async () => {
      fireEvent.press(screen.getByLabelText('Chat settings'));
    });
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Search'));
    });

    expect(screen.getByText('In-chat search open')).toBeTruthy();
    expect(screen.getByText('Conversation: org')).toBeTruthy();
  });

  it('uses guild voice in Organization Chat so guild-only members are allowed', async () => {
    const navigate = jest.fn();
    const navigation = {
      navigate,
      addListener: () => () => undefined,
      isFocused: () => true,
      getParent: () => undefined,
      getState: () => ({ routes: [], index: 0, key: 'hub', routeNames: [], type: 'stack', stale: false }),
      dispatch: jest.fn(),
      reset: jest.fn(),
      goBack: jest.fn(),
      canGoBack: () => false,
      getId: () => 'hub',
      setParams: jest.fn(),
      setOptions: jest.fn(),
      removeListener: jest.fn(),
    } as any;

    mockedChatApi.getChatChannels.mockResolvedValue({
      ...channelsResponse,
      channels: [
        {
          channelKey: 'organization',
          type: 'ORG' as const,
          title: 'Organization Chat',
          peerUserId: null,
          peerAvatarUrl: null,
          memberCount: 3,
          unreadCount: 0,
          lastMessageAt: null,
          lastPreview: null,
        },
      ],
    } as any);

    render(
      <NavigationContext.Provider value={navigation}>
        <ChatHubScreen />
      </NavigationContext.Provider>,
    );
    await screen.findByText('Organization Chat');
    fireEvent.press(screen.getByText('Organization Chat'));
    await screen.findByLabelText('Join organization voice');

    expect(screen.queryByLabelText('Join team voice')).toBeNull();

    await act(async () => {
      fireEvent.press(screen.getByLabelText('Join organization voice'));
    });

    expect(navigate).toHaveBeenCalledWith('OrganizationVoice');
  });

  it('puts team voice next to the chat settings menu in the header', async () => {
    render(<ChatHubScreen />);
    await screen.findByText('Team Chat');
    fireEvent.press(screen.getByText('Team Chat'));
    await screen.findByLabelText('Back');

    expect(screen.getByLabelText('Join team voice')).toBeTruthy();
    expect(screen.getByLabelText('Chat settings')).toBeTruthy();
  });

  it('opens Call History from the chats header when 1-on-1 voice is granted', async () => {
    mockAuth.user = { id: 'user-1', name: 'Me', canDirectVoice: true };
    const navigate = jest.fn();
    render(
      <NavigationContext.Provider value={{ navigate } as any}>
        <ChatHubScreen />
      </NavigationContext.Provider>,
    );
    fireEvent.press(await screen.findByLabelText('Call History'));
    expect(navigate).toHaveBeenCalledWith('CallHistory');
  });

  it('puts a 1-on-1 voice button on a DM when both people are granted', async () => {
    mockAuth.user = { id: 'user-1', name: 'Me', canDirectVoice: true };
    mockedVoiceApi.getDirectVoicePeers.mockResolvedValue({
      enabled: true,
      needsGuild: false,
      peers: [{ id: 'user-2', name: 'Teammate', avatarUrl: null }],
    });
    // Offline presence so the Online strip does not duplicate the DM title.
    mockedChatApi.connectChatSocket.mockReturnValue({
      connected: true,
      emit: jest.fn(
        (
          event: string,
          _body: unknown,
          cb?: (ack: { ok: boolean; presence: Record<string, never> }) => void,
        ) => {
          if (event === 'presence:get' && typeof cb === 'function') {
            cb({ ok: true, presence: {} });
          }
        },
      ),
      on: jest.fn(),
      once: jest.fn(),
      off: jest.fn(),
    } as any);
    mockedChatApi.getChatChannels.mockResolvedValue({
      ...channelsResponse,
      channels: [
        ...channelsResponse.channels,
        {
          channelKey: 'dm:user-1:user-2',
          type: 'DM' as const,
          title: 'Teammate',
          peerUserId: 'user-2',
          peerAvatarUrl: null,
          unreadCount: 0,
          lastMessageAt: null,
          lastPreview: null,
        },
      ],
    } as any);

    render(<ChatHubScreen />);
    await screen.findByText('Teammate');
    fireEvent.press(screen.getByText('Teammate'));
    await screen.findByLabelText('Back');

    expect(await screen.findByLabelText('Voice call')).toBeTruthy();
    expect(screen.getByLabelText('Video call')).toBeTruthy();
  });

  it('hides the 1-on-1 voice button on a DM when the peer is not granted', async () => {
    mockAuth.user = { id: 'user-1', name: 'Me', canDirectVoice: true };
    mockedVoiceApi.getDirectVoicePeers.mockResolvedValue({
      enabled: true,
      needsGuild: false,
      peers: [],
    });

    render(<ChatHubScreen />);
    await screen.findByLabelText('Teammate, online');
    fireEvent.press(screen.getByLabelText('Teammate, online'));
    await screen.findByLabelText('Back');

    expect(screen.queryByLabelText('Voice call')).toBeNull();
  });

  it('opens the members list when the group chat title is pressed (Media stays a separate button)', async () => {
    mockedChatApi.getChatChannels.mockResolvedValue({
      ...channelsResponse,
      channels: [{ ...channelsResponse.channels[0], memberCount: 2 }],
    } as any);

    render(<ChatHubScreen />);
    await screen.findByText('Team Chat');
    fireEvent.press(screen.getByText('Team Chat'));
    await screen.findByLabelText('Back');

    await act(async () => {
      fireEvent.press(screen.getByLabelText('Team members'));
    });

    await screen.findByText(/1\. Teammate/);
    expect(mockedChatApi.getChatMedia).not.toHaveBeenCalled();
  });

  it('loads guild seats (including non-roster) when opened from Guild Chat', async () => {
    mockedChatApi.getChatChannels.mockResolvedValue({
      ...channelsResponse,
      channels: [
        {
          channelKey: 'guild',
          type: 'ORG' as const,
          title: 'Guild Chat',
          peerUserId: null,
          peerAvatarUrl: null,
          memberCount: 2,
          unreadCount: 0,
          lastMessageAt: null,
          lastPreview: null,
        },
      ],
    } as any);

    render(<ChatHubScreen />);
    await screen.findByText('Guild Chat');
    fireEvent.press(screen.getByText('Guild Chat'));
    await screen.findByLabelText('Back');

    await act(async () => {
      fireEvent.press(screen.getByLabelText('Team members'));
    });

    await screen.findByText(/1\. Teammate/);
    expect(screen.getByText(/2\. Guild Only/)).toBeTruthy();
    expect(mockedOrgApi.getMyGuild).toHaveBeenCalled();
    expect(mockedOrgApi.getMyOrg).not.toHaveBeenCalled();
  });

  it('navigates to GuildVoice from the guild chat headset (outside Guild Call tab)', async () => {
    const navigate = jest.fn();
    const navigation = {
      navigate,
      addListener: () => () => undefined,
      isFocused: () => true,
      getParent: () => undefined,
      getState: () => ({ routes: [], index: 0, key: 'hub', routeNames: [], type: 'stack', stale: false }),
      dispatch: jest.fn(),
      reset: jest.fn(),
      goBack: jest.fn(),
      canGoBack: () => false,
      getId: () => 'hub',
      setParams: jest.fn(),
      setOptions: jest.fn(),
      removeListener: jest.fn(),
    } as any;

    mockedChatApi.getChatChannels.mockResolvedValue({
      ...channelsResponse,
      channels: [
        {
          channelKey: 'guild',
          type: 'ORG' as const,
          title: 'Guild Chat',
          peerUserId: null,
          peerAvatarUrl: null,
          memberCount: 2,
          unreadCount: 0,
          lastMessageAt: null,
          lastPreview: null,
        },
      ],
    } as any);

    render(
      <NavigationContext.Provider value={navigation}>
        <ChatHubScreen />
      </NavigationContext.Provider>,
    );
    await screen.findByText('Guild Chat');
    fireEvent.press(screen.getByText('Guild Chat'));
    await screen.findByLabelText('Join guild voice');

    await act(async () => {
      fireEvent.press(screen.getByLabelText('Join guild voice'));
    });

    expect(navigate).toHaveBeenCalledWith('GuildVoice');
  });

  it('opens a member profile from the members list, and Back returns step-by-step', async () => {
    mockedChatApi.getChatChannels.mockResolvedValue({
      ...channelsResponse,
      channels: [{ ...channelsResponse.channels[0], memberCount: 2 }],
    } as any);

    render(<ChatHubScreen />);
    await screen.findByText('Team Chat');
    fireEvent.press(screen.getByText('Team Chat'));
    await screen.findByLabelText('Back');

    await act(async () => {
      fireEvent.press(screen.getByLabelText('Team members'));
    });
    await screen.findByText(/1\. Teammate/);

    await act(async () => {
      fireEvent.press(screen.getByLabelText('Teammate'));
    });
    await screen.findByText('SES-SRI');

    await act(async () => {
      fireEvent.press(screen.getByLabelText('Back'));
    });
    await screen.findByText(/1\. Teammate/);

    await act(async () => {
      fireEvent.press(screen.getByLabelText('Back'));
    });
    await screen.findByLabelText('Back');
    expect(screen.getByText('Conversation: org')).toBeTruthy();
  });

  it('opens the peer profile when a DM title is pressed', async () => {
    mockedChatApi.connectChatSocket.mockReturnValue({
      connected: true,
      emit: jest.fn(
        (
          event: string,
          _body: unknown,
          cb?: (ack: { ok: boolean; presence: Record<string, never> }) => void,
        ) => {
          if (event === 'presence:get' && typeof cb === 'function') {
            cb({ ok: true, presence: {} });
          }
        },
      ),
      on: jest.fn(),
      once: jest.fn(),
      off: jest.fn(),
    } as any);
    mockedChatApi.getChatChannels.mockResolvedValue({
      ...channelsResponse,
      channels: [
        {
          channelKey: 'dm:user-1:user-2',
          type: 'DM' as const,
          title: 'Teammate',
          peerUserId: 'user-2',
          peerAvatarUrl: null,
          memberCount: null,
          unreadCount: 0,
          lastMessageAt: null,
          lastPreview: null,
        },
      ],
    } as any);

    render(<ChatHubScreen />);
    await screen.findByText('Teammate');
    fireEvent.press(screen.getByText('Teammate'));
    await screen.findByLabelText('Back');

    await act(async () => {
      fireEvent.press(screen.getByLabelText('Member profile'));
    });

    await screen.findByText('SES-SRI');
    expect(mockedUsersApi.getMemberProfile).toHaveBeenCalledWith('user-2');
  });

  it('calls onLoadError instead of failing silently when the channel list fails to load', async () => {
    const onLoadError = jest.fn();
    mockedChatApi.getChatChannels.mockRejectedValue(new Error('network down'));
    render(<ChatHubScreen onLoadError={onLoadError} />);

    await waitFor(() => expect(onLoadError).toHaveBeenCalledWith(expect.any(Error)));
  });

  it('does not throw when load fails and no onLoadError is provided', async () => {
    mockedChatApi.getChatChannels.mockRejectedValue(new Error('network down'));
    render(<ChatHubScreen />);

    await waitFor(() => expect(mockedChatApi.getChatChannels).toHaveBeenCalled());
  });
});
