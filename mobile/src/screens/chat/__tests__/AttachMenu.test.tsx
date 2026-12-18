import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react-native';
import { AttachMenu } from '../AttachMenu';

describe('AttachMenu', () => {
  it('shows media attach options (emoji lives in EmojiPanel)', () => {
    render(<AttachMenu onPickMedia={jest.fn()} />);

    expect(screen.getByLabelText('Gallery')).toBeTruthy();
    expect(screen.getByLabelText('Video')).toBeTruthy();
    expect(screen.getByLabelText('Camera')).toBeTruthy();
    expect(screen.getByLabelText('Document')).toBeTruthy();
    expect(screen.getByLabelText('Audio')).toBeTruthy();
    expect(screen.getByLabelText('Record')).toBeTruthy();
    expect(screen.getByLabelText('Poll')).toBeTruthy();
    expect(screen.queryByLabelText('Emoji')).toBeNull();
  });

  it('calls onPickMedia with the right option', () => {
    const onPickMedia = jest.fn();
    render(<AttachMenu onPickMedia={onPickMedia} />);

    fireEvent.press(screen.getByLabelText('Gallery'));
    expect(onPickMedia).toHaveBeenCalledWith('photo');

    fireEvent.press(screen.getByLabelText('Video'));
    expect(onPickMedia).toHaveBeenCalledWith('video');

    fireEvent.press(screen.getByLabelText('Camera'));
    expect(onPickMedia).toHaveBeenCalledWith('camera');

    fireEvent.press(screen.getByLabelText('Document'));
    expect(onPickMedia).toHaveBeenCalledWith('document');

    fireEvent.press(screen.getByLabelText('Audio'));
    expect(onPickMedia).toHaveBeenCalledWith('voiceNote');

    fireEvent.press(screen.getByLabelText('Record'));
    expect(onPickMedia).toHaveBeenCalledWith('record');
  });
});
