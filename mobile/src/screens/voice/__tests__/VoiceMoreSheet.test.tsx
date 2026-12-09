import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { VoiceMoreSheet } from '../VoiceMoreSheet';

const baseProps = {
  visible: true,
  onClose: jest.fn(),
  isScreenSharing: false,
  musicShareLocal: false,
  musicShareBusy: false,
  onToggleScreenShare: jest.fn(),
  onMusicPress: jest.fn(),
};

describe('VoiceMoreSheet', () => {
  it('offers Deafen alongside Share Screen when onToggleDeafen is given', () => {
    const onToggleDeafen = jest.fn();
    render(<VoiceMoreSheet {...baseProps} onToggleDeafen={onToggleDeafen} />);
    expect(screen.getByLabelText('Share Screen')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Silence Others (Deafen)'));
    expect(onToggleDeafen).toHaveBeenCalled();
  });

  it('flips the Deafen label once already deafened', () => {
    render(<VoiceMoreSheet {...baseProps} isDeafened onToggleDeafen={jest.fn()} />);
    expect(screen.getByLabelText('Hear Others Again')).toBeTruthy();
  });

  it('omits Deafen entirely when no handler is given', () => {
    render(<VoiceMoreSheet {...baseProps} />);
    expect(screen.queryByLabelText(/Deafen|Hear Others Again/)).toBeNull();
  });

  it('offers Switch to Video / Turn Off Video, and never a Flip Camera option', () => {
    const onToggleCamera = jest.fn();
    const { rerender } = render(
      <VoiceMoreSheet
        {...baseProps}
        allowVideoSwitch
        isCameraOn={false}
        onToggleCamera={onToggleCamera}
      />,
    );
    expect(screen.queryByLabelText('Flip Camera')).toBeNull();
    fireEvent.press(screen.getByLabelText('Switch to Video'));
    expect(onToggleCamera).toHaveBeenCalled();

    rerender(
      <VoiceMoreSheet
        {...baseProps}
        allowVideoSwitch
        isCameraOn
        onToggleCamera={onToggleCamera}
      />,
    );
    expect(screen.getByLabelText('Turn Off Video')).toBeTruthy();
    expect(screen.queryByLabelText('Flip Camera')).toBeNull();
  });
});
