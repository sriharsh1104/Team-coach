import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { ContentCreatorsScreen } from '../ContentCreatorsScreen';
import { useAuth } from '../../auth/AuthContext';
import * as ccApi from '../../api/contentCreators';

jest.mock('@react-navigation/native', () => {
  const ReactLib = require('react');
  return {
    useFocusEffect: (cb: () => (() => void) | void) => {
      ReactLib.useEffect(cb, []);
    },
  };
});
jest.mock('../../auth/AuthContext');
jest.mock('../../api/contentCreators');
jest.mock('../../ui/toastBus', () => ({ emitToast: jest.fn() }));

const mockedUseAuth = useAuth as jest.Mock;
const mockedCc = ccApi as jest.Mocked<typeof ccApi>;
const navigation = { navigate: jest.fn() } as any;

const rows: ccApi.ContentCreatorRow[] = [
  {
    id: 'cc1',
    userId: 'u1',
    name: 'Rhea',
    avatarUrl: null,
    games: ['FREE_FIRE'],
    addedAt: '2026-01-01T00:00:00.000Z',
    stats: { totalSessions: 5, totalMinutes: 125, avgMinutesPerDay: 40 },
  },
];

function renderScreen() {
  render(<ContentCreatorsScreen navigation={navigation} route={{} as any} />);
}

describe('ContentCreatorsScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedCc.listContentCreators.mockResolvedValue(rows);
  });

  it('shows the content creator list with their stats', async () => {
    mockedUseAuth.mockReturnValue({ org: { isOwner: false } });
    renderScreen();

    await screen.findByText('Rhea');
    expect(screen.getByText('5')).toBeTruthy(); // total lives
    expect(mockedCc.listContentCreators).toHaveBeenCalledWith(undefined);
  });

  it('re-queries narrowed to one game when picked from the filter dropdown', async () => {
    mockedUseAuth.mockReturnValue({ org: { isOwner: false } });
    renderScreen();
    await screen.findByText('Rhea');

    fireEvent.press(
      screen.getByLabelText('Filter by game, currently All'),
    );
    fireEvent.press(screen.getByLabelText('BGMI'));
    await waitFor(() =>
      expect(mockedCc.listContentCreators).toHaveBeenCalledWith('BGMI'),
    );
  });

  it('opens a creator’s profile when their row is tapped', async () => {
    mockedUseAuth.mockReturnValue({ org: { isOwner: false } });
    renderScreen();
    await screen.findByText('Rhea');

    fireEvent.press(screen.getByLabelText("Rhea's content creator profile"));
    expect(navigation.navigate).toHaveBeenCalledWith('ContentCreatorProfile', {
      userId: 'u1',
      name: 'Rhea',
    });
  });

  it('only the owner gets the Add control', async () => {
    mockedUseAuth.mockReturnValue({ org: { isOwner: false } });
    renderScreen();
    await screen.findByText('Rhea');
    expect(screen.queryByLabelText('Add content creator')).toBeNull();
  });

  it('shows Add for the owner', async () => {
    mockedUseAuth.mockReturnValue({ org: { isOwner: true } });
    renderScreen();
    await screen.findByText('Rhea');
    expect(screen.getByLabelText('Add content creator')).toBeTruthy();
  });

  it('shows an empty state once nobody is a content creator yet', async () => {
    mockedCc.listContentCreators.mockResolvedValue([]);
    mockedUseAuth.mockReturnValue({ org: { isOwner: false } });
    renderScreen();
    expect(await screen.findByText(/No content creators here yet/i)).toBeTruthy();
  });
});
