import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { GAME_CATALOG, GameKind, RoomView } from '../../api/games';
import { tryGames, useGamesSocket } from '../../games/useGamesSocket';
import { ListSkeleton } from '../../ui/ListSkeleton';

const WEB_GAMES = new Set(GAME_CATALOG.map((g) => g.id));

/**
 * Games hub: create a room (Chess or Ludo), drop into a teammate's open one,
 * or watch a live match. Web port of mobile's GamesHubScreen.tsx — only the
 * games in GAME_CATALOG render here, so the open-rooms / live-now lists only
 * ever show those kinds.
 */
export function GamesHubPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const meId = user?.id ?? '';
  const [rooms, setRooms] = useState<RoomView[]>([]);
  const [mine, setMine] = useState<RoomView | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Only Ludo needs this — it has a player-count choice (2–4); Chess always
  // creates straight away since min === max.
  const [playerPick, setPlayerPick] = useState<GameKind | null>(null);

  const refresh = useCallback(async () => {
    const [list, current] = await Promise.all([
      tryGames(() => games.listRooms(), setError),
      tryGames(() => games.currentRoom(), () => undefined),
    ]);
    if (list) setRooms(list);
    setMine(current ?? null);
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const games = useGamesSocket({
    onRoomsChanged: () => void refresh(),
    onRoom: (room) => {
      if (room.players.some((p) => p.userId === meId)) setMine(room);
    },
  });

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const openRoom = (room: RoomView, spectate?: boolean) => {
    navigate(`/games/${room.id}${spectate ? '?spectate=1' : ''}`);
  };

  const createRoom = async (game: GameKind, maxPlayers?: number) => {
    setBusy(true);
    const room = await tryGames(() => games.createRoom(game, maxPlayers), setError);
    setBusy(false);
    if (room) openRoom(room);
  };

  const create = (game: GameKind) => {
    const spec = GAME_CATALOG.find((g) => g.id === game)!;
    if (spec.minPlayers !== spec.maxPlayers) {
      setPlayerPick(game);
      return;
    }
    void createRoom(game);
  };

  const join = async (roomId: string) => {
    setBusy(true);
    const room = await tryGames(() => games.joinRoom(roomId), setError);
    setBusy(false);
    if (room) openRoom(room);
  };

  const webRooms = rooms.filter((r) => WEB_GAMES.has(r.game));
  const openRooms = webRooms.filter(
    (r) => r.status === 'lobby' && !r.players.some((p) => p.userId === meId),
  );
  const liveToWatch = webRooms.filter(
    (r) => r.status === 'playing' && r.spectatable && !r.players.some((p) => p.userId === meId),
  );
  const pickSpec = playerPick ? GAME_CATALOG.find((g) => g.id === playerPick)! : null;

  return (
    <>
      <div className="topbar">
        <div>
          <h1>Games</h1>
          <p>Play with your team</p>
        </div>
      </div>

      <div className="content games-hub">
        {error ? <p className="error">{error}</p> : null}

        {mine ? (
          <button type="button" className="games-mine-card" onClick={() => openRoom(mine)}>
            <span className="games-live-dot" />
            <div>
              <strong>
                {mine.status === 'playing' ? 'Game in progress' : 'Your room'} · {mine.title}
              </strong>
              <span>
                {mine.players.length}/{mine.maxPlayers} players · tap to open
              </span>
            </div>
          </button>
        ) : null}

        {/* Live + open rooms above the create catalog — matches mobile hub. */}
        {liveToWatch.length > 0 ? (
          <>
            <h2 className="games-section">Live now</h2>
            <div className="list">
              {liveToWatch.map((item) => {
                const spec = GAME_CATALOG.find((g) => g.id === item.game);
                return (
                  <div key={item.id} className="list-row" style={{ cursor: 'default' }}>
                    <span className="games-avatar games-avatar-empty">{spec?.emoji}</span>
                    <div className="games-row-main">
                      <strong>{item.players.map((p) => p.name).join(' vs ')}</strong>
                      <span className="muted">
                        {item.title}
                        {item.spectators.length > 0 ? ` · ${item.spectators.length} watching` : ''}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="btn"
                      disabled={busy}
                      onClick={() => openRoom(item, true)}
                    >
                      Watch
                    </button>
                  </div>
                );
              })}
            </div>
          </>
        ) : null}

        <h2 className="games-section">Open rooms</h2>
        {loading && openRooms.length === 0 ? <ListSkeleton rows={4} /> : null}
        {!loading && openRooms.length === 0 ? (
          <p className="muted">No one is hosting right now. Create a room and your teammates will see it here.</p>
        ) : null}
        <div className="list">
          {openRooms.map((item) => {
            const full = item.players.length >= item.maxPlayers;
            const host = item.players.find((p) => p.userId === item.hostId);
            const spec = GAME_CATALOG.find((g) => g.id === item.game);
            return (
              <div key={item.id} className="list-row" style={{ cursor: 'default' }}>
                <span className="games-avatar games-avatar-empty">{spec?.emoji}</span>
                <div className="games-row-main">
                  <strong>
                    {host?.name ? `${host.name}'s ` : ''}
                    {item.title}
                  </strong>
                  <span className="muted">
                    {host?.name ?? 'Someone'} · {item.players.length}/{item.maxPlayers} players
                  </span>
                </div>
                <button
                  type="button"
                  className="btn games-row-btn"
                  disabled={full || busy}
                  onClick={() => void join(item.id)}
                >
                  {full ? 'Full' : 'Join'}
                </button>
              </div>
            );
          })}
        </div>

        <h2 className="games-section">Create a game</h2>
        <div className="games-cards">
          {GAME_CATALOG.map((spec) => (
            <button
              type="button"
              key={spec.id}
              className="games-card"
              onClick={() => create(spec.id)}
              disabled={busy}
            >
              <span className="games-card-emoji">{spec.emoji}</span>
              <strong>{spec.title}</strong>
              <span className="muted">{spec.tagline}</span>
              <span className="games-pill">{spec.players}</span>
              <span className="games-card-cta">Create room</span>
            </button>
          ))}
        </div>

        {!games.connected && !loading ? (
          <p className="muted">Connecting to games server…</p>
        ) : null}
      </div>

      {pickSpec ? (
        <div className="chess-promo-overlay games-pick-overlay" onClick={() => setPlayerPick(null)}>
          <div className="chess-promo-card" onClick={(e) => e.stopPropagation()}>
            <p>How many players?</p>
            <div className="chess-promo-row">
              {Array.from(
                { length: pickSpec.maxPlayers - pickSpec.minPlayers + 1 },
                (_, i) => pickSpec.minPlayers + i,
              ).map((count) => (
                <button
                  type="button"
                  key={count}
                  className="chess-promo-btn"
                  onClick={() => {
                    const game = playerPick!;
                    setPlayerPick(null);
                    void createRoom(game, count);
                  }}
                >
                  <span style={{ fontSize: 20 }}>{count}</span>
                  <span>players</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
