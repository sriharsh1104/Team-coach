import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { GameVoiceBar } from '../GameVoiceBar';
import { useGameVoice } from '../../../games/useGameVoice';
import { ThemeProvider } from '../../../theme/ThemeContext';

jest.mock('../../../games/useGameVoice');
const mockedUseGameVoice = useGameVoice as jest.Mock;

function renderBar(status: 'lobby' | 'playing' | 'finished' = 'playing') {
  render(
    <ThemeProvider>
      <GameVoiceBar roomId="r1" status={status} />
    </ThemeProvider>,
  );
}

describe('GameVoiceBar', () => {
  it('offers to join voice when idle', () => {
    const join = jest.fn();
    mockedUseGameVoice.mockReturnValue({
      controller: null,
      inOtherCall: false,
      autoJoin: true,
      toggleAutoJoin: jest.fn(),
      join,
      leave: jest.fn(),
    });
    renderBar();
    expect(screen.getByText('Join voice')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Join game voice'));
    expect(join).toHaveBeenCalled();
  });

  it("disables the join button and explains why when busy in another call", () => {
    const join = jest.fn();
    mockedUseGameVoice.mockReturnValue({
      controller: null,
      inOtherCall: true,
      autoJoin: true,
      toggleAutoJoin: jest.fn(),
      join,
      leave: jest.fn(),
    });
    renderBar();
    expect(screen.getByText('Busy in another call')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Busy in another voice call'));
    expect(join).not.toHaveBeenCalled();
  });

  it('shows the auto-join toggle state and flips it on tap', () => {
    const toggleAutoJoin = jest.fn();
    mockedUseGameVoice.mockReturnValue({
      controller: null,
      inOtherCall: false,
      autoJoin: false,
      toggleAutoJoin,
      join: jest.fn(),
      leave: jest.fn(),
    });
    renderBar();
    expect(screen.getByText('Auto-join off')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Auto-join voice when a game starts'));
    expect(toggleAutoJoin).toHaveBeenCalled();
  });

  it('lists participants and lets you mute or leave once connected', () => {
    const toggleMute = jest.fn();
    const leave = jest.fn();
    mockedUseGameVoice.mockReturnValue({
      controller: {
        status: 'connected',
        participants: [
          { id: 'me', name: 'Rhea', avatarUrl: null, isSpeaking: true },
          { id: 'them', name: 'Vik', avatarUrl: null, isSpeaking: false },
        ],
        isMuted: false,
        toggleMute,
      },
      inOtherCall: false,
      autoJoin: true,
      toggleAutoJoin: jest.fn(),
      join: jest.fn(),
      leave,
    });
    renderBar();
    expect(screen.getByText('2 in voice')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Mute microphone'));
    expect(toggleMute).toHaveBeenCalled();
    fireEvent.press(screen.getByLabelText('Leave game voice'));
    expect(leave).toHaveBeenCalled();
  });

  it('shows connecting state', () => {
    mockedUseGameVoice.mockReturnValue({
      controller: { status: 'connecting', participants: [], isMuted: false, toggleMute: jest.fn() },
      inOtherCall: false,
      autoJoin: true,
      toggleAutoJoin: jest.fn(),
      join: jest.fn(),
      leave: jest.fn(),
    });
    renderBar();
    expect(screen.getByText('Connecting…')).toBeTruthy();
  });

  it('renders nothing once the game is finished and voice was never joined', () => {
    mockedUseGameVoice.mockReturnValue({
      controller: null,
      inOtherCall: false,
      autoJoin: true,
      toggleAutoJoin: jest.fn(),
      join: jest.fn(),
      leave: jest.fn(),
    });
    renderBar('finished');
    expect(screen.queryByText('Join voice')).toBeNull();
  });
});
