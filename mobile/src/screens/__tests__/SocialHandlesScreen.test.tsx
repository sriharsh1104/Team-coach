import React from 'react';
import { Alert, Linking } from 'react-native';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react-native';
import { SocialHandlesScreen } from '../SocialHandlesScreen';

jest.mock('@react-navigation/native', () => {
  const ReactLib = require('react');
  return {
    useFocusEffect: (cb: () => void | (() => void)) => {
      ReactLib.useEffect(() => {
        const cleanup = cb();
        return typeof cleanup === 'function' ? cleanup : undefined;
      }, [cb]);
    },
  };
});

const navigation = { navigate: jest.fn(), goBack: jest.fn() } as any;

const sacredHandles = {
  contactEmail: 'sacredesportsss@gmail.com',
  instagramUrl: 'https://www.instagram.com/sacredesportss',
  discordUrl: 'https://discord.gg/mUES4kcAE',
  youtubeUrl: 'https://www.youtube.com/channel/UC_SatA-81Ycr3gpQnqRix3g',
  kickUrl: 'https://kick.com/sacred-esports',
  telegramUrl: 'https://t.me/Sacredesports',
};

jest.mock('../../api/org', () => ({
  getMyOrg: jest.fn(),
  updateOrgSocialHandles: jest.fn(),
}));

jest.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({
    org: { name: 'Sacred Esports', isOwner: true },
  }),
}));

const orgApi = jest.requireMock('../../api/org') as {
  getMyOrg: jest.Mock;
  updateOrgSocialHandles: jest.Mock;
};

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  jest.spyOn(Linking, 'canOpenURL').mockResolvedValue(true);
  jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined as any);
  orgApi.getMyOrg.mockResolvedValue({
    name: 'Sacred Esports',
    isOwner: true,
    socialHandles: sacredHandles,
  });
});

describe('SocialHandlesScreen', () => {
  it('loads this org’s handles (Sacred seeded) with QR chips', async () => {
    render(<SocialHandlesScreen navigation={navigation} route={{} as any} />);

    await waitFor(() => {
      expect(screen.getByText('Email')).toBeTruthy();
    });

    expect(screen.getByText('Instagram')).toBeTruthy();
    expect(screen.getByText('Discord')).toBeTruthy();
    expect(
      screen.getAllByText(
        'https://www.youtube.com/channel/UC_SatA-81Ycr3gpQnqRix3g',
      ).length,
    ).toBeGreaterThan(0);
    expect(screen.getAllByText('sacredesportsss@gmail.com').length).toBeGreaterThan(
      0,
    );
    expect(screen.queryByText('Add your link here')).toBeNull();
    expect(screen.getByLabelText('Instagram QR preview')).toBeTruthy();
    expect(screen.getByLabelText('Discord QR preview')).toBeTruthy();

    await act(async () => {
      fireEvent.press(
        screen.getByLabelText('Email: sacredesportsss@gmail.com'),
      );
    });
    expect(Linking.openURL).toHaveBeenCalledWith(
      expect.stringContaining('mailto:sacredesportsss@gmail.com'),
    );
  });

  it('shows empty placeholders for orgs without handles', async () => {
    orgApi.getMyOrg.mockResolvedValue({
      name: 'Other Clan',
      isOwner: true,
      socialHandles: {
        contactEmail: null,
        instagramUrl: null,
        discordUrl: null,
        youtubeUrl: null,
        kickUrl: null,
        telegramUrl: null,
      },
    });

    render(<SocialHandlesScreen navigation={navigation} route={{} as any} />);

    await waitFor(() => {
      expect(screen.getAllByText('Add your link here').length).toBeGreaterThan(0);
    });
    expect(screen.queryByText('sacredesportsss@gmail.com')).toBeNull();
  });
});
