import React from 'react';
import { NavigationContainer } from '@react-navigation/native';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { CallHistoryScreen } from '../CallHistoryScreen';
import * as voiceApi from '../../../api/voice';
import { ThemeProvider } from '../../../theme/ThemeContext';
import { beginOutgoingDirectCall } from '../../../voice/directCallSession';

jest.mock('../../../api/voice', () => ({
  getDirectCallHistory: jest.fn(),
}));

jest.mock('../../../voice/directCallSession', () => ({
  beginOutgoingDirectCall: jest.fn(),
}));

const mockedVoice = voiceApi as jest.Mocked<typeof voiceApi>;
const mockedBegin = beginOutgoingDirectCall as jest.MockedFunction<
  typeof beginOutgoingDirectCall
>;

const missed = {
  id: 'call-1',
  peerId: 'peer-1',
  peerName: 'Riya',
  peerAvatarUrl: null,
  video: false,
  outgoing: false,
  status: 'missed',
  startedAt: '2026-12-28T10:00:00.000Z',
  answeredAt: null,
  endedAt: '2026-12-28T10:00:40.000Z',
  durationSec: 0,
};

function renderHistory() {
  return render(
    <SafeAreaProvider>
      <ThemeProvider>
        <NavigationContainer>
          <CallHistoryScreen />
        </NavigationContainer>
      </ThemeProvider>
    </SafeAreaProvider>,
  );
}

describe('CallHistoryScreen', () => {
  beforeEach(() => {
    mockedVoice.getDirectCallHistory.mockReset();
    mockedBegin.mockReset();
  });

  it('shows missed calls and lets the user call back', async () => {
    mockedVoice.getDirectCallHistory.mockResolvedValue([missed]);
    renderHistory();

    expect(await screen.findByText('Riya')).toBeTruthy();
    expect(screen.getByText(/Missed Call/)).toBeTruthy();

    fireEvent.press(screen.getByLabelText('Call Riya'));
    await waitFor(() =>
      expect(mockedBegin).toHaveBeenCalledWith({
        id: 'peer-1',
        name: 'Riya',
        avatarUrl: null,
        video: false,
      }),
    );
  });

  it('shows an empty state when there are no calls yet', async () => {
    mockedVoice.getDirectCallHistory.mockResolvedValue([]);
    renderHistory();
    expect(
      await screen.findByText('No calls yet. Start a 1-on-1 call from a DM.'),
    ).toBeTruthy();
  });
});
