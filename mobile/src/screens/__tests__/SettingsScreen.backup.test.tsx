import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SettingsScreen } from '../SettingsScreen';
import { ThemeProvider } from '../../theme/ThemeContext';
import { DateTimeFormatProvider } from '../../datetime/DateTimeFormatContext';
import { SectionLayoutProvider } from '../../layout/SectionLayoutContext';
import { useAuth } from '../../auth/AuthContext';
import { exportLocalBackup, importLocalBackup } from '../../chat/localDb';
import {
  pickChatBackupJson,
  saveChatBackupFile,
} from '../../chat/chatBackupFile';
import { emitToast } from '../../ui/toastBus';

jest.mock('../../auth/AuthContext');
jest.mock('../../chat/localDb', () => ({
  exportLocalBackup: jest.fn(),
  importLocalBackup: jest.fn(),
}));
jest.mock('../../chat/chatBackupFile', () => ({
  saveChatBackupFile: jest.fn(),
  pickChatBackupJson: jest.fn(),
  parseChatBackupJson: jest.requireActual('../../chat/chatBackupFile')
    .parseChatBackupJson,
}));
jest.mock('../../ui/toastBus', () => ({
  emitToast: jest.fn(),
}));

const mockedUseAuth = useAuth as jest.Mock;
const mockedExport = exportLocalBackup as jest.Mock;
const mockedImport = importLocalBackup as jest.Mock;
const mockedSave = saveChatBackupFile as jest.Mock;
const mockedPick = pickChatBackupJson as jest.Mock;
const mockedToast = emitToast as jest.Mock;
const navigation = { navigate: jest.fn() } as any;

function renderSettings() {
  return render(
    <ThemeProvider>
      <DateTimeFormatProvider>
        <SectionLayoutProvider>
          <SettingsScreen navigation={navigation} route={{} as any} />
        </SectionLayoutProvider>
      </DateTimeFormatProvider>
    </ThemeProvider>,
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  mockedUseAuth.mockReturnValue({
    user: { id: 'user-1', name: 'Owner Coach', email: 'a@b.com' },
    logout: jest.fn(),
  });
});

describe('SettingsScreen chat backup', () => {
  it('toasts only after the backup file is actually saved', async () => {
    mockedExport.mockResolvedValue({
      exportedAt: '2026-12-29T00:00:00.000Z',
      messages: [{ id: 'm1' }, { id: 'm2' }],
      outbox: [],
    });
    mockedSave.mockResolvedValue({
      status: 'saved',
      uri: 'content://downloads/backup.json',
    });

    renderSettings();
    fireEvent.press(await screen.findByText('Export chat backup'));

    await waitFor(() => {
      expect(mockedSave).toHaveBeenCalled();
      expect(mockedToast).toHaveBeenCalledWith('Saved 2 messages');
    });
  });

  it('does not toast success when the save dialog is cancelled', async () => {
    mockedExport.mockResolvedValue({
      exportedAt: '2026-12-29T00:00:00.000Z',
      messages: [{ id: 'm1' }],
      outbox: [],
    });
    mockedSave.mockResolvedValue({ status: 'cancelled' });

    renderSettings();
    fireEvent.press(await screen.findByText('Export chat backup'));

    await waitFor(() => {
      expect(mockedSave).toHaveBeenCalled();
    });
    expect(mockedToast).not.toHaveBeenCalled();
  });

  it('does not toast success when the backup file cannot be saved', async () => {
    mockedExport.mockResolvedValue({
      exportedAt: '2026-12-29T00:00:00.000Z',
      messages: [{ id: 'm1' }],
      outbox: [],
    });
    mockedSave.mockRejectedValue(new Error('Backup file was not saved'));

    renderSettings();
    fireEvent.press(await screen.findByText('Export chat backup'));

    await waitFor(() => {
      expect(mockedToast).toHaveBeenCalledWith('Backup file was not saved');
    });
    expect(mockedToast).not.toHaveBeenCalledWith('Saved 1 messages');
  });

  it('restores messages from a picked backup file', async () => {
    mockedPick.mockResolvedValue(
      JSON.stringify({ messages: [{ id: 'm1' }], outbox: [] }),
    );
    mockedImport.mockResolvedValue({ imported: 1 });

    renderSettings();
    fireEvent.press(await screen.findByText('Restore chat backup'));

    await waitFor(() => {
      expect(mockedImport).toHaveBeenCalled();
      expect(mockedToast).toHaveBeenCalledWith('Restored 1 messages');
    });
  });
});
