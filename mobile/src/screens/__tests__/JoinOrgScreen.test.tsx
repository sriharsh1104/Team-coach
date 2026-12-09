import React from 'react';
import { Alert } from 'react-native';
import { render, screen, fireEvent, act } from '@testing-library/react-native';
import { JoinOrgScreen } from '../JoinOrgScreen';
import { useAuth } from '../../auth/AuthContext';
import * as orgApi from '../../api/org';
import { setPendingInvite, peekPendingInvite } from '../../invite/inviteLinks';

jest.mock('../../auth/AuthContext');
jest.mock('../../api/org');

const mockedUseAuth = useAuth as jest.Mock;
const mockedOrgApi = orgApi as jest.Mocked<typeof orgApi>;
const navigation = { navigate: jest.fn() } as any;

async function pressJoinButton() {
  await act(async () => {
    // Title and button both say "Join" — press the SoftPressable via the glyph row.
    const matches = screen.getAllByText('Join');
    fireEvent.press(matches[matches.length - 1]);
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});

describe('JoinOrgScreen', () => {
  it('jumps straight in when the guild code holder is already a member', async () => {
    const setGuild = jest.fn();
    mockedUseAuth.mockReturnValue({
      setGuild,
      setOrg: jest.fn(),
      refreshOrg: jest.fn().mockResolvedValue(undefined),
    });
    mockedOrgApi.joinGuild.mockResolvedValue({
      status: 'ALREADY_MEMBER',
      id: 'org-1',
      name: 'Alpha Squad',
      role: 'MEMBER',
    });
    render(<JoinOrgScreen navigation={navigation} route={{} as any} />);

    fireEvent.changeText(
      screen.getByPlaceholderText('Code or invite link'),
      'GUILDCOD',
    );
    await pressJoinButton();

    expect(mockedOrgApi.joinGuild).toHaveBeenCalledWith({
      orgCode: 'GUILDCOD',
      game: 'FREE_FIRE',
    });
    expect(setGuild).toHaveBeenCalled();
  });

  it('shows a request-sent confirmation instead of joining outright with a guild code', async () => {
    const setGuild = jest.fn();
    mockedUseAuth.mockReturnValue({
      setGuild,
      setOrg: jest.fn(),
      refreshOrg: jest.fn().mockResolvedValue(undefined),
    });
    mockedOrgApi.joinGuild.mockResolvedValue({
      status: 'PENDING',
      id: 'org-1',
      name: 'Alpha Squad',
    });
    render(<JoinOrgScreen navigation={navigation} route={{} as any} />);

    fireEvent.changeText(
      screen.getByPlaceholderText('Code or invite link'),
      'GUILDCOD',
    );
    await pressJoinButton();

    expect(setGuild).not.toHaveBeenCalled();
    expect(screen.getByText(/Request sent/i)).toBeTruthy();
    expect(screen.getByText(/waiting on the owner to accept it/i)).toBeTruthy();
  });

  it('falls back to rosterCode when guild code is not found', async () => {
    const setGuild = jest.fn();
    const setOrg = jest.fn();
    mockedUseAuth.mockReturnValue({
      setGuild,
      setOrg,
      refreshOrg: jest.fn().mockResolvedValue(undefined),
    });
    mockedOrgApi.joinGuild.mockRejectedValue({ response: { status: 404 } });
    mockedOrgApi.joinOrg.mockResolvedValue({
      id: 'org-1',
      name: 'Alpha Squad',
      orgCode: 'GUILDCOD',
      referralLink: 'g',
      rosterCode: 'ROSTER01',
      rosterReferralLink: 'r',
      myRole: 'PLAYER',
      isOwner: false,
    });
    render(<JoinOrgScreen navigation={navigation} route={{} as any} />);

    fireEvent.changeText(
      screen.getByPlaceholderText('Code or invite link'),
      'ROSTER01',
    );
    await pressJoinButton();

    expect(mockedOrgApi.joinOrg).toHaveBeenCalledWith({
      rosterCode: 'ROSTER01',
      game: 'FREE_FIRE',
    });
    expect(setOrg).toHaveBeenCalled();
  });

  it('joins roster when the invite URL has seat=roster', async () => {
    const setGuild = jest.fn();
    const setOrg = jest.fn();
    mockedUseAuth.mockReturnValue({
      setGuild,
      setOrg,
      refreshOrg: jest.fn().mockResolvedValue(undefined),
    });
    mockedOrgApi.joinOrg.mockResolvedValue({
      id: 'org-1',
      name: 'Alpha Squad',
      orgCode: 'GUILDCOD',
      referralLink: 'g',
      rosterCode: 'ROSTER01',
      rosterReferralLink: 'r',
      myRole: 'PLAYER',
      isOwner: false,
    });
    render(<JoinOrgScreen navigation={navigation} route={{} as any} />);

    fireEvent.changeText(
      screen.getByPlaceholderText('Code or invite link'),
      'https://app.test/join/rostertoken?seat=roster',
    );
    await pressJoinButton();

    expect(mockedOrgApi.joinOrg).toHaveBeenCalledWith({
      referralToken: 'https://app.test/join/rostertoken?seat=roster',
      game: 'FREE_FIRE',
    });
  });

  it('joins the roster straight away when an invite link was tapped', async () => {
    const setOrg = jest.fn();
    mockedUseAuth.mockReturnValue({
      setGuild: jest.fn(),
      setOrg,
      refreshOrg: jest.fn().mockResolvedValue(undefined),
    });
    mockedOrgApi.joinOrg.mockResolvedValue({
      id: 'org-1',
      name: 'Alpha Squad',
      orgCode: 'GUILDCOD',
      referralLink: 'g',
      rosterCode: 'ROSTER01',
      rosterReferralLink: 'r',
      myRole: 'PLAYER',
      isOwner: false,
    });
    await act(async () => {
      setPendingInvite({ token: 'tok123', seat: 'roster', ref: 'u1' });
    });
    render(<JoinOrgScreen navigation={navigation} route={{} as any} />);

    await act(async () => {});
    expect(mockedOrgApi.joinOrg).toHaveBeenCalledWith({
      referralToken: '/join/tok123?seat=roster&ref=u1',
      game: 'FREE_FIRE',
    });
    expect(setOrg).toHaveBeenCalled();
    expect(peekPendingInvite()).toBeNull();
  });
});
