import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { resolveMediaUrl } from '../../api/client';
import { RoomView } from '../../api/games';
import { tryGames, useGamesSocket } from '../../games/useGamesSocket';
import { copyText } from '../../lib/copyText';
import { ChessBoard } from './ChessBoard';
import { LudoBoard } from './LudoBoard';

const WEB_GAMES = new Set(['chess', 'ludo']);

/**
 * One room, all three phases: lobby (players + invite + start), playing
 * (the board), finished (the board shows its own result card). Mirrors
 * mobile's GameRoomScreen.tsx, trimmed to what the web client supports —
 * Chess and Ludo so far, no voice bar, no reactions, no teammate-invite
 * picker yet.
 */
export function GameRoomPage() {
  const { roomId = '' } = useParams<{ roomId: string }>();
  const [searchParams] = useSearchParams();
  const spectateOnOpen = searchParams.get('spectate') === '1';
  const navigate = useNavigate();
  const { user } = useAuth();
  const meId = user?.id ?? '';

  const [room, setRoom] = useState<RoomView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const games = useGamesSocket({
    onRoom: (next) => {
      if (next.id !== roomId) return;
      setRoom(next);
    },
  });

  // (Re)join on open: this is also how a reconnect / tab refresh picks the
  // room back up.
  useEffect(() => {
    if (!roomId) return;
    let cancelled = false;
    (async () => {
      try {
        const r = spectateOnOpen
          ? await games.spectateRoom(roomId)
          : await games.joinRoom(roomId);
        if (!cancelled) setRoom(r);
      } catch (err) {
        if (!cancelled) setError((err as Error).message);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId]);

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    await tryGames(fn, setError);
    setBusy(false);
  };

  const isSpectating = !!room && !room.players.some((p) => p.userId === meId);

  const leave = useCallback(() => {
    const doLeave = async () => {
      if (isSpectating) {
        await tryGames(() => games.unspectateRoom(), setError);
      } else {
        await tryGames(() => games.leaveRoom(), setError);
      }
      navigate('/games');
    };
    if (!isSpectating && room?.status === 'playing') {
      if (!window.confirm('Leaving now counts as a forfeit. Leave anyway?')) return;
    }
    void doLeave();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [games, navigate, isSpectating, room?.status]);

  if (error && !room) {
    return (
      <>
        <div className="topbar">
          <div>
            <h1>Games</h1>
          </div>
        </div>
        <div className="content">
          <p className="error">{error}</p>
          <button type="button" className="btn" onClick={() => navigate('/games')}>
            Back to Games
          </button>
        </div>
      </>
    );
  }

  if (!room) {
    return (
      <>
        <div className="topbar">
          <div>
            <h1>Games</h1>
          </div>
        </div>
        <div className="content">
          <p className="muted">Loading…</p>
        </div>
      </>
    );
  }

  if (!WEB_GAMES.has(room.game)) {
    return (
      <>
        <div className="topbar">
          <div>
            <h1>{room.title}</h1>
          </div>
        </div>
        <div className="content">
          <p className="error">This game isn't available on the web yet — open it on the mobile app.</p>
          <button type="button" className="btn" onClick={() => navigate('/games')}>
            Back to Games
          </button>
        </div>
      </>
    );
  }

  const isHost = room.hostId === meId;
  const canStart = isHost && room.players.length >= room.minPlayers;
  const inviteUrl = `${window.location.origin}/games/${room.id}`;

  return (
    <>
      <div className="topbar">
        <div>
          <h1>{room.title}</h1>
          <p>
            {room.status === 'lobby'
              ? `Waiting for players · ${room.players.length}/${room.maxPlayers}`
              : room.status === 'playing'
                ? isSpectating
                  ? 'Watching'
                  : 'Live'
                : 'Finished'}
            {room.spectators.length > 0 ? ` · ${room.spectators.length} watching` : ''}
            {!games.connected ? ' · reconnecting…' : ''}
          </p>
        </div>
        <button type="button" className="btn btn-ghost" onClick={leave}>
          {isSpectating ? 'Stop watching' : 'Leave'}
        </button>
      </div>

      <div className="content games-room">
        {error ? <p className="error">{error}</p> : null}

        {room.status === 'lobby' ? (
          <>
            <div className="list">
              {room.players.map((p) => {
                const src = resolveMediaUrl(p.avatarUrl);
                return (
                  <div key={p.userId} className="list-row" style={{ cursor: 'default' }}>
                    <span className="games-avatar">
                      {src ? <img src={src} alt="" /> : <span>{(p.name[0] ?? '?').toUpperCase()}</span>}
                    </span>
                    <div>
                      <strong>
                        {p.name}
                        {p.userId === meId ? ' (You)' : ''}
                      </strong>
                      <span>
                        {p.userId === room.hostId ? 'Host' : 'Player'}
                        {!p.connected ? ' · offline' : ''}
                      </span>
                    </div>
                  </div>
                );
              })}
              {Array.from({ length: Math.max(0, room.maxPlayers - room.players.length) }).map(
                (_, i) => (
                  <div key={`empty-${i}`} className="list-row games-empty-seat" style={{ cursor: 'default' }}>
                    <span className="games-avatar games-avatar-empty">·</span>
                    <div>
                      <span className="muted">Waiting for a player…</span>
                    </div>
                  </div>
                ),
              )}
            </div>

            {isSpectating ? (
              <p className="muted">Waiting for the host to start the next game…</p>
            ) : isHost ? (
              <button
                type="button"
                className="btn btn-primary"
                disabled={!canStart || busy}
                onClick={() => void act(() => games.startGame(room.id))}
              >
                {canStart ? 'Start game' : `Need ${room.minPlayers - room.players.length} more player(s)`}
              </button>
            ) : (
              <p className="muted">Waiting for the host to start…</p>
            )}

            {!isSpectating ? (
              <div className="games-invite">
                <p className="muted">Share this link to invite a teammate</p>
                <div className="games-invite-row">
                  <input className="games-invite-input" readOnly value={inviteUrl} onFocus={(e) => e.target.select()} />
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      void copyText(inviteUrl).then((ok) => {
                        if (ok) {
                          setCopied(true);
                          setTimeout(() => setCopied(false), 2000);
                        }
                      });
                    }}
                  >
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                </div>
              </div>
            ) : null}
          </>
        ) : room.game === 'ludo' ? (
          <LudoBoard
            room={room}
            meId={meId}
            busy={busy}
            isSpectating={isSpectating}
            onRoll={() => void act(() => games.ludoRoll(room.id))}
            onMove={(tokenIndex) => void act(() => games.ludoMove(room.id, tokenIndex))}
            onRematch={() => void act(() => games.rematch(room.id))}
          />
        ) : (
          <ChessBoard
            room={room}
            meId={meId}
            busy={busy}
            isSpectating={isSpectating}
            onMove={(from, to, promotion) =>
              void act(() => games.chessMove(room.id, from, to, promotion))
            }
            onRematch={() => void act(() => games.rematch(room.id))}
          />
        )}
      </div>
    </>
  );
}
