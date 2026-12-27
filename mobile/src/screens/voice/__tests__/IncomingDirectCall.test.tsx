import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react-native';
import { IncomingDirectCallHost } from '../IncomingDirectCall';
import {
  endDirectCallSession,
  getDirectCallSession,
} from '../../../voice/directCallSession';

const listeners: Array<(event: Record<string, unknown>) => void> = [];

jest.mock('../../../realtime/OrgRealtimeProvider', () => ({
  useOrgRealtimeOptional: () => ({
    subscribe: (fn: (event: Record<string, unknown>) => void) => {
      listeners.push(fn);
      return () => {
        const idx = listeners.indexOf(fn);
        if (idx >= 0) listeners.splice(idx, 1);
      };
    },
  }),
}));

jest.mock('../../../voice/VoiceContext', () => ({
  useVoiceContext: () => ({
    controller: { status: 'idle', leave: jest.fn() },
  }),
}));

jest.mock('../../../navigation/navigationRef', () => ({
  navigateToVoice: jest.fn(),
}));

jest.mock('../../../api/voice', () => ({
  declineDirectCall: jest.fn(),
}));

const scheduled: Array<Record<string, unknown>> = [];
jest.mock('expo-notifications', () => ({
  addNotificationReceivedListener: () => ({ remove: jest.fn() }),
  scheduleNotificationAsync: jest.fn(async (payload: Record<string, unknown>) => {
    scheduled.push(payload);
    return 'missed-1';
  }),
}));

describe('IncomingDirectCallHost', () => {
  beforeEach(() => {
    listeners.length = 0;
    scheduled.length = 0;
    act(() => {
      endDirectCallSession();
    });
  });

  afterEach(() => {
    act(() => {
      endDirectCallSession();
    });
  });

  it('rings from a live SSE invite without waiting for a push', () => {
    render(<IncomingDirectCallHost />);
    expect(listeners.length).toBeGreaterThan(0);

    act(() => {
      listeners.forEach((fn) =>
        fn({
          type: 'direct.call.incoming',
          peerId: 'peer-1',
          peerName: 'Riya',
          video: true,
        }),
      );
    });

    expect(getDirectCallSession().role).toBe('incoming');
    expect(screen.getByText('Incoming Video Call')).toBeTruthy();
    expect(screen.getByText('Riya')).toBeTruthy();
    expect(screen.getByLabelText('Accept call')).toBeTruthy();
    expect(screen.getByLabelText('Decline call')).toBeTruthy();
  });

  it('stops ringing when the caller hangs up', async () => {
    render(<IncomingDirectCallHost />);
    act(() => {
      listeners.forEach((fn) =>
        fn({
          type: 'direct.call.incoming',
          peerId: 'peer-1',
          peerName: 'Riya',
        }),
      );
    });
    expect(screen.getByText('Incoming Voice Call')).toBeTruthy();

    act(() => {
      listeners.forEach((fn) =>
        fn({ type: 'direct.call.ended', peerId: 'peer-1' }),
      );
    });

    expect(getDirectCallSession().role).toBe('idle');
    expect(screen.queryByText('Incoming Voice Call')).toBeNull();
    await waitFor(() =>
      expect(scheduled[0]).toEqual(
        expect.objectContaining({
          identifier: 'missed-call:peer-1',
          content: expect.objectContaining({
            title: 'Missed Call',
            body: 'Riya called you',
          }),
        }),
      ),
    );
  });
});
