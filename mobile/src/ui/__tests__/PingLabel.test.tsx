import React from 'react';
import { render, screen } from '@testing-library/react-native';
import { PingLabel } from '../PingLabel';

const mockUseOnlineStatus = jest.fn(() => true);
const mockUseServerPing = jest.fn(() => ({
  ms: 42 as number | null,
  failed: false,
  offline: false,
}));

jest.mock('../../net/useOnlineStatus', () => ({
  useOnlineStatus: () => mockUseOnlineStatus(),
}));

jest.mock('../../perf/serverPing', () => ({
  useServerPing: () => mockUseServerPing(),
  pingColor: (ms: number | null, failed: boolean) => {
    if (failed || ms === null) return '#ef4444';
    if (ms < 100) return '#22c55e';
    if (ms < 250) return '#f59e0b';
    return '#ef4444';
  },
}));

describe('PingLabel', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUseOnlineStatus.mockReturnValue(true);
    mockUseServerPing.mockReturnValue({ ms: 42, failed: false, offline: false });
  });

  it('shows live latency in ms when online and ping succeeds', () => {
    render(<PingLabel />);
    expect(screen.getByLabelText('Server ping')).toBeTruthy();
    expect(screen.getByText(/42ms/)).toBeTruthy();
  });

  it('shows (Offline) immediately when the device is offline', () => {
    mockUseOnlineStatus.mockReturnValue(false);
    mockUseServerPing.mockReturnValue({ ms: 42, failed: false, offline: false });
    render(<PingLabel />);
    expect(screen.getByLabelText('Offline')).toBeTruthy();
    expect(screen.getByText(/Offline/)).toBeTruthy();
  });

  it('shows (Offline) when the server ping fails even if NetInfo says online', () => {
    mockUseOnlineStatus.mockReturnValue(true);
    mockUseServerPing.mockReturnValue({ ms: null, failed: true, offline: false });
    render(<PingLabel />);
    expect(screen.getByLabelText('Offline')).toBeTruthy();
    expect(screen.getByText(/Offline/)).toBeTruthy();
  });

  it('renders nothing before the very first online ping sample', () => {
    mockUseOnlineStatus.mockReturnValue(true);
    mockUseServerPing.mockReturnValue({ ms: null, failed: false, offline: false });
    render(<PingLabel />);
    expect(screen.queryByLabelText('Server ping')).toBeNull();
    expect(screen.queryByLabelText('Offline')).toBeNull();
  });
});
