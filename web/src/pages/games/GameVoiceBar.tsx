import { resolveMediaUrl } from '../../api/client';
import { useGameVoice } from '../../games/useGameVoice';

type GameRoomStatus = 'lobby' | 'playing' | 'finished';

type Props = {
  roomId: string;
  status: GameRoomStatus;
};

/**
 * Compact voice strip for a live Games room — players and spectators alike.
 * Only mounts the SFU session while `status === 'playing'`; unmount leaves.
 */
export function GameVoiceBar({ roomId, status }: Props) {
  if (status !== 'playing') return null;
  return <GameVoiceBarLive roomId={roomId} />;
}

function GameVoiceBarLive({ roomId }: { roomId: string }) {
  const {
    status,
    participants,
    isMuted,
    toggleMute,
    autoJoin,
    setAutoJoinValue,
    join,
    leave,
  } = useGameVoice(roomId);

  const idle = status === 'idle' || status === 'error';

  if (idle) {
    return (
      <div className="game-voice-bar" role="group" aria-label="Game voice">
        <button
          type="button"
          className="game-voice-bar-join"
          onClick={() => void join()}
        >
          Join game voice
        </button>
        <label className="game-voice-bar-auto">
          <span>Auto-join</span>
          <input
            type="checkbox"
            {...({ switch: true } as Record<string, unknown>)}
            checked={autoJoin}
            onChange={(e) => setAutoJoinValue(e.target.checked)}
            aria-label="Auto-join game voice when a match starts"
          />
        </label>
      </div>
    );
  }

  const speaking = new Set(
    participants.filter((p) => p.isSpeaking).map((p) => p.id),
  );

  return (
    <div className="game-voice-bar" role="group" aria-label="Game voice">
      <div className="game-voice-bar-participants">
        {participants.slice(0, 5).map((p, i) => {
          const src = resolveMediaUrl(p.avatarUrl);
          return (
            <span
              key={p.id}
              className={`game-voice-bar-avatar${speaking.has(p.id) ? ' is-speaking' : ''}`}
              style={{ zIndex: 5 - i }}
              title={p.name}
            >
              {src ? (
                <img src={src} alt="" />
              ) : (
                <span aria-hidden="true">{(p.name[0] ?? '?').toUpperCase()}</span>
              )}
            </span>
          );
        })}
        <span className="game-voice-bar-status">
          {status === 'connecting'
            ? 'Connecting…'
            : `${participants.length} in voice`}
        </span>
      </div>
      <div className="game-voice-bar-actions">
        <button
          type="button"
          className={`game-voice-bar-icon${isMuted ? ' is-danger' : ''}`}
          onClick={toggleMute}
          aria-label="Mute microphone"
          aria-pressed={isMuted}
          title="Mute"
        >
          Mute
        </button>
        <button
          type="button"
          className="game-voice-bar-icon is-danger"
          onClick={leave}
          aria-label="Leave game voice"
          title="Leave"
        >
          Leave
        </button>
      </div>
    </div>
  );
}
