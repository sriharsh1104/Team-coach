import { Alert, Platform } from 'react-native';
import { confirmAsync, setConfirmHandler } from '../confirmAsync';

const originalOS = Platform.OS;

// jest-expo's test environment has no DOM, so `window.confirm` (used by the
// web branch of confirmAsync, which only ever runs in an actual browser)
// doesn't exist here — assign a stand-in jest.fn() to exercise it.
(global as any).window = { confirm: jest.fn() };

afterEach(() => {
  (Platform as any).OS = originalOS;
  setConfirmHandler(null);
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('confirmAsync', () => {
  it('uses window.confirm on web, since react-native-web\'s Alert.alert is a no-op', async () => {
    (Platform as any).OS = 'web';
    (window.confirm as jest.Mock).mockReturnValue(true);

    const result = await confirmAsync('Delete entry', 'Remove "test"?', 'Delete');

    expect(window.confirm).toHaveBeenCalledWith('Delete entry\n\nRemove "test"?');
    expect(result).toBe(true);
  });

  it('resolves false when window.confirm is dismissed on web', async () => {
    (Platform as any).OS = 'web';
    (window.confirm as jest.Mock).mockReturnValue(false);

    expect(await confirmAsync('Title', 'Message')).toBe(false);
  });

  it('uses the themed ConfirmModalHost when a handler is wired', async () => {
    (Platform as any).OS = 'android';
    setConfirmHandler((req) => req.resolve(true));

    expect(await confirmAsync('Delete entry', 'Remove "test"?', 'Delete')).toBe(true);
  });

  it('falls back to Alert.alert on native when no host is mounted', async () => {
    jest.useFakeTimers();
    (Platform as any).OS = 'ios';
    jest.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons) => {
      buttons?.find((b) => b.text === 'Delete')?.onPress?.(undefined as any);
    });

    const pending = confirmAsync('Delete entry', 'Remove "test"?', 'Delete');
    await jest.runAllTimersAsync();
    expect(await pending).toBe(true);
  });

  it('resolves false when Cancel is pressed on the Alert fallback', async () => {
    jest.useFakeTimers();
    (Platform as any).OS = 'android';
    jest.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons) => {
      buttons?.find((b) => b.text === 'Cancel')?.onPress?.(undefined as any);
    });

    const pending = confirmAsync('Title', 'Message');
    await jest.runAllTimersAsync();
    expect(await pending).toBe(false);
  });
});
