import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { PersonalSpaceScreen } from '../PersonalSpaceScreen';
import * as usersApi from '../../api/users';
import { ThemeProvider } from '../../theme/ThemeContext';

jest.mock('../../api/users');
jest.mock('../../ui/toastBus', () => ({ emitToast: jest.fn() }));

const mockedUsersApi = usersApi as jest.Mocked<typeof usersApi>;

const link = {
  id: 'link-1',
  label: 'My Drive',
  url: 'https://drive.example.com/folder',
  sortOrder: 0,
};

function renderScreen() {
  return render(
    <ThemeProvider>
      <PersonalSpaceScreen />
    </ThemeProvider>,
  );
}

describe('PersonalSpaceScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedUsersApi.listPersonalLinks.mockResolvedValue([link]);
  });

  it('lists saved links', async () => {
    renderScreen();
    expect(await screen.findByText('My Drive')).toBeTruthy();
    expect(screen.getByText(link.url)).toBeTruthy();
  });

  it('shows an empty hint when nothing is saved yet', async () => {
    mockedUsersApi.listPersonalLinks.mockResolvedValue([]);
    renderScreen();
    expect(await screen.findByText(/Nothing saved yet/)).toBeTruthy();
  });

  it('adds a new link through the Add Link modal', async () => {
    mockedUsersApi.listPersonalLinks
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([link]);
    mockedUsersApi.addPersonalLink.mockResolvedValue(link);

    renderScreen();
    await screen.findByText(/Nothing saved yet/);

    fireEvent.press(screen.getByLabelText('Add a link'));
    fireEvent.changeText(
      screen.getByPlaceholderText('Label (e.g. My Drive)'),
      'My Drive',
    );
    fireEvent.changeText(
      screen.getByPlaceholderText('https://…'),
      'drive.example.com/folder',
    );
    await act(async () => fireEvent.press(screen.getByText('Save')));

    expect(mockedUsersApi.addPersonalLink).toHaveBeenCalledWith(
      'My Drive',
      'https://drive.example.com/folder',
    );
    await waitFor(() => expect(screen.getByText('My Drive')).toBeTruthy());
  });

  it('removes a link', async () => {
    mockedUsersApi.removePersonalLink.mockResolvedValue(undefined as any);
    renderScreen();
    await screen.findByText('My Drive');

    fireEvent.press(screen.getByLabelText('Remove My Drive'));

    await waitFor(() =>
      expect(mockedUsersApi.removePersonalLink).toHaveBeenCalledWith('link-1'),
    );
    expect(screen.queryByText('My Drive')).toBeNull();
  });
});
