import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { GameVoiceBar } from '../GameVoiceBar';
import { useGameVoice } from '../../../games/useGameVoice';
import { ThemeProvider } from '../../../theme/ThemeContext';

jest.mock('../../../games/useGameVoice');
const mockedUseGameVoice = useGameVoice as jest.Mock;

function baseVoice(overrides: Record<string, unknown> = {}) {
  return {
    controller: null,
    inOtherCall: false,
    autoJoin: true,
    toggleAutoJoin: jest.fn(),
    join: jest.fn(),
    leave: jest.fn(),
    live: true,
    ...overrides,
  };
}

function renderBar(status: 'lobby' | 'playing' | 'finished' = 'playing') {
  render(
    <ThemeProvider>
      <GameVoiceBar roomId="r1" status={status} />
    </ThemeProvider>,
  );
}

describe('GameVoiceBar', () => {
  it('offers to join game voice when idle during a live match', () => {
    const join = jest.fn();
    mockedUseGameVoice.mockReturnValue(baseVoice({ join }));
    renderBar();
    expect(screen.getByText('Join game voice')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Join game voice'));
    expect(join).toHaveBeenCalled();
  });

  it("disables the join button and explains why when busy in another call", () => {
    const join = jest.fn();
    mockedUseGameVoice.mockReturnValue(baseVoice({ inOtherCall: true, join }));
    renderBar();
    expect(screen.getByText('Busy in another call')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Busy in another voice call'));
    expect(join).not.toHaveBeenCalled();
  });

  it('shows the auto-join toggle state and flips it on tap', () => {
    const toggleAutoJoin = jest.fn();
    mockedUseGameVoice.mockReturnValue(
      baseVoice({ autoJoin: false, toggleAutoJoin }),
    );
    renderBar();
    expect(screen.getByText('Auto-join off')).toBeTruthy();
    fireEvent.press(
      screen.getByLabelText('Auto-join game voice when a match starts'),
    );
    expect(toggleAutoJoin).toHaveBeenCalled();
  });

  it('lists participants and lets you mute or leave once connected', () => {
    const toggleMute = jest.fn();
    const leave = jest.fn();
    mockedUseGameVoice.mockReturnValue(
      baseVoice({
        controller: {
          status: 'connected',
          participants: [
            { id: 'me', name: 'Rhea', avatarUrl: null, isSpeaking: true },
            { id: 'them', name: 'Vik', avatarUrl: null, isSpeaking: false },
          ],
          isMuted: false,
          toggleMute,
        },
        leave,
      }),
    );
    renderBar();
    expect(screen.getByText('2 in voice')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Mute microphone'));
    expect(toggleMute).toHaveBeenCalled();
    fireEvent.press(screen.getByLabelText('Leave game voice'));
    expect(leave).toHaveBeenCalled();
  });

  it('shows connecting state', () => {
    mockedUseGameVoice.mockReturnValue(
      baseVoice({
        controller: {
          status: 'connecting',
          participants: [],
          isMuted: false,
          toggleMute: jest.fn(),
        },
      }),
    );
    renderBar();
    expect(screen.getByText('Connecting…')).toBeTruthy();
  });

  it('renders nothing in the lobby or after the match ends', () => {
    mockedUseGameVoice.mockReturnValue(baseVoice({ live: false }));
    renderBar('lobby');
    expect(screen.queryByText('Join game voice')).toBeNull();
    renderBar('finished');
    expect(screen.queryByText('Join game voice')).toBeNull();
  });
});
