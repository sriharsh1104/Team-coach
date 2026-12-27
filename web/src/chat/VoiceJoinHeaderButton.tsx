import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { resolveMediaUrl } from '../api/client';
import * as voiceApi from '../api/voice';
import type { VoiceOccupancy, VoiceRoomKind } from '../api/voice';

type Props = {
  room: VoiceRoomKind;
  /** Required for `direct` — the other person. */
  peerId?: string;
  peerName?: string;
};

function voiceLabel(room: VoiceRoomKind, count: number): string {
  if (room === 'direct') {
    return 'Voice call';
  }
  if (room === 'organization') {
    return count > 0
      ? `Join organization voice, ${count} already in`
      : 'Join organization voice';
  }
  if (room === 'guild') {
    return count > 0
      ? `Join guild voice, ${count} already in`
      : 'Join guild voice';
  }
  return count > 0
    ? `Join team voice, ${count} already in`
    : 'Join team voice';
}

/**
 * Headset + live occupancy — same control as mobile chat header.
 */
export function VoiceJoinHeaderButton({ room, peerId, peerName }: Props) {
  const navigate = useNavigate();
  const [occupancy, setOccupancy] = useState<VoiceOccupancy | null>(null);

  useEffect(() => {
    if (room === 'direct') {
      setOccupancy(null);
      return;
    }
    let cancelled = false;
    const load = () => {
      void voiceApi
        .getVoiceOccupancy(room, peerId)
        .then((occ) => {
          if (!cancelled) setOccupancy(occ);
        })
        .catch(() => {
          if (!cancelled) setOccupancy(null);
        });
    };
    load();
    const id = window.setInterval(load, 10_000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [room, peerId]);

  const count = occupancy?.count ?? 0;
  const people = occupancy?.participants ?? [];

  function go() {
    void voiceApi.logVoiceJoin(room, 'click');
    if (room === 'organization') {
      navigate('/organization/voice-channel');
      return;
    }
    if (room === 'guild') {
      navigate('/guild/voice');
      return;
    }
    if (room === 'direct' && peerId) {
      navigate(`/app/voice/direct/${peerId}`, {
        state: peerName ? { peerName } : undefined,
      });
      return;
    }
    navigate('/app/voice');
  }

  return (
    <div className="voice-join-header">
      {room !== 'direct' && count > 0 ? (
        <div className="voice-join-avatars" aria-hidden="true">
          {people.slice(0, 3).map((p, i) => {
            const src = resolveMediaUrl(p.avatarUrl);
            const initial = (p.name[0] ?? '?').toUpperCase();
            return (
              <span
                key={p.id}
                className="voice-join-avatar"
                style={{ marginLeft: i === 0 ? 0 : -8, zIndex: 3 - i }}
              >
                {src ? (
                  <img src={src} alt="" />
                ) : (
                  <span className="voice-join-avatar-fallback">{initial}</span>
                )}
              </span>
            );
          })}
        </div>
      ) : null}
      <button
        type="button"
        className={`voice-join-btn${room !== 'direct' && count > 0 ? ' is-live' : ''}`}
        onClick={go}
        aria-label={voiceLabel(room, count)}
      >
        {room === 'direct' ? (
          <PhoneIcon />
        ) : (
          <HeadsetIcon live={count > 0} />
        )}
        {room !== 'direct' && count > 0 ? (
          <span className="voice-join-badge">{count > 9 ? '9+' : count}</span>
        ) : null}
      </button>
    </div>
  );
}

function PhoneIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="22"
      height="22"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.3 1.8.6 2.6a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.5-1.1a2 2 0 0 1 2.1-.4c.8.3 1.7.5 2.6.6A2 2 0 0 1 22 16.9z" />
    </svg>
  );
}

function HeadsetIcon({ live }: { live: boolean }) {
  const stroke = live ? 'var(--link)' : 'currentColor';
  return (
    <svg
      viewBox="0 0 24 24"
      width="22"
      height="22"
      aria-hidden="true"
      fill="none"
      stroke={stroke}
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M4 14v-2a8 8 0 0 1 16 0v2" />
      <path d="M4 14v3a2 2 0 0 0 2 2h1v-7H6a2 2 0 0 0-2 2z" />
      <path d="M20 14v3a2 2 0 0 1-2 2h-1v-7h1a2 2 0 0 1 2 2z" />
    </svg>
  );
}
