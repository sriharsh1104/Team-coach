import {
  acceptIncomingDirectCall,
  beginOutgoingDirectCall,
  declineIncomingDirectCall,
  endDirectCallSession,
  getDirectCallAnsweredAt,
  getDirectCallSession,
  markDirectCallAnswered,
  presentIncomingDirectCall,
  shouldAutoJoinDirectCall,
} from '../directCallSession';
import { isDirectCallVideo } from '../directCallIntent';

describe('directCallSession', () => {
  afterEach(() => {
    endDirectCallSession();
  });

  it('marks an outgoing call ready to join immediately', () => {
    beginOutgoingDirectCall({ id: 'p1', name: 'Riya', video: true });
    expect(getDirectCallSession().role).toBe('outgoing');
    expect(shouldAutoJoinDirectCall('p1')).toBe(true);
    expect(isDirectCallVideo()).toBe(true);
  });

  it('holds an incoming call until Accept', () => {
    presentIncomingDirectCall({ id: 'p2', name: 'Aman', video: false });
    expect(getDirectCallSession().role).toBe('incoming');
    expect(shouldAutoJoinDirectCall('p2')).toBe(false);
    expect(isDirectCallVideo()).toBe(false);

    acceptIncomingDirectCall();
    expect(getDirectCallSession().role).toBe('accepted');
    expect(shouldAutoJoinDirectCall('p2')).toBe(true);
  });

  it('keeps the first pick-up time and clears it for the next call', () => {
    beginOutgoingDirectCall({ id: 'p4', name: 'Riya' });
    expect(getDirectCallAnsweredAt()).toBeNull();
    markDirectCallAnswered(1_000);
    markDirectCallAnswered(5_000);
    expect(getDirectCallAnsweredAt()).toBe(1_000);

    endDirectCallSession();
    expect(getDirectCallAnsweredAt()).toBeNull();

    markDirectCallAnswered(2_000);
    beginOutgoingDirectCall({ id: 'p5', name: 'Aman' });
    expect(getDirectCallAnsweredAt()).toBeNull();
  });

  it('clears the session on Decline', () => {
    presentIncomingDirectCall({ id: 'p3', name: 'Neel' });
    declineIncomingDirectCall();
    expect(getDirectCallSession()).toEqual({ role: 'idle', peer: null });
    expect(shouldAutoJoinDirectCall('p3')).toBe(false);
  });
});
