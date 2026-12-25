import React from 'react';
import * as SecureStore from 'expo-secure-store';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import { VoiceChannelScreen, GuildVoiceScreen } from '../VoiceChannelScreen';
import { VoiceProvider, useVoiceContext } from '../../../voice/VoiceContext';
import * as voiceApi from '../../../api/voice';
import { useHostedVoiceChannel } from '../../../voice/useHostedVoiceChannel';
import { useSelfHostedVoiceChannel } from '../../../voice/useSelfHostedVoiceChannel';
import { useAuth } from '../../../auth/AuthContext';
import { TOKEN_STORAGE_KEY } from '../../../api/client';

// useFocusEffect requires a React Navigation navigator in the tree; in tests
// we substitute a plain useEffect so HostedVoiceChannel doesn't throw.
jest.mock('@react-navigation/native', () => {
  const React = require('react');
  return {
    useFocusEffect: (cb: () => (() => void) | void) => {
      React.useEffect(cb, []);
    },
  };
});

jest.mock('../../../api/voice');
jest.mock('../../../voice/useHostedVoiceChannel');
jest.mock('../../../voice/useSelfHostedVoiceChannel');
jest.mock('../../../auth/AuthContext');

function renderWithVoice(ui: React.ReactElement) {
  return render(<VoiceProvider>{ui}</VoiceProvider>);
}

/** Holds a live Game Voice session so Team/Guild screens hit the switch gate. */
function SeedGameVoice() {
  const { activate } = useVoiceContext();
  React.useEffect(() => {
    activate({
      mode: 'self',
      token: 'token-abc',
      room: 'game',
      gameRoomId: 'chess-1',
    });
  }, [activate]);
  return null;
}

function GameThenTeamOrGuild({ screen }: { screen: 'team' | 'guild' }) {
  const [ready, setReady] = React.useState(false);
  const { controller, activationRoom } = useVoiceContext();
  React.useEffect(() => {
    if (activationRoom === 'game' && controller?.status === 'connected') {
      setReady(true);
    }
  }, [activationRoom, controller?.status]);
  return (
    <>
      <SeedGameVoice />
      {ready ? (
        screen === 'guild' ? <GuildVoiceScreen /> : <VoiceChannelScreen />
      ) : null}
    </>
  );
}

const mockedVoiceApi = voiceApi as jest.Mocked<typeof voiceApi>;
const mockedUseHosted = useHostedVoiceChannel as jest.Mock;
const mockedUseSelfHosted = useSelfHostedVoiceChannel as jest.Mock;
const mockedUseAuth = useAuth as jest.Mock;

function controller(overrides: Partial<any> = {}) {
  return {
    status: 'idle',
    errorMessage: undefined,
    participants: [],
    isMuted: false,
    isScreenSharing: false,
    screenShare: null,
    isCameraOn: false,
    localCamera: null,
    remoteCamera: null,
    musicShare: null,
    join: jest.fn(),
    leave: jest.fn(),
    toggleMute: jest.fn(),
    toggleScreenShare: jest.fn(),
    toggleCamera: jest.fn(),
    startMusicShare: jest.fn(),
    stopMusicShare: jest.fn(),
    toggleParticipantMute: jest.fn(),
    ...overrides,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockedUseAuth.mockReturnValue({
    user: { id: 'me', name: 'Player One' },
  });
  mockedUseHosted.mockReturnValue(controller());
  mockedUseSelfHosted.mockReturnValue(controller());
  mockedVoiceApi.getVoiceOccupancy.mockResolvedValue({
    room: 'team',
    max: 5,
    count: 0,
    participants: [],
  });
});

describe('VoiceChannelScreen', () => {
  it('shows a loading indicator until config and token are both available', async () => {
    mockedVoiceApi.getVoiceConfig.mockReturnValue(new Promise(() => {}));
    renderWithVoice(<VoiceChannelScreen />);

    expect(screen.queryByText('Team Voice')).toBeNull();
  });

  it('shows an error message when loading the voice config fails', async () => {
    mockedVoiceApi.getVoiceConfig.mockRejectedValue({
      response: { data: { message: 'Voice is not configured for this org' } },
    });
    renderWithVoice(<VoiceChannelScreen />);

    await screen.findByText('Voice is not configured for this org');
  });

  it('shows a sign-in-again error instead of hanging when there is no stored auth token', async () => {
    await SecureStore.deleteItemAsync(TOKEN_STORAGE_KEY);
    mockedVoiceApi.getVoiceConfig.mockResolvedValue({ mode: 'self' });
    renderWithVoice(<VoiceChannelScreen />);

    await screen.findByText('You are signed out. Please log in again to use voice channels.');
    expect(screen.queryByText('Team Voice')).toBeNull();
    expect(mockedUseSelfHosted).not.toHaveBeenCalled();
  });

  it('uses the self-hosted hook with the stored token when mode is "self"', async () => {
    await SecureStore.setItemAsync(TOKEN_STORAGE_KEY, 'token-abc');
    mockedVoiceApi.getVoiceConfig.mockResolvedValue({ mode: 'self' });
    renderWithVoice(<VoiceChannelScreen />);

    // Title lives in the nav header — body only shows join/status copy.
    await screen.findByText('Empty — join to talk with your team');
    expect(mockedUseSelfHosted).toHaveBeenCalledWith('token-abc', 'team', undefined, undefined);
    expect(mockedUseHosted).not.toHaveBeenCalled();
  });

  it('forces mediasoup even when the server still advertises LiveKit hosted mode', async () => {
    await SecureStore.setItemAsync(TOKEN_STORAGE_KEY, 'token-abc');
    mockedVoiceApi.getVoiceConfig.mockResolvedValue({
      mode: 'hosted',
      url: 'wss://livekit.example.com',
      token: 'lk-token',
      room: 'team',
      max: 5,
    });
    renderWithVoice(<VoiceChannelScreen />);

    await screen.findByText('Empty — join to talk with your team');
    expect(mockedUseSelfHosted).toHaveBeenCalledWith(
      'token-abc',
      'team',
      undefined,
      undefined,
    );
    expect(mockedUseHosted).not.toHaveBeenCalled();
  });

  it('shows an empty channel with Join when idle', async () => {
    await SecureStore.setItemAsync(TOKEN_STORAGE_KEY, 'token-abc');
    mockedVoiceApi.getVoiceConfig.mockResolvedValue({ mode: 'self' });
    const joinSpy = jest.fn();
    mockedUseSelfHosted.mockReturnValue(controller({ join: joinSpy }));
    renderWithVoice(<VoiceChannelScreen />);

    await screen.findByText('Empty — join to talk with your team');
    fireEvent.press(screen.getByText('Join Voice Channel'));
    expect(joinSpy).toHaveBeenCalled();
  });

  it('shows who is already in voice on the lobby before joining', async () => {
    await SecureStore.setItemAsync(TOKEN_STORAGE_KEY, 'token-abc');
    mockedVoiceApi.getVoiceConfig.mockResolvedValue({ mode: 'self' });
    mockedVoiceApi.getVoiceOccupancy.mockResolvedValue({
      room: 'team',
      max: 5,
      count: 2,
      participants: [
        { id: 'u2', name: 'Bob', avatarUrl: null },
        { id: 'u3', name: 'Cara', avatarUrl: null },
      ],
    });
    mockedUseSelfHosted.mockReturnValue(controller());
    renderWithVoice(<VoiceChannelScreen />);

    await screen.findByText('Already In Voice');
    expect(screen.getByText('2 / 5 already in voice')).toBeTruthy();
    expect(screen.getByText('Bob')).toBeTruthy();
    expect(screen.getByText('Cara')).toBeTruthy();
    expect(screen.getByText('Join Voice Channel')).toBeTruthy();
  });

  it('shows a connecting indicator while status is "connecting"', async () => {
    await SecureStore.setItemAsync(TOKEN_STORAGE_KEY, 'token-abc');
    mockedVoiceApi.getVoiceConfig.mockResolvedValue({ mode: 'self' });
    mockedUseSelfHosted.mockReturnValue(controller({ status: 'connecting' }));
    renderWithVoice(<VoiceChannelScreen />);

    await screen.findByText('Connecting…');
    expect(screen.queryByText('Join Voice Channel')).toBeNull();
  });

  it('shows the hook\'s error message when status is "error"', async () => {
    await SecureStore.setItemAsync(TOKEN_STORAGE_KEY, 'token-abc');
    mockedVoiceApi.getVoiceConfig.mockResolvedValue({ mode: 'self' });
    mockedUseSelfHosted.mockReturnValue(
      controller({ status: 'error', errorMessage: 'Microphone permission denied' }),
    );
    renderWithVoice(<VoiceChannelScreen />);

    await screen.findByText('Microphone permission denied');
    expect(screen.getByText('Try Again')).toBeTruthy();
  });

  it('shows self + others, mic mute, and Disconnect when connected', async () => {
    await SecureStore.setItemAsync(TOKEN_STORAGE_KEY, 'token-abc');
    mockedVoiceApi.getVoiceConfig.mockResolvedValue({ mode: 'self' });
    const toggleMuteSpy = jest.fn();
    const leaveSpy = jest.fn();
    mockedUseSelfHosted.mockReturnValue(
      controller({
        status: 'connected',
        participants: [{ id: 'p1', name: 'Teammate', isLocallyMuted: false }],
        toggleMute: toggleMuteSpy,
        leave: leaveSpy,
      }),
    );
    renderWithVoice(<VoiceChannelScreen />);

    // Bottom bar buttons use accessibilityLabel, not visible text
    await screen.findByLabelText('Disconnect');
    expect(screen.getByText('2 connected')).toBeTruthy();
    expect(screen.getByText('Player One (You)')).toBeTruthy();
    expect(screen.getByText('Teammate')).toBeTruthy();

    fireEvent.press(screen.getByLabelText('Mute mic'));
    expect(toggleMuteSpy).toHaveBeenCalled();

    fireEvent.press(screen.getByLabelText('Disconnect'));
    expect(leaveSpy).toHaveBeenCalled();
  });

  it('keeps screen + music share under the call options ⋮ menu', async () => {
    await SecureStore.setItemAsync(TOKEN_STORAGE_KEY, 'token-abc');
    mockedVoiceApi.getVoiceConfig.mockResolvedValue({ mode: 'self' });
    const toggleScreenShare = jest.fn();
    mockedUseSelfHosted.mockReturnValue(
      controller({
        status: 'connected',
        toggleScreenShare,
      }),
    );
    renderWithVoice(<VoiceChannelScreen />);

    await screen.findByLabelText('Call options');
    expect(screen.queryByLabelText('Share screen')).toBeNull();
    expect(screen.queryByLabelText('Share music')).toBeNull();

    fireEvent.press(screen.getByLabelText('Call options'));
    expect(await screen.findByLabelText('Share Screen')).toBeTruthy();
    expect(screen.getByLabelText('Share Music')).toBeTruthy();

    fireEvent.press(screen.getByLabelText('Share Screen'));
    expect(toggleScreenShare).toHaveBeenCalled();
  });

  it('offers silence-others (deafen) from the Call Options menu, separate from speaker', async () => {
    await SecureStore.setItemAsync(TOKEN_STORAGE_KEY, 'token-abc');
    mockedVoiceApi.getVoiceConfig.mockResolvedValue({ mode: 'self' });
    const toggleDeafen = jest.fn();
    mockedUseSelfHosted.mockReturnValue(
      controller({ status: 'connected', toggleDeafen }),
    );
    renderWithVoice(<VoiceChannelScreen />);

    fireEvent.press(await screen.findByLabelText('Call options'));
    fireEvent.press(await screen.findByLabelText('Silence Others (Deafen)'));
    expect(toggleDeafen).toHaveBeenCalled();
  });

  it('shows Unmute mic label when already self-muted', async () => {
    await SecureStore.setItemAsync(TOKEN_STORAGE_KEY, 'token-abc');
    mockedVoiceApi.getVoiceConfig.mockResolvedValue({ mode: 'self' });
    mockedUseSelfHosted.mockReturnValue(controller({ status: 'connected', isMuted: true }));
    renderWithVoice(<VoiceChannelScreen />);

    await screen.findByLabelText('Unmute mic');
  });

  it('shows "Muted for you" when a participant is locally muted', async () => {
    await SecureStore.setItemAsync(TOKEN_STORAGE_KEY, 'token-abc');
    mockedVoiceApi.getVoiceConfig.mockResolvedValue({ mode: 'self' });
    mockedUseSelfHosted.mockReturnValue(
      controller({
        status: 'connected',
        participants: [{ id: 'p1', name: 'Teammate', isLocallyMuted: true }],
      }),
    );
    renderWithVoice(<VoiceChannelScreen />);

    await screen.findByText('Muted for you');
  });
});

describe('GuildVoiceScreen', () => {
  const guildController = (overrides: Partial<any> = {}) =>
    controller({
      room: 'guild',
      status: 'connected',
      roomCount: 3,
      roomMax: 50,
      canModerate: false,
      isHostMuted: false,
      isListenOnly: false,
      participants: [
        {
          id: 'p1',
          name: 'Teammate',
          isLocallyMuted: false,
          isHostMuted: false,
          isModerator: false,
        },
      ],
      ...overrides,
    });

  beforeEach(async () => {
    await SecureStore.setItemAsync(TOKEN_STORAGE_KEY, 'token-abc');
    mockedVoiceApi.getVoiceConfig.mockResolvedValue({ mode: 'self' });
  });

  it('joins the guild room and shows the 50-person capacity', async () => {
    mockedUseSelfHosted.mockReturnValue(guildController());
    renderWithVoice(<GuildVoiceScreen />);

    await screen.findByText('3 / 50 in voice');
    expect(mockedUseSelfHosted).toHaveBeenCalledWith('token-abc', 'guild', undefined, undefined);
  });

  it('uses mediasoup for guild voice even if config still says hosted', async () => {
    await SecureStore.setItemAsync(TOKEN_STORAGE_KEY, 'token-abc');
    mockedVoiceApi.getVoiceConfig.mockResolvedValue({
      mode: 'hosted',
      url: 'wss://livekit.example.com',
      token: 'lk-guild-token',
      room: 'guild',
      canModerate: true,
      max: 50,
    });
    mockedUseSelfHosted.mockReturnValue(
      guildController({
        status: 'connected',
        roomCount: 4,
        roomMax: 50,
      }),
    );
    renderWithVoice(<GuildVoiceScreen />);

    await screen.findByText('4 / 50 in voice');
    expect(mockedVoiceApi.getVoiceConfig).toHaveBeenCalledWith(
      'guild',
      undefined,
    );
    expect(mockedUseSelfHosted).toHaveBeenCalledWith(
      'token-abc',
      'guild',
      undefined,
      undefined,
    );
    expect(mockedUseHosted).not.toHaveBeenCalled();
  });

  it('hides host controls from regular members', async () => {
    mockedUseSelfHosted.mockReturnValue(guildController());
    renderWithVoice(<GuildVoiceScreen />);

    await screen.findByText('Teammate');
    expect(screen.queryByLabelText('Announce — mute everyone else')).toBeNull();
    expect(screen.queryByLabelText('Mute Teammate for everyone')).toBeNull();
    expect(screen.queryByLabelText('Kick Teammate')).toBeNull();
  });

  it('lets the owner announce and a host mute one person', async () => {
    mockedUseAuth.mockReturnValue({
      user: { id: 'me', name: 'Owner' },
      org: { id: 'o1', name: 'Org', isOwner: true, role: 'COACH' },
    });
    const muteAll = jest.fn();
    const setParticipantHostMuted = jest.fn();
    mockedUseSelfHosted.mockReturnValue(
      guildController({ canModerate: true, muteAll, setParticipantHostMuted }),
    );
    renderWithVoice(<GuildVoiceScreen />);

    fireEvent.press(await screen.findByLabelText('Announce — mute everyone else'));
    expect(muteAll).toHaveBeenCalled();

    fireEvent.press(screen.getByLabelText('Mute Teammate for everyone'));
    expect(setParticipantHostMuted).toHaveBeenCalledWith('p1', true);
  });

  it('lets the owner end announcement mode', async () => {
    mockedUseAuth.mockReturnValue({
      user: { id: 'me', name: 'Owner' },
      org: { id: 'o1', name: 'Org', isOwner: true, role: 'COACH' },
    });
    const unmuteAll = jest.fn();
    mockedUseSelfHosted.mockReturnValue(
      guildController({ canModerate: true, isListenOnly: true, unmuteAll }),
    );
    renderWithVoice(<GuildVoiceScreen />);

    fireEvent.press(await screen.findByLabelText('End announcement — let everyone talk'));
    expect(unmuteAll).toHaveBeenCalled();
  });

  it('offers unmute for a person a host muted, and never offers mute on another host', async () => {
    const setParticipantHostMuted = jest.fn();
    mockedUseSelfHosted.mockReturnValue(
      guildController({
        canModerate: true,
        setParticipantHostMuted,
        participants: [
          { id: 'p1', name: 'Teammate', isLocallyMuted: false, isHostMuted: true, isModerator: false },
          { id: 'h2', name: 'Leader', isLocallyMuted: false, isHostMuted: false, isModerator: true },
        ],
      }),
    );
    renderWithVoice(<GuildVoiceScreen />);

    await screen.findByText('Muted by host');
    fireEvent.press(screen.getByLabelText('Unmute Teammate for everyone'));
    expect(setParticipantHostMuted).toHaveBeenCalledWith('p1', false);
    expect(screen.queryByLabelText('Mute Leader for everyone')).toBeNull();
    // Kick is owner-only — canModerate without isOwner still cannot kick.
    expect(screen.queryByLabelText('Kick Leader')).toBeNull();
  });

  it('tells a muted member they were muted and shows the mic as locked', async () => {
    mockedUseSelfHosted.mockReturnValue(guildController({ isHostMuted: true }));
    renderWithVoice(<GuildVoiceScreen />);

    await screen.findByText('A host muted you.');
    expect(screen.getByLabelText('Muted by host')).toBeTruthy();
  });

  it('shows the announcement banner to everyone', async () => {
    mockedUseSelfHosted.mockReturnValue(guildController({ isListenOnly: true, isHostMuted: true }));
    renderWithVoice(<GuildVoiceScreen />);

    await screen.findByText('Announcement — only the owner can speak right now.');
  });
});

describe('Game Voice switch gate', () => {
  beforeEach(async () => {
    await SecureStore.setItemAsync(TOKEN_STORAGE_KEY, 'token-abc');
    mockedVoiceApi.getVoiceConfig.mockResolvedValue({ mode: 'self' });
    mockedUseSelfHosted.mockImplementation((_token: string, room?: string) =>
      controller({
        status: 'connected',
        room: room ?? 'team',
        participants: [{ id: 'p1', name: 'Opponent', isLocallyMuted: false }],
      }),
    );
  });

  it('tells Team Voice the live call is Game Voice, not Team Voice', async () => {
    renderWithVoice(<GameThenTeamOrGuild screen="team" />);

    await screen.findByText('Already In Game Voice');
    expect(screen.queryByText('Already In Team Voice')).toBeNull();
    expect(screen.getByText(/Leave Game Voice first if you want to join Team Voice/)).toBeTruthy();
    expect(screen.getByLabelText('Leave Game Voice and join Team Voice')).toBeTruthy();
    expect(screen.queryByLabelText('Disconnect')).toBeNull();
  });

  it('tells Guild Voice the live call is Game Voice, not Team Voice', async () => {
    renderWithVoice(<GameThenTeamOrGuild screen="guild" />);

    await screen.findByText('Already In Game Voice');
    expect(screen.queryByText('Already In Team Voice')).toBeNull();
    expect(screen.getByText(/Leave Game Voice first if you want to join Guild Voice/)).toBeTruthy();
    expect(screen.getByLabelText('Leave Game Voice and join Guild Voice')).toBeTruthy();
  });
});

