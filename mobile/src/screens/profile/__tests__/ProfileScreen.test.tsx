import React from 'react';
import { Alert } from 'react-native';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react-native';
import * as Clipboard from 'expo-clipboard';
import { ProfileScreen } from '../ProfileScreen';
import * as usersApi from '../../../api/users';
import { useAuth } from '../../../auth/AuthContext';

jest.mock('../../../api/users');
jest.mock('../../../auth/AuthContext');
const mockedUsersApi = usersApi as jest.Mocked<typeof usersApi>;
const mockedUseAuth = useAuth as jest.Mock;

const baseProfile = {
  id: 'user-1',
  name: 'Player 1',
  avatarUrl: null,
  roles: ['IGL'],
  inGameName: 'ShadowStrike',
  inGameUid: '5123456789',
  primaryGame: 'FREE_FIRE' as const,
  phone: '+919999999999',
  whatsappUrl: null,
  instagramUrl: null,
  discordUrl: 'https://discord.gg/example',
  youtubeUrl: null,
  kickUrl: null,
  devices: [{ id: 'device-1', name: 'Main rig', model: 'ROG Phone 8' }],
  role: 'COACH' as const,
  isOwner: true,
};

const mockRefreshUser = jest.fn();
const mockLogout = jest.fn();

function goToGameTab() {
  fireEvent.press(screen.getByText('Game'));
}

function goToDevicesTab() {
  fireEvent.press(screen.getByText('Devices'));
}

function goToSocialTab() {
  fireEvent.press(screen.getByText('Social'));
}

async function enterEditMode() {
  await screen.findByText('Edit');
  await act(async () => {
    fireEvent.press(screen.getByText('Edit'));
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  mockedUsersApi.getMyProfile.mockResolvedValue(baseProfile);
  mockedUseAuth.mockReturnValue({
    refreshUser: mockRefreshUser,
    logout: mockLogout,
    user: { email: 'player1@example.com' },
  });
});

describe('ProfileScreen', () => {
  describe('User Profile tab (default, non-mustComplete)', () => {
    it('shows a read-only view first — name, org role badge, email, phone — with its own Edit button', async () => {
      render(<ProfileScreen />);

      await screen.findByText('Coach (Owner)');
      expect(screen.getAllByText('Player 1').length).toBeGreaterThan(0);
      expect(screen.getByText('player1@example.com')).toBeTruthy();
      expect(screen.getByText('+919999999999')).toBeTruthy();
      expect(screen.getByText('Edit')).toBeTruthy();
      expect(screen.queryByText('Name *')).toBeNull();
    });

    it('Settings → Edit opens the form directly (no second Edit tap)', async () => {
      render(<ProfileScreen route={{ params: { edit: true } }} />);

      await screen.findByText('Name *');
      expect(screen.getByDisplayValue('Player 1')).toBeTruthy();
      expect(screen.queryByText('Edit')).toBeNull();
    });

    it('pressing Edit shows the name input and the signup email (phone verify temporarily off)', async () => {
      render(<ProfileScreen />);
      await enterEditMode();

      expect(screen.getByDisplayValue('Player 1')).toBeTruthy();
      expect(screen.getByText('player1@example.com')).toBeTruthy();
      expect(screen.queryByText('Verify on Telegram')).toBeNull();
      expect(screen.getByText('+919999999999')).toBeTruthy();
    });

    it('saves only the name (phone is never sent from this form), then returns to the view', async () => {
      mockedUsersApi.updateMyProfile.mockResolvedValue({ ...baseProfile, name: 'New Name' });
      render(<ProfileScreen />);
      await enterEditMode();

      fireEvent.changeText(screen.getByDisplayValue('Player 1'), 'New Name');
      await act(async () => {
        fireEvent.press(screen.getByText('Save'));
      });

      expect(mockedUsersApi.updateMyProfile).toHaveBeenCalledWith({
        name: 'New Name',
      });
      await waitFor(() => expect(screen.getByText('Edit')).toBeTruthy());
      expect(screen.queryByText('Name *')).toBeNull();
    });

    it('blocks saving an empty name', async () => {
      render(<ProfileScreen />);
      await enterEditMode();

      fireEvent.changeText(screen.getByDisplayValue('Player 1'), '');
      await act(async () => {
        fireEvent.press(screen.getByText('Save'));
      });

      expect(mockedUsersApi.updateMyProfile).not.toHaveBeenCalled();
    });

    it('shows an error alert when save fails', async () => {
      mockedUsersApi.updateMyProfile.mockRejectedValue({
        response: { data: { message: 'Invalid name' } },
      });
      render(<ProfileScreen />);
      await enterEditMode();

      await act(async () => {
        fireEvent.press(screen.getByText('Save'));
      });

      await screen.findByText('Invalid name');
    });
  });

  // TODO(phone-verify): restore Telegram phone verification UI tests when re-enabled.
  describe('Phone via Telegram (temporarily disabled)', () => {
    it('does not show the Telegram verify button while phone verify is off', async () => {
      mockedUsersApi.getMyProfile.mockResolvedValue({ ...baseProfile, phone: null });
      render(<ProfileScreen />);
      await enterEditMode();
      expect(screen.queryByText('Verify on Telegram')).toBeNull();
      expect(screen.queryByLabelText('Phone number')).toBeNull();
    });
  });

  describe('Game Profile tab', () => {
    async function enterGameEditMode() {
      await screen.findByText('Coach (Owner)');
      goToGameTab();
      await act(async () => {
        fireEvent.press(screen.getByText('Edit'));
      });
      await screen.findByText('Role');
    }

    it('shows a read-only view with IGN/UID and its own Edit button (devices live on Devices tab)', async () => {
      render(<ProfileScreen />);
      await screen.findByText('Coach (Owner)');
      goToGameTab();

      expect(screen.getByText('ShadowStrike')).toBeTruthy();
      expect(screen.getByText('5123456789')).toBeTruthy();
      expect(screen.queryByText('Main rig — ROG Phone 8')).toBeNull();
      expect(screen.getByText('Edit')).toBeTruthy();
      expect(screen.queryByText('Role')).toBeNull();
    });

    it('pressing Edit reveals the editable form, pre-filled from the current profile', async () => {
      render(<ProfileScreen />);
      await enterGameEditMode();

      expect(screen.getByDisplayValue('ShadowStrike')).toBeTruthy();
      expect(screen.getByDisplayValue('5123456789')).toBeTruthy();
      expect(screen.getByText('Primary rusher')).toBeTruthy();
      expect(screen.getByText('Grenadier/support')).toBeTruthy();
      expect(screen.queryByText('Add Device')).toBeNull();
    });

    it('UID field keeps digits only', async () => {
      render(<ProfileScreen />);
      await enterGameEditMode();

      fireEvent.changeText(
        screen.getByPlaceholderText('Your in-game UID'),
        'AB12-34cd',
      );
      expect(screen.getByDisplayValue('1234')).toBeTruthy();
    });

    it('copies the IGN field value when its Copy button is pressed', async () => {
      render(<ProfileScreen />);
      await enterGameEditMode();

      const copyButtons = screen.getAllByLabelText('Copy');
      await act(async () => {
        fireEvent.press(copyButtons[0]); // IGN is the first copy row
      });

      expect(Clipboard.setStringAsync).toHaveBeenCalledWith('ShadowStrike');
    });

    it('saves with roles toggled via upsertGameProfile, then returns to the view', async () => {
      mockedUsersApi.upsertGameProfile.mockResolvedValue(baseProfile);
      render(<ProfileScreen />);
      await enterGameEditMode();

      fireEvent.press(screen.getByText('Sniper')); // replaces IGL — one role only
      await act(async () => {
        fireEvent.press(screen.getByText('Save'));
      });

      expect(mockedUsersApi.upsertGameProfile).toHaveBeenCalledWith({
        game: 'FREE_FIRE',
        role: 'SNIPER',
        inGameName: 'ShadowStrike',
        inGameUid: '5123456789',
      });
      await waitFor(() => expect(screen.getByText('Edit')).toBeTruthy());
      expect(screen.queryByText('Role')).toBeNull();
    });

    it('shows an error alert when save fails', async () => {
      mockedUsersApi.upsertGameProfile.mockRejectedValue({
        response: { data: { message: 'Invalid role' } },
      });
      render(<ProfileScreen />);
      await enterGameEditMode();

      await act(async () => {
        fireEvent.press(screen.getByText('Save'));
      });

      await screen.findByText('Invalid role');
    });

    it('blocks Save until both IGN and UID are filled', async () => {
      mockedUsersApi.getMyProfile.mockResolvedValue({
        ...baseProfile,
        inGameName: null,
        inGameUid: null,
        roles: [],
      });
      mockedUsersApi.upsertGameProfile.mockResolvedValue(baseProfile);
      render(<ProfileScreen />);
      await enterGameEditMode();

      await act(async () => {
        fireEvent.press(screen.getByText('Save'));
      });
      expect(mockedUsersApi.upsertGameProfile).not.toHaveBeenCalled();

      fireEvent.changeText(
        screen.getByPlaceholderText('Your in-game name'),
        'ShadowStrike',
      );
      fireEvent.changeText(
        screen.getByPlaceholderText('Your in-game UID'),
        '5123456789',
      );
      await act(async () => {
        fireEvent.press(screen.getByText('Save'));
      });
      expect(mockedUsersApi.upsertGameProfile).toHaveBeenCalled();
    });

    it('locks the game picker after primaryGame is set', async () => {
      render(<ProfileScreen />);
      await enterGameEditMode();

      expect(
        screen.getByText(/Locked after signup|Ask your team owner/i),
      ).toBeTruthy();
      await act(async () => {
        fireEvent.press(screen.getByText('BGMI'));
      });
      // Still on Free Fire — chip press is a no-op when locked.
      expect(screen.getByPlaceholderText('Your in-game name')).toBeTruthy();
      expect(mockedUsersApi.upsertGameProfile).not.toHaveBeenCalled();
    });

    it('lets a new signup pick BGMI once before the primary is locked', async () => {
      const incomplete = {
        ...baseProfile,
        primaryGame: null,
        inGameName: null,
        inGameUid: null,
        roles: [],
        gameProfiles: [],
      };
      mockedUsersApi.getMyProfile.mockResolvedValue(incomplete);
      mockedUsersApi.updateMyProfile.mockResolvedValue(incomplete);
      mockedUsersApi.upsertGameProfile.mockResolvedValue({
        ...baseProfile,
        primaryGame: 'BGMI',
        inGameName: 'BG-Shadow',
        inGameUid: '111222333',
        roles: ['ASSAULTER'],
        gameProfiles: [
          {
            game: 'BGMI',
            inGameName: 'BG-Shadow',
            inGameUid: '111222333',
            role: 'ASSAULTER',
          },
        ],
      });
      render(<ProfileScreen mustComplete />);
      await screen.findByText('Name *');
      await act(async () => {
        fireEvent.press(screen.getByText('Continue'));
      });
      await screen.findByText('Role');

      fireEvent.press(screen.getByText('BGMI'));
      fireEvent.changeText(
        screen.getByPlaceholderText('Your in-game name'),
        'BG-Shadow',
      );
      fireEvent.changeText(
        screen.getByPlaceholderText('Your in-game UID'),
        '111222333',
      );
      fireEvent.press(screen.getByText('Assaulter'));
      await act(async () => {
        fireEvent.press(screen.getByText('Continue'));
      });

      expect(mockedUsersApi.upsertGameProfile).toHaveBeenCalledWith({
        game: 'BGMI',
        role: 'ASSAULTER',
        inGameName: 'BG-Shadow',
        inGameUid: '111222333',
      });
    });
  });

  describe('Devices Profile tab', () => {
    it('shows device list plus add inputs immediately (no Edit gate)', async () => {
      render(<ProfileScreen />);
      await screen.findByText('Coach (Owner)');
      goToDevicesTab();

      expect(screen.getByText('Main rig — ROG Phone 8')).toBeTruthy();
      expect(screen.getByText('Add Device')).toBeTruthy();
      expect(screen.getByPlaceholderText('Device name (e.g. Main rig)')).toBeTruthy();
      expect(
        screen.getByPlaceholderText('Device model (e.g. ROG Phone 8)'),
      ).toBeTruthy();
      expect(screen.getByLabelText('Remove Main rig')).toBeTruthy();
      expect(screen.queryByText('Edit')).toBeNull();
    });

    it('lets you add and remove devices from the open form', async () => {
      mockedUsersApi.addDevice.mockResolvedValue({
        id: 'device-2',
        name: 'Backup',
        model: 'iPhone 15',
      });
      mockedUsersApi.removeDevice.mockResolvedValue(undefined as any);
      mockedUsersApi.getMyProfile
        .mockResolvedValueOnce(baseProfile)
        .mockResolvedValueOnce({
          ...baseProfile,
          devices: [...baseProfile.devices, { id: 'device-2', name: 'Backup', model: 'iPhone 15' }],
        })
        .mockResolvedValueOnce({
          ...baseProfile,
          devices: [{ id: 'device-2', name: 'Backup', model: 'iPhone 15' }],
        });

      render(<ProfileScreen />);
      await screen.findByText('Coach (Owner)');
      goToDevicesTab();
      await screen.findByText('Add Device');

      await act(async () => {
        fireEvent.press(screen.getByText('Add Device'));
      });
      expect(mockedUsersApi.addDevice).not.toHaveBeenCalled();

      fireEvent.changeText(screen.getByPlaceholderText('Device name (e.g. Main rig)'), 'Backup');
      fireEvent.changeText(screen.getByPlaceholderText('Device model (e.g. ROG Phone 8)'), 'iPhone 15');
      await act(async () => {
        fireEvent.press(screen.getByText('Add Device'));
      });

      expect(mockedUsersApi.addDevice).toHaveBeenCalledWith('Backup', 'iPhone 15');
      await waitFor(() => expect(screen.getByText('Backup — iPhone 15')).toBeTruthy());

      await act(async () => {
        fireEvent.press(screen.getByLabelText('Remove Main rig'));
      });
      expect(mockedUsersApi.removeDevice).toHaveBeenCalledWith('device-1');
    });
  });

  describe('Social Profile tab', () => {
    async function enterSocialEditMode() {
      await screen.findByText('Coach (Owner)');
      goToSocialTab();
      await act(async () => {
        fireEvent.press(screen.getByText('Edit'));
      });
      await screen.findByText('WhatsApp');
    }

    it('shows a read-only view with the social links and its own Edit button', async () => {
      render(<ProfileScreen />);
      await screen.findByText('Coach (Owner)');
      goToSocialTab();

      expect(screen.getByText('https://discord.gg/example')).toBeTruthy();
      expect(screen.getByText('Edit')).toBeTruthy();
      // Labels always show (even when not editing) — confirmed by checking
      // we're not accidentally in the edit form (no input placeholder).
      expect(screen.getByText('WhatsApp')).toBeTruthy();
      expect(screen.queryByPlaceholderText('WhatsApp URL')).toBeNull();
    });

    it('shows every platform label blank (not a "not set" message) when no social links are set yet', async () => {
      mockedUsersApi.getMyProfile.mockResolvedValue({
        ...baseProfile,
        whatsappUrl: null,
        instagramUrl: null,
        discordUrl: null,
        youtubeUrl: null,
        kickUrl: null,
      });
      render(<ProfileScreen />);
      await screen.findByText('Coach (Owner)');
      goToSocialTab();

      expect(screen.getByText('WhatsApp')).toBeTruthy();
      expect(screen.getByText('Instagram')).toBeTruthy();
      expect(screen.getByText('Discord')).toBeTruthy();
      expect(screen.getByText('YouTube')).toBeTruthy();
      expect(screen.queryByText('No social links set yet')).toBeNull();
    });

    it('pressing Edit reveals the social link inputs, pre-filled', async () => {
      render(<ProfileScreen />);
      await enterSocialEditMode();

      expect(screen.getByDisplayValue('https://discord.gg/example')).toBeTruthy();
    });

    it('saves only the social fields, with empty ones sent as undefined, then returns to the view', async () => {
      mockedUsersApi.updateMyProfile.mockResolvedValue(baseProfile);
      render(<ProfileScreen />);
      await enterSocialEditMode();

      await act(async () => {
        fireEvent.press(screen.getByText('Save'));
      });

      expect(mockedUsersApi.updateMyProfile).toHaveBeenCalledWith({
        whatsappUrl: undefined,
        instagramUrl: undefined,
        discordUrl: 'https://discord.gg/example',
        youtubeUrl: undefined,
        kickUrl: undefined,
      });
      await waitFor(() => expect(screen.getByText('Edit')).toBeTruthy());
      expect(screen.queryByPlaceholderText('WhatsApp URL')).toBeNull();
    });

    it('shows an error alert when save fails', async () => {
      mockedUsersApi.updateMyProfile.mockRejectedValue({
        response: { data: { message: 'Invalid URL' } },
      });
      render(<ProfileScreen />);
      await enterSocialEditMode();

      await act(async () => {
        fireEvent.press(screen.getByText('Save'));
      });

      await screen.findByText('Invalid URL');
    });
  });

  describe('mustComplete mode (forced post-login gate)', () => {
    it('starts both tabs directly in the editable form — no view-mode/Edit button', async () => {
      render(<ProfileScreen mustComplete />);
      await screen.findByText('Name *');

      expect(screen.queryByText('Edit')).toBeNull();
      expect(screen.getByText('Continue')).toBeTruthy();

      expect(screen.getByLabelText('Log Out')).toBeTruthy();

      goToGameTab();
      await screen.findByText('Role');
      expect(screen.queryByText('Edit')).toBeNull();
      expect(screen.getByText('Continue')).toBeTruthy();
      expect(screen.queryByText('My Devices')).toBeNull();
    });

    it('lets an unfinished signup log out without completing the profile', async () => {
      render(<ProfileScreen mustComplete />);
      await screen.findByLabelText('Log Out');
      await act(async () => {
        fireEvent.press(screen.getByLabelText('Log Out'));
      });
      expect(mockLogout).toHaveBeenCalled();
    });

    it('lets a new user Continue past the User tab without any phone', async () => {
      const noPhone = {
        ...baseProfile,
        inGameName: null,
        inGameUid: null,
        primaryGame: null,
        phone: null,
        phoneVerifiedAt: null,
      };
      mockedUsersApi.getMyProfile.mockResolvedValue(noPhone);
      mockedUsersApi.updateMyProfile.mockResolvedValue(noPhone);
      render(<ProfileScreen mustComplete />);
      await screen.findByText('Name *');

      expect(screen.queryByText('Verify on Telegram')).toBeNull();
      await act(async () => {
        fireEvent.press(screen.getByText('Continue'));
      });
      expect(mockedUsersApi.updateMyProfile).toHaveBeenCalledWith({ name: 'Player 1' });
      await screen.findByText('Role');
    });

    it('does not call refreshUser until BOTH tabs satisfy the required fields', async () => {
      // No phone at all; IGN/UID still missing; primary not chosen yet.
      mockedUsersApi.getMyProfile.mockResolvedValue({
        ...baseProfile,
        primaryGame: null,
        inGameName: null,
        inGameUid: null,
        roles: [],
        phone: null,
      });
      mockedUsersApi.updateMyProfile.mockResolvedValue({
        ...baseProfile,
        primaryGame: null,
        inGameName: null,
        inGameUid: null,
        roles: [],
        phone: null,
      });
      render(<ProfileScreen mustComplete />);
      await screen.findByText('Name *');

      // Saving the User tab alone isn't enough — IGN/UID still empty.
      await act(async () => {
        fireEvent.press(screen.getByText('Continue'));
      });
      expect(mockedUsersApi.updateMyProfile).toHaveBeenCalledWith({
        name: 'Player 1',
      });
      expect(mockRefreshUser).not.toHaveBeenCalled();
      // Auto-advance to Game profile after User Continue.
      await screen.findByText('Role');
      expect(
        screen.getByText(/Pick your game once/i),
      ).toBeTruthy();

      // Completing the chosen game (IGN + UID) satisfies isProfileComplete.
      mockedUsersApi.upsertGameProfile.mockResolvedValue({
        ...baseProfile,
        phone: null,
      });
      fireEvent.changeText(screen.getByPlaceholderText('Your in-game name'), 'ShadowStrike');
      fireEvent.changeText(screen.getByPlaceholderText('Your in-game UID'), '5123456789');
      await act(async () => {
        fireEvent.press(screen.getByText('Continue'));
      });

      expect(mockedUsersApi.upsertGameProfile).toHaveBeenCalledWith({
        game: 'FREE_FIRE',
        role: null,
        inGameName: 'ShadowStrike',
        inGameUid: '5123456789',
      });
      expect(mockRefreshUser).toHaveBeenCalledTimes(1);
      expect(screen.queryByText(/^Saved/)).toBeNull();
    });
  });
});
