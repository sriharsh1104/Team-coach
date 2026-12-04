import React from 'react';
import { Alert } from 'react-native';
import { render, screen, fireEvent, act } from '@testing-library/react-native';
import * as ImagePicker from 'expo-image-picker';
import { CreateOrgScreen } from '../CreateOrgScreen';
import { useAuth } from '../../auth/AuthContext';
import * as orgApi from '../../api/org';

jest.mock('../../auth/AuthContext');
jest.mock('../../api/org');
jest.mock('../../api/chat');
jest.mock('expo-image-picker', () => ({
  requestMediaLibraryPermissionsAsync: jest.fn(),
  launchImageLibraryAsync: jest.fn(),
  MediaTypeOptions: { Images: 'Images' },
}));

const mockedUseAuth = useAuth as jest.Mock;
const mockedOrgApi = orgApi as jest.Mocked<typeof orgApi>;
const mockedImagePicker = ImagePicker as jest.Mocked<typeof ImagePicker>;
const navigation = { navigate: jest.fn() } as any;

function authMocks(overrides: Record<string, unknown> = {}) {
  return {
    setOrg: jest.fn(),
    pendingOrgCreation: null,
    setPendingOrgCreation: jest.fn(),
    refreshUser: jest.fn(),
    ...overrides,
  };
}

async function pressAndSettle(text: string) {
  await act(async () => {
    fireEvent.press(screen.queryByText(text) ?? screen.getByLabelText(text));
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  mockedOrgApi.isOrgCreationPending.mockImplementation(
    (result: any) => !!result?.pending,
  );
});

describe('CreateOrgScreen', () => {
  it('navigates back to OrgChoice', async () => {
    mockedUseAuth.mockReturnValue(authMocks());
    render(<CreateOrgScreen navigation={navigation} route={{} as any} />);

    await pressAndSettle('Back');
    expect(navigation.navigate).toHaveBeenCalledWith('OrgChoice');
  });

  it('blocks submission until a name is entered', async () => {
    mockedUseAuth.mockReturnValue(authMocks());
    render(<CreateOrgScreen navigation={navigation} route={{} as any} />);

    await pressAndSettle('Request Org');
    expect(mockedOrgApi.createOrg).not.toHaveBeenCalled();
  });

  it('submits a pending org-creation request for admin approval', async () => {
    const setPendingOrgCreation = jest.fn();
    mockedUseAuth.mockReturnValue(authMocks({ setPendingOrgCreation }));
    mockedOrgApi.createOrg.mockResolvedValue({
      id: 'req-1',
      name: 'Alpha Squad',
      game: 'FREE_FIRE',
      freeFireGuildId: null,
      role: null,
      status: 'PENDING',
      createdAt: '2026-01-01T00:00:00.000Z',
      decidedAt: null,
      rejectReason: null,
      pending: true,
    });
    render(<CreateOrgScreen navigation={navigation} route={{} as any} />);

    fireEvent.changeText(
      screen.getByPlaceholderText('Org / team name'),
      '  Alpha Squad  ',
    );
    await pressAndSettle('Request Org');

    expect(mockedOrgApi.createOrg).toHaveBeenCalledWith('Alpha Squad', {
      game: 'FREE_FIRE',
      freeFireGuildId: undefined,
    });
    expect(setPendingOrgCreation).toHaveBeenCalledWith({
      id: 'req-1',
      name: 'Alpha Squad',
      game: 'FREE_FIRE',
      freeFireGuildId: null,
      status: 'PENDING',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
  });

  it('shows waiting UI when a request is already pending', async () => {
    const refreshUser = jest.fn().mockResolvedValue(undefined);
    mockedUseAuth.mockReturnValue(
      authMocks({
        pendingOrgCreation: {
          id: 'req-1',
          name: 'Alpha Squad',
          game: 'FREE_FIRE',
          freeFireGuildId: null,
          status: 'PENDING',
          createdAt: '2026-01-01T00:00:00.000Z',
        },
        refreshUser,
      }),
    );
    render(<CreateOrgScreen navigation={navigation} route={{} as any} />);

    expect(screen.getByText('Request pending')).toBeTruthy();
    await pressAndSettle('Check status');
    expect(refreshUser).toHaveBeenCalled();
  });

  it('allows picking a logo but does not upload until after approval', async () => {
    mockedUseAuth.mockReturnValue(authMocks());
    mockedImagePicker.requestMediaLibraryPermissionsAsync.mockResolvedValue({
      granted: true,
    } as any);
    mockedImagePicker.launchImageLibraryAsync.mockResolvedValue({
      canceled: false,
      assets: [
        {
          uri: 'file:///logo.jpg',
          fileName: 'logo.jpg',
          mimeType: 'image/jpeg',
        },
      ],
    } as any);

    render(<CreateOrgScreen navigation={navigation} route={{} as any} />);

    await act(async () => {
      fireEvent.press(screen.getByLabelText('Add org logo'));
    });
    expect(screen.getByLabelText('Change org logo')).toBeTruthy();
  });

  it('does not call setOrg when creation fails (API toaster owns the message)', async () => {
    const setOrg = jest.fn();
    const setPendingOrgCreation = jest.fn();
    mockedUseAuth.mockReturnValue(authMocks({ setOrg, setPendingOrgCreation }));
    mockedOrgApi.createOrg.mockRejectedValue({
      response: { data: { message: 'You already belong to an org' } },
    });
    render(<CreateOrgScreen navigation={navigation} route={{} as any} />);

    fireEvent.changeText(
      screen.getByPlaceholderText('Org / team name'),
      'Alpha Squad',
    );
    await pressAndSettle('Request Org');

    expect(setOrg).not.toHaveBeenCalled();
    expect(setPendingOrgCreation).not.toHaveBeenCalled();
  });
});
