import { act, renderHook } from '@testing-library/react-native';
import { useGameVoice, GameRoomStatus } from '../useGameVoice';
import { useVoiceContext } from '../../voice/VoiceContext';
import { loadGameVoiceAutoJoin } from '../gameVoicePrefs';
import { getToken } from '../../storage/tokenStorage';

jest.mock('@react-navigation/native', () => {
  const navigation = { addListener: jest.fn(() => jest.fn()) };
  return { useNavigation: () => navigation };
});
jest.mock('../../voice/VoiceContext');
jest.mock('../gameVoicePrefs');
jest.mock('../../storage/tokenStorage');

const mockedUseVoiceContext = useVoiceContext as jest.Mock;
const mockedLoadAutoJoin = loadGameVoiceAutoJoin as jest.Mock;
const mockedGetToken = getToken as jest.Mock;

const activate = jest.fn();
const deactivate = jest.fn();
const releaseGameVoice = jest.fn();
const setScreenFocused = jest.fn();

function mockContext(overrides: Record<string, unknown> = {}) {
  mockedUseVoiceContext.mockReturnValue({
    activate,
    deactivate,
    releaseGameVoice,
    controller: null,
    activationRoom: null,
    activationGameRoomId: null,
    setScreenFocused,
    ...overrides,
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockedLoadAutoJoin.mockResolvedValue(true);
  mockedGetToken.mockResolvedValue('tok');
  mockContext();
});

describe('useGameVoice', () => {
  it('releases this game room when the screen goes back', async () => {
    const { unmount } = renderHook(() => useGameVoice('r1', 'playing'));
    await act(async () => {});
    unmount();
    expect(releaseGameVoice).toHaveBeenCalledWith('r1');
  });

  it('auto-joins a live match', async () => {
    mockContext();
    renderHook(({ status }: { status: GameRoomStatus }) => useGameVoice('r1', status), {
      initialProps: { status: 'playing' },
    });
    await act(async () => {});
    expect(activate).toHaveBeenCalledWith(
      expect.objectContaining({ mode: 'self', room: 'game', gameRoomId: 'r1' }),
    );
  });

  it('keeps an explicit leave in effect instead of auto-rejoining, but resumes for the next match', async () => {
    const { result, rerender } = renderHook(
      ({ status }: { status: GameRoomStatus }) => useGameVoice('r1', status),
      { initialProps: { status: 'playing' } },
    );
    await act(async () => {});
    expect(activate).toHaveBeenCalledTimes(1);

    // The holder mounts and goes idle — the normal auto-join handshake.
    const joinA = jest.fn();
    mockContext({
      controller: { status: 'idle', join: joinA },
      activationRoom: 'game',
      activationGameRoomId: 'r1',
    });
    rerender({ status: 'playing' });
    expect(joinA).toHaveBeenCalledTimes(1);

    mockContext({
      controller: { status: 'connected', join: joinA },
      activationRoom: 'game',
      activationGameRoomId: 'r1',
    });
    rerender({ status: 'playing' });

    act(() => {
      result.current.leave();
    });
    expect(deactivate).toHaveBeenCalledTimes(1);

    // The controller bounces back to idle before the holder fully tears
    // down (a reconnect attempt racing the teardown, or just a re-render
    // landing mid-cleanup) — this used to auto-rejoin right away.
    const joinB = jest.fn();
    mockContext({
      controller: { status: 'idle', join: joinB },
      activationRoom: 'game',
      activationGameRoomId: 'r1',
    });
    rerender({ status: 'playing' });
    expect(joinB).not.toHaveBeenCalled();

    // The match ends and a fresh one begins — auto-join should work again.
    mockContext({ controller: null, activationRoom: null, activationGameRoomId: null });
    rerender({ status: 'finished' });
    rerender({ status: 'playing' });
    await act(async () => {});
    expect(activate).toHaveBeenCalledTimes(2);

    const joinC = jest.fn();
    mockContext({
      controller: { status: 'idle', join: joinC },
      activationRoom: 'game',
      activationGameRoomId: 'r1',
    });
    rerender({ status: 'playing' });
    expect(joinC).toHaveBeenCalledTimes(1);
  });

  it('leaves automatically the moment the match finishes while connected', async () => {
    const { rerender } = renderHook(
      ({ status }: { status: GameRoomStatus }) => useGameVoice('r1', status),
      { initialProps: { status: 'playing' } },
    );
    await act(async () => {});

    mockContext({
      controller: { status: 'connected', join: jest.fn() },
      activationRoom: 'game',
      activationGameRoomId: 'r1',
    });
    rerender({ status: 'playing' });
    expect(deactivate).not.toHaveBeenCalled();

    rerender({ status: 'finished' });
    expect(deactivate).toHaveBeenCalledTimes(1);
  });

  it('exposes the connected controller instead of looking idle/unjoined', async () => {
    const { result, rerender } = renderHook(
      ({ status }: { status: GameRoomStatus }) => useGameVoice('r1', status),
      { initialProps: { status: 'playing' } },
    );
    await act(async () => {});
    // Still mid-activation: nothing to show as connected yet.
    expect(result.current.controller).toBeNull();

    mockContext({
      controller: { status: 'idle', join: jest.fn() },
      activationRoom: 'game',
      activationGameRoomId: 'r1',
    });
    rerender({ status: 'playing' });

    mockContext({
      controller: { status: 'connected', join: jest.fn() },
      activationRoom: 'game',
      activationGameRoomId: 'r1',
    });
    rerender({ status: 'playing' });
    expect(result.current.controller).not.toBeNull();
    expect(result.current.controller?.status).toBe('connected');
  });
});
