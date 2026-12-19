import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { StatusScreen } from '../StatusScreen';
import { useAuth } from '../../auth/AuthContext';
import * as statusApi from '../../api/status';
import { ThemeProvider } from '../../theme/ThemeContext';

jest.mock('@react-navigation/native', () => {
  const ReactLib = require('react');
  return {
    useFocusEffect: (cb: () => (() => void) | void) => {
      ReactLib.useEffect(cb, []);
    },
  };
});
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('../../auth/AuthContext');
jest.mock('../../api/status');
jest.mock('../../ui/toastBus', () => ({ emitToast: jest.fn() }));
jest.mock('../../ui/confirmAsync', () => ({
  confirmAsync: jest.fn(async () => true),
}));

const mockedUseAuth = useAuth as jest.Mock;
const mockedStatus = statusApi as jest.Mocked<typeof statusApi>;

const pal = {
  userId: 'u2',
  name: 'Pal',
  avatarUrl: null,
  text: 'Scrim at 9',
  imageUrl: null,
  createdAt: '2026-12-19T10:00:00.000Z',
  expiresAt: '2026-12-20T10:00:00.000Z',
  mine: false,
};

function renderScreen() {
  return render(
    <ThemeProvider>
      <StatusScreen />
    </ThemeProvider>,
  );
}

describe('StatusScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedUseAuth.mockReturnValue({
      user: { name: 'Me', avatarUrl: null },
    });
    mockedStatus.listOrgStatuses.mockResolvedValue({ mine: null, others: [pal] });
  });

  it('keeps the hub blank until + opens the composer', async () => {
    renderScreen();

    await waitFor(() => expect(screen.getAllByText('Pal').length).toBeGreaterThan(0));
    expect(screen.getByText('Scrim at 9')).toBeTruthy();
    expect(screen.queryByPlaceholderText('Leave a line for the squad')).toBeNull();
    expect(screen.queryByText('Share Status')).toBeNull();
    expect(screen.queryByText('Add Photo')).toBeNull();

    fireEvent.press(screen.getByLabelText('Add status'));

    expect(await screen.findByPlaceholderText('Leave a line for the squad')).toBeTruthy();
    expect(screen.getByText('Add Photo')).toBeTruthy();
    expect(screen.getByText('Share Status')).toBeTruthy();
  });

  it('lists other org statuses under Org Updates', async () => {
    renderScreen();

    await waitFor(() => expect(mockedStatus.listOrgStatuses).toHaveBeenCalled());
    expect(screen.getByText('Org Updates')).toBeTruthy();
    expect(screen.getAllByText('Pal').length).toBeGreaterThan(0);
    expect(screen.getByText('Scrim at 9')).toBeTruthy();
  });
});
