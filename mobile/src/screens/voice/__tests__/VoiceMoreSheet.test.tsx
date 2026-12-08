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

  it('offers Flip Camera only while the camera is on', () => {
    const onSwitchCamera = jest.fn();
    const { rerender } = render(
      <VoiceMoreSheet
        {...baseProps}
        allowVideoSwitch
        isCameraOn={false}
        onToggleCamera={jest.fn()}
        onSwitchCamera={onSwitchCamera}
      />,
    );
    expect(screen.queryByLabelText('Flip Camera')).toBeNull();

    rerender(
      <VoiceMoreSheet
        {...baseProps}
        allowVideoSwitch
        isCameraOn
        onToggleCamera={jest.fn()}
        onSwitchCamera={onSwitchCamera}
      />,
    );
    fireEvent.press(screen.getByLabelText('Flip Camera'));
    expect(onSwitchCamera).toHaveBeenCalled();
  });
});
