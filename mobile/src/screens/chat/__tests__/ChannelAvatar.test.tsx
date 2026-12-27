import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { ChannelAvatar } from '../ChannelAvatar';

describe('ChannelAvatar', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('opens a circular preview with an edit action', () => {
    jest.useFakeTimers();
    const onEditPress = jest.fn();
    render(
      <ChannelAvatar
        uri="https://cdn.example/avatar.jpg"
        fallback="A"
        onEditPress={onEditPress}
        editAccessibilityLabel="Change group photo"
      />,
    );

    fireEvent.press(screen.getByLabelText('View photo'));
    expect(screen.getByLabelText('Profile photo')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Change group photo'));
    expect(onEditPress).not.toHaveBeenCalled();
    act(() => {
      jest.advanceTimersByTime(350);
    });
    expect(onEditPress).toHaveBeenCalledTimes(1);
  });
});
