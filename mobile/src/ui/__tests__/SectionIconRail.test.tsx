import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { SectionIconRail } from '../SectionIconRail';
import { ThemeProvider } from '../../theme/ThemeContext';
import type { SideDrawerSection } from '../SideDrawer';

const onRoster = jest.fn();
const onChat = jest.fn();
const mockLogout = jest.fn();

jest.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({ logout: mockLogout }),
}));

const sections: SideDrawerSection[] = [
  {
    key: 'chat',
    label: 'Chat',
    items: [{ key: 'teamChat', label: 'Chat', onPress: onChat, active: true }],
  },
  {
    key: 'arena',
    label: 'Esports Arena',
    items: [
      { key: 'members', label: 'Roster', onPress: onRoster },
      { key: 'media', label: 'Media', onPress: jest.fn() },
    ],
  },
  {
    key: 'organization',
    label: 'Organization',
    items: [{ key: 'socialHandles', label: 'Org Links', onPress: jest.fn() }],
  },
  {
    key: 'guild',
    label: 'Guild',
    items: [{ key: 'guildHome', label: 'Guild Roster', onPress: jest.fn() }],
  },
  {
    key: 'streaming',
    label: 'Streaming',
    items: [{ key: 'goLive', label: 'Go Live', onPress: jest.fn() }],
  },
  {
    key: 'tracker',
    label: 'Tracker',
    items: [{ key: 'health', label: 'Health', onPress: jest.fn() }],
  },
];

function renderRail() {
  return render(
    <ThemeProvider>
      <SectionIconRail sections={sections} />
    </ThemeProvider>,
  );
}

describe('SectionIconRail', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('shows the six section icons without opening a sidebar', () => {
    renderRail();
    expect(screen.getByLabelText('Chat')).toBeTruthy();
    expect(screen.getByLabelText('Esports Arena')).toBeTruthy();
    expect(screen.getByLabelText('Organization')).toBeTruthy();
    expect(screen.getByLabelText('Guild')).toBeTruthy();
    expect(screen.getByLabelText('Streaming')).toBeTruthy();
    expect(screen.getByLabelText('Tracker')).toBeTruthy();
    expect(screen.getByLabelText('Logout')).toBeTruthy();
    expect(screen.queryByText('Roster')).toBeNull();
  });

  it('opens Chat directly when that section has only the Chat item', () => {
    renderRail();
    fireEvent.press(screen.getByLabelText('Chat'));
    expect(onChat).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Roster')).toBeNull();
  });

  it('expands a section and navigates from its sub-item', () => {
    renderRail();
    fireEvent.press(screen.getByLabelText('Esports Arena'));
    expect(screen.getByText('Roster')).toBeTruthy();
    fireEvent.press(screen.getByText('Roster'));
    expect(onRoster).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Roster')).toBeNull();
  });

  it('logs the user out from the red rail icon', () => {
    renderRail();
    fireEvent.press(screen.getByLabelText('Logout'));
    expect(mockLogout).toHaveBeenCalledTimes(1);
  });
});
