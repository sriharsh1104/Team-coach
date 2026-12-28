import { Platform, Share } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system';
import * as IntentLauncher from 'expo-intent-launcher';
import {
  chatBackupFileName,
  parseChatBackupJson,
  pickChatBackupJson,
  saveChatBackupFile,
} from '../chatBackupFile';

jest.mock('expo-document-picker', () => ({
  getDocumentAsync: jest.fn(),
}));

jest.mock('expo-intent-launcher', () => ({
  startActivityAsync: jest.fn(),
}));

jest.mock('expo-file-system', () => ({
  documentDirectory: 'file:///doc/',
  cacheDirectory: 'file:///cache/',
  writeAsStringAsync: jest.fn(),
  readAsStringAsync: jest.fn(),
  getInfoAsync: jest.fn(),
  getContentUriAsync: jest.fn(),
  StorageAccessFramework: {
    getUriForDirectoryInRoot: jest.fn(
      (folder: string) => `content://downloads/${folder}`,
    ),
    requestDirectoryPermissionsAsync: jest.fn(),
    createFileAsync: jest.fn(),
  },
}));

const mockedPicker = DocumentPicker.getDocumentAsync as jest.Mock;
const mockedIntent = IntentLauncher.startActivityAsync as jest.Mock;
const mockedWrite = FileSystem.writeAsStringAsync as jest.Mock;
const mockedRead = FileSystem.readAsStringAsync as jest.Mock;
const mockedInfo = FileSystem.getInfoAsync as jest.Mock;
const mockedContentUri = FileSystem.getContentUriAsync as jest.Mock;
const mockedSafPerms = FileSystem.StorageAccessFramework
  .requestDirectoryPermissionsAsync as jest.Mock;
const mockedSafCreate = FileSystem.StorageAccessFramework
  .createFileAsync as jest.Mock;

const originalOs = Platform.OS;

function setOs(os: typeof Platform.OS) {
  Object.defineProperty(Platform, 'OS', { configurable: true, value: os });
}

describe('chatBackupFile', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedWrite.mockResolvedValue(undefined);
    mockedInfo.mockResolvedValue({ exists: true, isDirectory: false, size: 24 });
    mockedRead.mockResolvedValue('{"messages":[]}');
    mockedContentUri.mockResolvedValue('content://cache/backup.json');
    mockedIntent.mockResolvedValue({ resultCode: -1 });
    jest.spyOn(Share, 'share').mockResolvedValue({
      action: Share.sharedAction,
    });
  });

  afterEach(() => {
    setOs(originalOs);
    jest.restoreAllMocks();
  });

  it('builds a timestamped json file name', () => {
    expect(chatBackupFileName(new Date(2026, 11, 29, 0, 17))).toBe(
      'team-coach-chat-backup-20261229-0017.json',
    );
  });

  it('saves the Android backup into the folder the user picked', async () => {
    setOs('android');
    mockedSafPerms.mockResolvedValue({
      granted: true,
      directoryUri: 'content://tree/downloads',
    });
    mockedSafCreate.mockResolvedValue('content://tree/downloads/backup.json');

    await expect(
      saveChatBackupFile('{"messages":[]}', 'backup.json'),
    ).resolves.toEqual({
      status: 'saved',
      uri: 'content://tree/downloads/backup.json',
    });
    expect(mockedSafCreate).toHaveBeenCalledWith(
      'content://tree/downloads',
      'backup',
      'application/json',
    );
    expect(mockedWrite).toHaveBeenCalledWith(
      'content://tree/downloads/backup.json',
      '{"messages":[]}',
    );
    expect(mockedIntent).not.toHaveBeenCalled();
  });

  it('returns cancelled when the Android folder picker is dismissed', async () => {
    setOs('android');
    mockedSafPerms.mockResolvedValue({ granted: false });

    await expect(saveChatBackupFile('{"messages":[]}')).resolves.toEqual({
      status: 'cancelled',
    });
    expect(mockedSafCreate).not.toHaveBeenCalled();
  });

  it('does not report saved when the Android destination file is missing', async () => {
    setOs('android');
    mockedSafPerms.mockResolvedValue({
      granted: true,
      directoryUri: 'content://tree/downloads',
    });
    mockedSafCreate.mockResolvedValue('content://tree/downloads/backup.json');
    mockedInfo
      .mockResolvedValueOnce({ exists: true, isDirectory: false })
      .mockResolvedValueOnce({ exists: false, isDirectory: false });

    await expect(
      saveChatBackupFile('{"messages":[]}', 'backup.json'),
    ).resolves.toEqual({ status: 'cancelled' });
    expect(mockedIntent).toHaveBeenCalled();
  });

  it('saves the iOS backup file after the share sheet completes', async () => {
    setOs('ios');

    await expect(
      saveChatBackupFile('{"messages":[]}', 'backup.json'),
    ).resolves.toEqual({
      status: 'saved',
      uri: 'file:///doc/backup.json',
    });
    expect(Share.share).toHaveBeenCalledWith({
      url: 'file:///doc/backup.json',
      title: 'Chat backup',
    });
  });

  it('shares the iOS backup file and treats a dismiss as cancelled', async () => {
    setOs('ios');
    (Share.share as jest.Mock).mockResolvedValue({
      action: Share.dismissedAction,
    });

    await expect(
      saveChatBackupFile('{"messages":[]}', 'backup.json'),
    ).resolves.toEqual({ status: 'cancelled' });
    expect(mockedWrite).toHaveBeenCalledWith(
      'file:///doc/backup.json',
      '{"messages":[]}',
    );
  });

  it('rejects json that is not a chat backup', () => {
    expect(() => parseChatBackupJson('{"hello":true}')).toThrow(
      'This file is not a chat backup',
    );
  });

  it('reads a picked restore file', async () => {
    mockedPicker.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///picked.json', name: 'picked.json' }],
    });
    mockedRead.mockResolvedValue('{"messages":[{"id":"m1"}]}');

    await expect(pickChatBackupJson()).resolves.toBe(
      '{"messages":[{"id":"m1"}]}',
    );
  });

  it('returns null when restore picking is cancelled', async () => {
    mockedPicker.mockResolvedValue({ canceled: true, assets: [] });
    await expect(pickChatBackupJson()).resolves.toBeNull();
  });
});
