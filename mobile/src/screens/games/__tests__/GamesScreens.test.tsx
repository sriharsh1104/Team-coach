import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { GamesHubScreen } from '../GamesHubScreen';
import { GameRoomScreen } from '../GameRoomScreen';
import { useGamesSocket } from '../../../games/useGamesSocket';
import { useAuth } from '../../../auth/AuthContext';
import * as orgApi from '../../../api/org';
import type { RoomView } from '../../../api/games';

const mockNavigate = jest.fn();
const mockGoBack = jest.fn();
let mockRouteParams: Record<string, unknown> = {};
jest.mock('@react-navigation/native', () => {
  const React = require('react');
  return {
    useNavigation: () => ({
      navigate: mockNavigate,
      goBack: mockGoBack,
      addListener: () => () => undefined,
    }),
    useRoute: () => ({ params: mockRouteParams }),
    useFocusEffect: (cb: () => (() => void) | void) => {
      React.useEffect(cb, []);
    },
  };
});
jest.mock('../../../games/useGamesSocket', () => {
  const actual = jest.requireActual('../../../games/useGamesSocket');
  return { ...actual, useGamesSocket: jest.fn() };
});
jest.mock('../../../auth/AuthContext');
jest.mock('../../../api/org');

const mockedSocket = useGamesSocket as jest.Mock;
const mockedUseAuth = useAuth as jest.Mock;
const mockedOrg = orgApi as jest.Mocked<typeof orgApi>;

function api(overrides: Partial<ReturnType<typeof useGamesSocket>> = {}) {
  return {
    connected: true,
    latestRoom: () => null,
    listRooms: jest.fn().mockResolvedValue([]),
    currentRoom: jest.fn().mockResolvedValue(null),
    createRoom: jest.fn(),
    joinRoom: jest.fn(),
    leaveRoom: jest.fn().mockResolvedValue(null),
    spectateRoom: jest.fn(),
    unspectateRoom: jest.fn().mockResolvedValue(null),
    startGame: jest.fn(),
    rematch: jest.fn(),
    invite: jest.fn().mockResolvedValue(null),
    members: jest.fn().mockResolvedValue([]),
    inviteAll: jest.fn().mockResolvedValue({ sentIds: [], skippedIds: [], total: 0 }),
    rpsPick: jest.fn(),
    ludoRoll: jest.fn(),
    ludoMove: jest.fn(),
    bootsSetFleet: jest.fn(),
    bootsPlace: jest.fn(),
    bootsPlaceRandom: jest.fn(),
    bootsClear: jest.fn(),
    bootsReady: jest.fn(),
    bootsFire: jest.fn(),
    cutDraw: jest.fn(),
    colorStackMove: jest.fn(),
    poolShoot: jest.fn(),
    carromStrike: jest.fn(),
    tictactoePlace: jest.fn(),
    sudokuPlace: jest.fn(),
    sudokuHint: jest.fn(),
    unoPlay: jest.fn(),
    unoDraw: jest.fn(),
    unoPass: jest.fn(),
    unoCall: jest.fn(),
    raceInput: jest.fn(),
    onRaceTick: jest.fn(() => () => {}),
    ...overrides,
  };
}

function lobbyRoom(overrides: Partial<RoomView> = {}): RoomView {
  return {
    id: 'r1',
    orgId: 'org',
    game: 'rps',
    title: 'Stone Paper Scissors',
    hostId: 'me',
    status: 'lobby',
    players: [{ userId: 'me', name: 'Me', avatarUrl: null, seat: 0, connected: true }],
    spectators: [],
    spectatable: false,
    minPlayers: 2,
    maxPlayers: 2,
    createdAt: Date.now(),
    rps: null,
    ludo: null,
    boots: null,
    cut: null,
    chess: null,
    uno: null,
    race: null,
    colorstack: null,
    pool: null,
    carrom: null,
    tictactoe: null,
    sudoku: null,
    bootsFleet: null,
    deadline: null,
    voiceCount: 0,
    ...overrides,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockedUseAuth.mockReturnValue({ user: { id: 'me', name: 'Me' } });
  mockedOrg.getMyOrg.mockResolvedValue({ members: [] } as any);
  mockRouteParams = {};
});

describe('GamesHubScreen', () => {
  it('lists both games and joins an open room', async () => {
    const joinRoom = jest.fn().mockResolvedValue(lobbyRoom({ hostId: 'other' }));
    mockedSocket.mockReturnValue(
      api({
        joinRoom,
        listRooms: jest.fn().mockResolvedValue([
          lobbyRoom({
            id: 'open1',
            hostId: 'other',
            players: [{ userId: 'other', name: 'Riya', avatarUrl: null, seat: 0, connected: true }],
          }),
        ]),
      }),
    );
    render(<GamesHubScreen />);
    expect(screen.getByText('Stone Paper Scissors')).toBeTruthy();
    expect(screen.getByText('Ludo')).toBeTruthy();
    expect(screen.getByText('Cut')).toBeTruthy();
    await screen.findByText(/Riya · 1\/2 joined/);
    fireEvent.press(screen.getByLabelText('Join Stone Paper Scissors'));
    await waitFor(() => expect(joinRoom).toHaveBeenCalledWith('open1'));
    expect(mockNavigate).toHaveBeenCalledWith('GameRoom', { roomId: 'r1', game: 'rps' });
  });

  it('asks before leaving a running game to start or join another room', async () => {
    const confirmSpy = jest
      .spyOn(require('../../../ui/confirmAsync'), 'confirmAsync')
      .mockResolvedValue(true);
    const createRoom = jest.fn().mockResolvedValue(lobbyRoom({ id: 'r2' }));
    mockedSocket.mockReturnValue(
      api({
        createRoom,
        currentRoom: jest.fn().mockResolvedValue(lobbyRoom({ id: 'busy', status: 'playing' })),
      }),
    );
    render(<GamesHubScreen />);
    await screen.findByText(/Game in progress/);

    fireEvent.press(screen.getByLabelText('Create Stone Paper Scissors room'));
    await waitFor(() =>
      expect(confirmSpy).toHaveBeenCalledWith(
        'Leave your running game?',
        expect.stringContaining('forfeit'),
        'Leave & continue',
        'Stay',
        true,
      ),
    );
    await waitFor(() => expect(createRoom).toHaveBeenCalledWith('rps', 2));
    confirmSpy.mockRestore();
  });

  it('creates an RPS room straight away (no player-count prompt for 2-player games)', async () => {
    const createRoom = jest.fn().mockResolvedValue(lobbyRoom());
    mockedSocket.mockReturnValue(api({ createRoom }));
    render(<GamesHubScreen />);
    fireEvent.press(screen.getByLabelText('Create Stone Paper Scissors room'));
    await waitFor(() => expect(createRoom).toHaveBeenCalledWith('rps', 2));
    expect(mockNavigate).toHaveBeenCalledWith('GameRoom', { roomId: 'r1', game: 'rps' });
  });

  it('Cut: asks for 2–4 players then creates the room', async () => {
    const createRoom = jest
      .fn()
      .mockResolvedValue(lobbyRoom({ game: 'cut', title: 'Cut', maxPlayers: 3 }));
    mockedSocket.mockReturnValue(api({ createRoom }));
    render(<GamesHubScreen />);
    fireEvent.press(screen.getByLabelText('Create Cut room'));
    await screen.findByText('How many players?');
    expect(screen.getByLabelText('2 players')).toBeTruthy();
    expect(screen.getByLabelText('4 players')).toBeTruthy();
    expect(screen.queryByLabelText('5 players')).toBeNull();
    fireEvent.press(screen.getByLabelText('3 players'));
    await waitFor(() => expect(createRoom).toHaveBeenCalledWith('cut', 3));
  });

  it('Color Stack: asks for 2–4 players then creates the room', async () => {
    const createRoom = jest
      .fn()
      .mockResolvedValue(lobbyRoom({ game: 'colorstack', title: 'Color Stack', maxPlayers: 4 }));
    mockedSocket.mockReturnValue(api({ createRoom }));
    render(<GamesHubScreen />);
    fireEvent.press(screen.getByLabelText('Create Color Stack room'));
    await screen.findByText('How many players?');
    fireEvent.press(screen.getByLabelText('4 players'));
    await waitFor(() => expect(createRoom).toHaveBeenCalledWith('colorstack', 4));
  });

  it('Tic Tac Toe: creates the room straight away (fixed 2-player game)', async () => {
    const createRoom = jest
      .fn()
      .mockResolvedValue(lobbyRoom({ game: 'tictactoe', title: 'Tic Tac Toe', maxPlayers: 2 }));
    mockedSocket.mockReturnValue(api({ createRoom }));
    render(<GamesHubScreen />);
    fireEvent.press(screen.getByLabelText('Create Tic Tac Toe room'));
    await waitFor(() => expect(createRoom).toHaveBeenCalledWith('tictactoe', 2));
  });

  it('8-Ball Pool: creates the room straight away (fixed 2-player game)', async () => {
    const createRoom = jest
      .fn()
      .mockResolvedValue(lobbyRoom({ game: 'pool', title: '8-Ball Pool', maxPlayers: 2 }));
    mockedSocket.mockReturnValue(api({ createRoom }));
    render(<GamesHubScreen />);
    fireEvent.press(screen.getByLabelText('Create 8-Ball Pool room'));
    await waitFor(() => expect(createRoom).toHaveBeenCalledWith('pool', 2));
  });

  it('Carrom: asks for 2–4 players then creates the room', async () => {
    const createRoom = jest
      .fn()
      .mockResolvedValue(lobbyRoom({ game: 'carrom', title: 'Carrom', maxPlayers: 4 }));
    mockedSocket.mockReturnValue(api({ createRoom }));
    render(<GamesHubScreen />);
    fireEvent.press(screen.getByLabelText('Create Carrom room'));
    await screen.findByText('How many players?');
    fireEvent.press(screen.getByLabelText('4 players'));
    await waitFor(() => expect(createRoom).toHaveBeenCalledWith('carrom', 4));
  });

  it('Live now: lists a watchable Chess match and starts watching it on tap', async () => {
    const spectateRoom = jest.fn().mockResolvedValue(
      lobbyRoom({ id: 'live1', game: 'chess', title: 'Chess', status: 'playing' }),
    );
    mockedSocket.mockReturnValue(
      api({
        spectateRoom,
        listRooms: jest.fn().mockResolvedValue([
          lobbyRoom({
            id: 'live1',
            game: 'chess',
            title: 'Chess',
            status: 'playing',
            spectatable: true,
            players: [
              { userId: 'other1', name: 'Riya', avatarUrl: null, seat: 0, connected: true },
              { userId: 'other2', name: 'Arjun', avatarUrl: null, seat: 1, connected: true },
            ],
          }),
        ]),
      }),
    );
    render(<GamesHubScreen />);
    await screen.findByText('Live now');
    expect(screen.getByText('Riya vs Arjun')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Watch Chess'));
    await waitFor(() => expect(spectateRoom).toHaveBeenCalledWith('live1'));
    expect(mockNavigate).toHaveBeenCalledWith('GameRoom', {
      roomId: 'live1',
      game: 'chess',
      spectate: true,
    });
  });
});

describe('GameRoomScreen', () => {
  it('lobby: host sees players, invite list, and a disabled Start until enough players', async () => {
    mockRouteParams = { roomId: 'r1', game: 'rps' };
    const invite = jest.fn().mockResolvedValue(null);
    const inviteAll = jest.fn().mockResolvedValue({ sentIds: ['u2'], skippedIds: [], total: 1 });
    mockedSocket.mockReturnValue(api({
      joinRoom: jest.fn().mockResolvedValue(lobbyRoom()),
      invite,
      members: jest.fn().mockResolvedValue([{ userId: 'u2', name: 'Arjun', avatarUrl: null }]),
      inviteAll,
    }));
    render(<GameRoomScreen />);
    await screen.findByText('Me (You)');
    expect(screen.getByText('Need 1 more')).toBeTruthy();
    await screen.findByText('Arjun');
    fireEvent.press(screen.getByLabelText('Notify Arjun'));
    await waitFor(() => expect(invite).toHaveBeenCalledWith('r1', 'u2'));
    await screen.findByLabelText('Notified Arjun');
    expect(screen.getByLabelText('Invite via WhatsApp')).toBeTruthy();
    expect(screen.getByLabelText('Invite via Discord')).toBeTruthy();
    expect(screen.getByLabelText('Invite via Telegram')).toBeTruthy();
    // Cooldown: the bell stays disabled right after notifying.
    expect(screen.queryByLabelText('Notify Arjun')).toBeNull();
    fireEvent.press(screen.getByLabelText('Notify all teammates'));
    await waitFor(() => expect(inviteAll).toHaveBeenCalledWith('r1'));
  });

  it('playing RPS: shows scores/round, sends my pick, and disables picks once picked', async () => {
    mockRouteParams = { roomId: 'r1', game: 'rps' };
    const rpsPick = jest.fn().mockResolvedValue(null);
    const playing = lobbyRoom({
      status: 'playing',
      players: [
        { userId: 'me', name: 'Me', avatarUrl: null, seat: 0, connected: true },
        { userId: 'u2', name: 'Arjun', avatarUrl: null, seat: 1, connected: true },
      ],
      rps: {
        playerIds: ['me', 'u2'],
        round: 2,
        maxRounds: 3,
        winsNeeded: 2,
        scores: { me: 1, u2: 0 },
        picked: { me: false, u2: true },
        phase: 'picking',
        lastResult: null,
        history: [
          { round: 1, picks: { me: 'paper', u2: 'stone' }, winnerId: 'me' },
        ],
        winnerId: null,
      },
    });
    mockedSocket.mockReturnValue(api({ joinRoom: jest.fn().mockResolvedValue(playing), rpsPick }));
    render(<GameRoomScreen />);
    await screen.findByText('2/3');
    expect(screen.getByText('Make your pick')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Pick Scissors'));
    await waitFor(() => expect(rpsPick).toHaveBeenCalledWith('r1', 'scissors'));
  });

  it('finished: shows the winner and a Play again button that calls rematch', async () => {
    mockRouteParams = { roomId: 'r1', game: 'rps' };
    const rematch = jest.fn().mockResolvedValue(null);
    const done = lobbyRoom({
      status: 'finished',
      players: [
        { userId: 'me', name: 'Me', avatarUrl: null, seat: 0, connected: true },
        { userId: 'u2', name: 'Arjun', avatarUrl: null, seat: 1, connected: true },
      ],
      rps: {
        playerIds: ['me', 'u2'],
        round: 2,
        maxRounds: 3,
        winsNeeded: 2,
        scores: { me: 2, u2: 0 },
        picked: { me: true, u2: true },
        phase: 'done',
        lastResult: null,
        history: [],
        winnerId: 'me',
      },
    });
    mockedSocket.mockReturnValue(api({ joinRoom: jest.fn().mockResolvedValue(done), rematch }));
    render(<GameRoomScreen />);
    await screen.findByText('You won!');
    expect(screen.getByText('2 – 0')).toBeTruthy();
    fireEvent.press(screen.getByText('Play again'));
    await waitFor(() => expect(rematch).toHaveBeenCalledWith('r1'));
  });

  it('finished chess: keeps the board and announces the win with rematch', async () => {
    mockRouteParams = { roomId: 'r1', game: 'chess' };
    const rematch = jest.fn().mockResolvedValue(null);
    const done = lobbyRoom({
      game: 'chess',
      title: 'Chess',
      status: 'finished',
      spectatable: true,
      players: [
        { userId: 'me', name: 'Me', avatarUrl: null, seat: 0, connected: true },
        { userId: 'u2', name: 'Arjun', avatarUrl: null, seat: 1, connected: true },
      ],
      chess: {
        playerIds: ['me', 'u2'],
        board: Array(64).fill(null),
        turn: 'b',
        yourColor: 'w',
        legalMoves: [],
        inCheck: false,
        phase: 'done',
        winnerId: 'me',
        endReason: 'checkmate',
        lastMove: null,
        history: [],
        halfmoveClock: 0,
        fullmove: 1,
        captured: { w: [], b: [] },
      },
    });
    mockedSocket.mockReturnValue(api({ joinRoom: jest.fn().mockResolvedValue(done), rematch }));
    render(<GameRoomScreen />);
    await screen.findByText('You won');
    expect(screen.getAllByText(/Checkmate/).length).toBeGreaterThan(0);
    fireEvent.press(screen.getByText('Play again'));
    await waitFor(() => expect(rematch).toHaveBeenCalledWith('r1'));
  });

  it('finished chess draw: announces Draw, not a loss', async () => {
    mockRouteParams = { roomId: 'r1', game: 'chess' };
    const done = lobbyRoom({
      game: 'chess',
      title: 'Chess',
      status: 'finished',
      spectatable: true,
      players: [
        { userId: 'me', name: 'Me', avatarUrl: null, seat: 0, connected: true },
        { userId: 'u2', name: 'Arjun', avatarUrl: null, seat: 1, connected: true },
      ],
      chess: {
        playerIds: ['me', 'u2'],
        board: Array(64).fill(null),
        turn: 'b',
        yourColor: 'w',
        legalMoves: [],
        inCheck: false,
        phase: 'done',
        winnerId: null,
        endReason: 'stalemate',
        lastMove: null,
        history: [],
        halfmoveClock: 0,
        fullmove: 1,
        captured: { w: [], b: [] },
      },
    });
    mockedSocket.mockReturnValue(api({ joinRoom: jest.fn().mockResolvedValue(done) }));
    render(<GameRoomScreen />);
    await screen.findByText('Draw');
    expect(screen.getAllByText(/Stalemate/).length).toBeGreaterThan(0);
  });

  it('playing Ludo: renders the board, only lets the current player roll', async () => {
    mockRouteParams = { roomId: 'r1', game: 'ludo' };
    const ludoRoll = jest.fn().mockResolvedValue(null);
    const playing = lobbyRoom({
      game: 'ludo',
      title: 'Ludo',
      status: 'playing',
      maxPlayers: 4,
      players: [
        { userId: 'me', name: 'Me', avatarUrl: null, seat: 0, connected: true },
        { userId: 'u2', name: 'Arjun', avatarUrl: null, seat: 1, connected: true },
      ],
      ludo: {
        turnOrder: ['me', 'u2'],
        colors: { me: 'red', u2: 'yellow' },
        tokens: { me: [-1, -1, 3, 57], u2: [-1, 0, -1, -1] },
        turnIndex: 0,
        phase: 'roll',
        dice: null,
        movable: [],
        sixStreak: 0,
        winnerId: null,
        ranking: [],
        lastEvent: null,
        version: 1,
      },
      deadline: Date.now() + 30_000,
    });
    mockedSocket.mockReturnValue(api({ joinRoom: jest.fn().mockResolvedValue(playing), ludoRoll }));
    render(<GameRoomScreen />);
    await screen.findByText('Your turn — roll (1 or 6 leaves base)');
    expect(screen.getByText('1/4')).toBeTruthy(); // one of my tokens is home
    fireEvent.press(screen.getByLabelText('Roll dice'));
    await waitFor(() => expect(ludoRoll).toHaveBeenCalledWith('r1'));
  });

  it('spectating Ludo: spectates instead of joining, shows Watching/Stop watching, and never rolls', async () => {
    mockRouteParams = { roomId: 'r1', game: 'ludo', spectate: true };
    const ludoRoll = jest.fn().mockResolvedValue(null);
    const unspectateRoom = jest.fn().mockResolvedValue(null);
    const watching = lobbyRoom({
      game: 'ludo',
      title: 'Ludo',
      status: 'playing',
      maxPlayers: 4,
      spectatable: true,
      spectators: [{ userId: 'me', name: 'Me', avatarUrl: null }],
      // 'me' is NOT in players — that is what marks this client as a
      // spectator rather than one of the two actual players.
      players: [
        { userId: 'u1', name: 'Priya', avatarUrl: null, seat: 0, connected: true },
        { userId: 'u2', name: 'Arjun', avatarUrl: null, seat: 1, connected: true },
      ],
      ludo: {
        turnOrder: ['u1', 'u2'],
        colors: { u1: 'red', u2: 'yellow' },
        tokens: { u1: [-1, -1, 3, 57], u2: [-1, 0, -1, -1] },
        turnIndex: 0,
        phase: 'roll',
        dice: null,
        movable: [],
        sixStreak: 0,
        winnerId: null,
        ranking: [],
        lastEvent: null,
        version: 1,
      },
      deadline: Date.now() + 30_000,
    });
    const spectateRoom = jest.fn().mockResolvedValue(watching);
    const joinRoom = jest.fn();
    mockedSocket.mockReturnValue(api({ spectateRoom, joinRoom, ludoRoll, unspectateRoom }));
    render(<GameRoomScreen />);

    await screen.findByText(/Watching/);
    expect(joinRoom).not.toHaveBeenCalled();
    expect(spectateRoom).toHaveBeenCalledWith('r1');

    // The roll button exists (it is u1's turn, not mine) but is wired
    // through `busy`, which spectating forces on — tapping it must not call
    // through to the server.
    fireEvent.press(screen.getByLabelText('Roll dice'));
    expect(ludoRoll).not.toHaveBeenCalled();

    fireEvent.press(screen.getByLabelText('Stop watching'));
    await waitFor(() => expect(unspectateRoom).toHaveBeenCalled());
    expect(mockGoBack).toHaveBeenCalled();
  });

  it('playing Tic Tac Toe: places a mark on your turn', async () => {
    mockRouteParams = { roomId: 'r1', game: 'tictactoe' };
    const tictactoePlace = jest.fn().mockResolvedValue(null);
    const playing = lobbyRoom({
      game: 'tictactoe',
      title: 'Tic Tac Toe',
      status: 'playing',
      spectatable: true,
      players: [
        { userId: 'me', name: 'Me', avatarUrl: null, seat: 0, connected: true },
        { userId: 'u2', name: 'Arjun', avatarUrl: null, seat: 1, connected: true },
      ],
      tictactoe: {
        playerIds: ['me', 'u2'],
        phase: 'play',
        winnerId: null,
        lastEvent: 'X goes first',
        version: 1,
        board: Array(9).fill(null),
        marks: { me: 'X', u2: 'O' },
        turnId: 'me',
        winningLine: null,
        isDraw: false,
        endReason: null,
      },
    });
    mockedSocket.mockReturnValue(
      api({ joinRoom: jest.fn().mockResolvedValue(playing), tictactoePlace }),
    );
    render(<GameRoomScreen />);
    await screen.findByText('Your Turn');
    fireEvent.press(screen.getByLabelText('Cell 5 Empty'));
    await waitFor(() => expect(tictactoePlace).toHaveBeenCalledWith('r1', 4));
  });

  it('Sudoku: asks for 2–4 players then creates the room', async () => {
    const createRoom = jest
      .fn()
      .mockResolvedValue(lobbyRoom({ game: 'sudoku', title: 'Sudoku', maxPlayers: 4 }));
    mockedSocket.mockReturnValue(api({ createRoom }));
    render(<GamesHubScreen />);
    fireEvent.press(screen.getByLabelText('Create Sudoku room'));
    await screen.findByText('How many players?');
    fireEvent.press(screen.getByLabelText('3 players'));
    await waitFor(() => expect(createRoom).toHaveBeenCalledWith('sudoku', 3));
  });

  it('playing Sudoku: places a number on your turn', async () => {
    mockRouteParams = { roomId: 'r1', game: 'sudoku' };
    const sudokuPlace = jest.fn().mockResolvedValue(null);
    const grid = Array(81).fill(0);
    grid[0] = 5;
    const playing = lobbyRoom({
      game: 'sudoku',
      title: 'Sudoku',
      status: 'playing',
      spectatable: true,
      maxPlayers: 2,
      players: [
        { userId: 'me', name: 'Me', avatarUrl: null, seat: 0, connected: true },
        { userId: 'u2', name: 'Arjun', avatarUrl: null, seat: 1, connected: true },
      ],
      sudoku: {
        playerIds: ['me', 'u2'],
        phase: 'play',
        winnerId: null,
        lastEvent: 'Game started. Fill the board with correct numbers.',
        version: 1,
        grid,
        given: grid.map((v) => v !== 0),
        filledBy: Array(81).fill(null),
        scores: { me: 0, u2: 0 },
        lives: { me: 3, u2: 3 },
        hintsLeft: { me: 3, u2: 3 },
        out: { me: false, u2: false },
        turnId: 'me',
        isTie: false,
        remaining: [9, 9, 9, 9, 8, 9, 9, 9, 9],
        endReason: null,
      },
    });
    mockedSocket.mockReturnValue(
      api({ joinRoom: jest.fn().mockResolvedValue(playing), sudokuPlace }),
    );
    render(<GameRoomScreen />);
    await screen.findByText('Your Turn');
    fireEvent.press(screen.getByLabelText('Row 1 Column 2 Empty'));
    fireEvent.press(screen.getByLabelText('Place 7'));
    await waitFor(() => expect(sudokuPlace).toHaveBeenCalledWith('r1', 1, 7));
  });
});
