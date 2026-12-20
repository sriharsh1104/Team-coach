import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { resolveMediaUrl } from '../../api/client';
import { RoomView } from '../../api/games';
import { tryGames, useGamesSocket } from '../../games/useGamesSocket';
import { copyText } from '../../lib/copyText';
import { ChessBoard } from './ChessBoard';
import { GameVoiceBar } from './GameVoiceBar';
import { LudoBoard } from './LudoBoard';
import { PoolBoard } from './PoolBoard';
import { CarromBoard } from './CarromBoard';
import { UnoBoard } from './UnoBoard';
import { SudokuBoard } from './SudokuBoard';
import { ListSkeleton } from '../../ui/ListSkeleton';

const WEB_GAMES = new Set(['chess', 'ludo', 'pool', 'carrom', 'uno', 'sudoku']);

/**
 * One room, all three phases: lobby (players + invite + start), playing
 * (the board), finished (the board shows its own result card). Mirrors
 * mobile's GameRoomScreen.tsx for Chess, Ludo, Pool, Carrom, and UNO.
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
        let r: RoomView;
        if (spectateOnOpen) {
          r = await games.spectateRoom(roomId);
        } else {
          try {
            r = await games.joinRoom(roomId);
          } catch (err) {
            // A live match cannot be joined as a player. Open it as a
            // watcher so guild members can watch and use game voice.
            if (!/already started/i.test((err as Error).message ?? '')) throw err;
            r = await games.spectateRoom(roomId);
          }
        }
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
    if (!isSpectating && room?.status === 'playing') {
      if (!window.confirm('Leaving now counts as a forfeit. Leave anyway?')) return;
    }
    // Navigate immediately so a slow / failed unspectate cannot trap the
    // UI on "Games server not reachable" and block the next Watch.
    navigate('/games');
    void (isSpectating
      ? tryGames(() => games.unspectateRoom(), () => undefined)
      : tryGames(() => games.leaveRoom(), () => undefined));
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
          <ListSkeleton rows={4} />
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

        <GameVoiceBar roomId={room.id} status={room.status} />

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
        ) : room.game === 'pool' ? (
          <PoolBoard
            room={room}
            meId={meId}
            busy={busy}
            isSpectating={isSpectating}
            onShoot={(angle, power, cueBallPos) =>
              void act(() => games.poolShoot(room.id, angle, power, cueBallPos))
            }
            onPowder={(x, y) => void act(() => games.poolPowder(room.id, x, y))}
            onRematch={() => void act(() => games.rematch(room.id))}
          />
        ) : room.game === 'carrom' ? (
          <CarromBoard
            room={room}
            meId={meId}
            busy={busy}
            isSpectating={isSpectating}
            onStrike={(angle, power) =>
              void act(() => games.carromStrike(room.id, angle, power))
            }
            onPowder={(x, y) => void act(() => games.carromPowder(room.id, x, y))}
            onRematch={() => void act(() => games.rematch(room.id))}
          />
        ) : room.game === 'sudoku' ? (
          <SudokuBoard
            room={room}
            meId={meId}
            busy={busy}
            isSpectating={isSpectating}
            onPlace={(cell, value) =>
              void act(() => games.sudokuPlace(room.id, cell, value))
            }
            onHint={(cell) => void act(() => games.sudokuHint(room.id, cell))}
            onRematch={() => void act(() => games.rematch(room.id))}
          />
        ) : room.game === 'uno' ? (
          <UnoBoard
            room={room}
            meId={meId}
            busy={busy}
            isSpectating={isSpectating}
            onPlay={(cardId, color) =>
              void act(() => games.unoPlay(room.id, cardId, color))
            }
            onDraw={() => void act(() => games.unoDraw(room.id))}
            onPass={() => void act(() => games.unoPass(room.id))}
            onCallUno={() => void act(() => games.unoCall(room.id))}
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
