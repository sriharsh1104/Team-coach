import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { DirectCallHost } from '../DirectCallScreen';
import {
  beginOutgoingDirectCall,
  endDirectCallSession,
  presentIncomingDirectCall,
} from '../../../voice/directCallSession';
import type { VoiceChannelController } from '../../../voice/types';

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({
    setOptions: jest.fn(),
    canGoBack: () => false,
    goBack: jest.fn(),
  }),
}));

function controller(
  overrides: Partial<VoiceChannelController> = {},
): VoiceChannelController {
  return {
    status: 'idle',
    participants: [],
    isMuted: false,
    isLocalHandRaised: false,
    isDeafened: false,
    isPushToTalk: false,
    isScreenSharing: false,
    screenShare: null,
    isCameraOn: false,
    localCamera: null,
    remoteCamera: null,
    musicShare: null,
    join: jest.fn(),
    leave: jest.fn(),
    toggleMute: jest.fn(),
    toggleHandRaise: jest.fn(),
    toggleDeafen: jest.fn(),
    togglePushToTalk: jest.fn(),
    pttStart: jest.fn(),
    pttStop: jest.fn(),
    toggleScreenShare: jest.fn(),
    toggleCamera: jest.fn(),
    kickParticipant: jest.fn(),
    toggleParticipantMute: jest.fn(),
    setParticipantVolume: jest.fn(),
    startMusicShare: jest.fn(),
    stopMusicShare: jest.fn(),
    ...overrides,
  };
}

describe('DirectCallHost', () => {
  afterEach(() => {
    act(() => {
      endDirectCallSession();
    });
  });

  it('auto-joins an outgoing 1-on-1 call and shows Calling', () => {
    beginOutgoingDirectCall({ id: 'peer-1', name: 'Riya' });
    const voice = controller();
    render(
      <DirectCallHost
        voice={voice}
        peer={{ id: 'peer-1', name: 'Riya' }}
        onHangup={jest.fn()}
        renderVideo={() => null}
      />,
    );

    expect(voice.join).toHaveBeenCalled();
    expect(screen.getByText('Riya')).toBeTruthy();
    expect(screen.getByText('Calling…')).toBeTruthy();
    expect(screen.queryByText('Join Voice Channel')).toBeNull();
  });

  it('shows Ringing until the other person joins', () => {
    beginOutgoingDirectCall({ id: 'peer-1', name: 'Riya' });
    render(
      <DirectCallHost
        voice={controller({ status: 'connected', participants: [] })}
        peer={{ id: 'peer-1', name: 'Riya' }}
        onHangup={jest.fn()}
        renderVideo={() => null}
      />,
    );
    expect(screen.getByText('Ringing…')).toBeTruthy();
  });

  it('starts the timer when the other person picks up, not when ringing began', () => {
    jest.useFakeTimers();
    try {
      beginOutgoingDirectCall({ id: 'peer-1', name: 'Riya' });
      const ringingSince = Date.now();
      const props = {
        peer: { id: 'peer-1', name: 'Riya' },
        onHangup: jest.fn(),
        renderVideo: () => null,
      };
      const view = render(
        <DirectCallHost
          {...props}
          voice={controller({ status: 'connected', connectedAt: ringingSince })}
        />,
      );
      act(() => {
        jest.advanceTimersByTime(20_000);
      });
      expect(screen.getByText('Ringing…')).toBeTruthy();

      view.rerender(
        <DirectCallHost
          {...props}
          voice={controller({
            status: 'connected',
            connectedAt: ringingSince,
            participants: [
              { id: 'peer-1', name: 'Riya' } as VoiceChannelController['participants'][number],
            ],
          })}
        />,
      );
      expect(screen.getByText('0:00')).toBeTruthy();
      act(() => {
        jest.advanceTimersByTime(3_000);
      });
      expect(screen.getByText('0:03')).toBeTruthy();
    } finally {
      jest.useRealTimers();
    }
  });

  it('does not join an incoming call before Accept', () => {
    presentIncomingDirectCall({ id: 'peer-1', name: 'Riya' });
    const voice = controller();
    render(
      <DirectCallHost
        voice={voice}
        peer={{ id: 'peer-1', name: 'Riya' }}
        onHangup={jest.fn()}
        renderVideo={() => null}
      />,
    );
    expect(voice.join).not.toHaveBeenCalled();
    expect(screen.queryByText('Calling…')).toBeNull();
  });

  it('ends the call from the red hang-up button', () => {
    beginOutgoingDirectCall({ id: 'peer-1', name: 'Riya' });
    const onHangup = jest.fn();
    const voice = controller({ status: 'connected' });
    render(
      <DirectCallHost
        voice={voice}
        peer={{ id: 'peer-1', name: 'Riya' }}
        onHangup={onHangup}
        renderVideo={() => null}
      />,
    );
    fireEvent.press(screen.getByLabelText('End call'));
    expect(voice.leave).toHaveBeenCalled();
    expect(onHangup).toHaveBeenCalled();
  });
});
