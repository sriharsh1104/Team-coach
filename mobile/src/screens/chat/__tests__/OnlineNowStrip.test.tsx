import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { OnlineNowStrip } from '../OnlineNowStrip';
import { ThemeProvider } from '../../../theme/ThemeContext';

const mate = (id: string, name: string) => ({
  userId: id,
  name,
  avatarUrl: null,
  inGameName: null,
  channelKey: `dm:me:${id}`,
});

describe('OnlineNowStrip', () => {
  it('renders nothing when nobody is online', () => {
    render(
      <ThemeProvider>
        <OnlineNowStrip users={[]} onPressUser={jest.fn()} />
      </ThemeProvider>,
    );
    expect(screen.queryByText('Online')).toBeNull();
  });

  it('lists online teammates and opens a chat on tap', () => {
    const onPressUser = jest.fn();
    render(
      <ThemeProvider>
        <OnlineNowStrip
          users={[mate('u2', 'Rhea Kapoor'), mate('u3', 'Vik')]}
          onPressUser={onPressUser}
        />
      </ThemeProvider>,
    );
    expect(screen.getByText('Online')).toBeTruthy();
    expect(screen.getByText('Rhea')).toBeTruthy();
    expect(screen.getByText('Vik')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Rhea Kapoor, online'));
    expect(onPressUser).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'u2', name: 'Rhea Kapoor' }),
    );
  });
});
