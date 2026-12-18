import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { apiClient } from '../../api/client';
import { ThemeProvider } from '../../theme/ThemeContext';
import { MaintenanceLock } from '../MaintenanceLock';
import {
  emitMaintenance,
  resetMaintenanceBus,
} from '../maintenanceBus';

jest.mock('../../api/client', () => ({
  apiClient: {
    get: jest.fn(),
  },
}));

const get = apiClient.get as jest.Mock;

function renderLock() {
  return render(
    <SafeAreaProvider>
      <ThemeProvider>
        <MaintenanceLock />
      </ThemeProvider>
    </SafeAreaProvider>,
  );
}

describe('MaintenanceLock', () => {
  beforeEach(() => {
    resetMaintenanceBus();
    get.mockReset();
    get.mockRejectedValue(new Error('still down'));
  });

  it('renders nothing while the API is healthy', () => {
    renderLock();
    expect(screen.queryByText(/server under maintenance/i)).toBeNull();
  });

  it('shows a full-screen lock when maintenance is emitted', async () => {
    renderLock();
    act(() => {
      emitMaintenance();
    });
    expect(await screen.findByText(/server under maintenance/i)).toBeTruthy();
    expect(screen.getByText(/continue automatically/i)).toBeTruthy();
  });

  it('clears when /health recovers', async () => {
    get.mockResolvedValue({ data: { status: 'ok' } });
    renderLock();
    act(() => {
      emitMaintenance();
    });
    expect(await screen.findByText(/server under maintenance/i)).toBeTruthy();
    await waitFor(() => {
      expect(screen.queryByText(/server under maintenance/i)).toBeNull();
    });
    expect(get).toHaveBeenCalledWith(
      '/health',
      expect.objectContaining({ skipErrorToast: true, skipLoader: true }),
    );
  });
});
