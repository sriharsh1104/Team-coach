import React from 'react';
import { render, screen } from '@testing-library/react-native';
import { ContentCreatorProfileScreen } from '../ContentCreatorProfileScreen';
import * as ccApi from '../../api/contentCreators';

jest.mock('@react-navigation/native', () => {
  const ReactLib = require('react');
  return {
    useFocusEffect: (cb: () => (() => void) | void) => {
      ReactLib.useEffect(cb, []);
    },
  };
});
jest.mock('../../api/contentCreators');
jest.mock('../../ui/toastBus', () => ({ emitToast: jest.fn() }));

const mockedCc = ccApi as jest.Mocked<typeof ccApi>;

const profile: ccApi.ContentCreatorProfile = {
  userId: 'u1',
  name: 'Rhea',
  avatarUrl: null,
  games: ['FREE_FIRE', 'BGMI'],
  addedAt: '2026-01-01T00:00:00.000Z',
  stats: { totalSessions: 3, totalMinutes: 125, avgMinutesPerDay: 40 },
  history: [
    { id: 's1', startedAt: '2026-01-01T10:00:00.000Z', endedAt: '2026-01-01T11:05:00.000Z', durationSec: 3900 },
    { id: 's2', startedAt: '2026-01-02T10:00:00.000Z', endedAt: null, durationSec: null },
  ],
};

function renderScreen() {
  render(
    <ContentCreatorProfileScreen
      navigation={{} as any}
      route={{ params: { userId: 'u1', name: 'Rhea' } } as any}
    />,
  );
}

describe('ContentCreatorProfileScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedCc.emptyCreatorStats.mockImplementation(() => ({
      totalSessions: 0,
      totalMinutes: 0,
      avgMinutesPerDay: 0,
      perPlatform: {
        youtube: { totalSessions: 0, totalMinutes: 0 },
        twitch: { totalSessions: 0, totalMinutes: 0 },
        kick: { totalSessions: 0, totalMinutes: 0 },
      },
    }));
    mockedCc.normalizeCreatorStats.mockImplementation((stats) => ({
      totalSessions: Number(stats?.totalSessions) || 0,
      totalMinutes: Number(stats?.totalMinutes) || 0,
      avgMinutesPerDay: Number(stats?.avgMinutesPerDay) || 0,
      perPlatform: {
        youtube: { totalSessions: 0, totalMinutes: 0 },
        twitch: { totalSessions: 0, totalMinutes: 0 },
        kick: { totalSessions: 0, totalMinutes: 0 },
        ...stats?.perPlatform,
      },
    }));
    mockedCc.getContentCreatorProfile.mockResolvedValue(profile);
  });

  it('shows the stats summary and the full history', async () => {
    renderScreen();

    await screen.findByText('Rhea');
    expect(screen.getByText('3')).toBeTruthy(); // times live
    expect(screen.getByText('2h 5m')).toBeTruthy(); // total live time
    expect(screen.getByText('40m')).toBeTruthy(); // avg / active day
    expect(screen.getByText('Still live')).toBeTruthy(); // in-progress session
  });

  it('fetches the right creator by userId', async () => {
    renderScreen();
    await screen.findByText('Rhea');
    expect(mockedCc.getContentCreatorProfile).toHaveBeenCalledWith('u1');
  });
});
