import {
  emitSessionExpired,
  setSessionExpiredListener,
} from '../sessionExpiredBus';

describe('sessionExpiredBus', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    setSessionExpiredListener(null);
  });

  afterEach(() => {
    setSessionExpiredListener(null);
    jest.useRealTimers();
  });

  it('notifies the listener once per burst', () => {
    const listener = jest.fn();
    setSessionExpiredListener(listener);

    emitSessionExpired();
    emitSessionExpired();
    emitSessionExpired();

    expect(listener).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(1600);
    emitSessionExpired();
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('does nothing without a listener', () => {
    expect(() => emitSessionExpired()).not.toThrow();
  });
});
