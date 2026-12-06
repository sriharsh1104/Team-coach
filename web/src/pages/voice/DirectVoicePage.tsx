import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { resolveMediaUrl } from '../../api/client';
import * as voiceApi from '../../api/voice';
import type { DirectVoicePeer } from '../../api/voice';
import { useAuth } from '../../auth/AuthContext';
import { SesLoader } from '../../ui/SesLoader';
import { VoicePage } from './VoicePage';

/**
 * 1-on-1 Contabo voice — same SFU as Team/Guild. Peer list comes from
 * admin-granted canDirectVoice holders in the caller's guild.
 */
export function DirectVoicePage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { peerId: routePeerId } = useParams<{ peerId?: string }>();
  const [peers, setPeers] = useState<DirectVoicePeer[] | null>(null);
  const [enabled, setEnabled] = useState(!!user?.canDirectVoice);
  const [needsGuild, setNeedsGuild] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState<DirectVoicePeer | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await voiceApi.getDirectVoicePeers();
      setEnabled(res.enabled);
      setNeedsGuild(res.needsGuild);
      setPeers(res.peers);
      if (routePeerId) {
        const match = res.peers.find((p) => p.id === routePeerId);
        setActive(
          match ?? {
            id: routePeerId,
            name: 'Call',
            avatarUrl: null,
          },
        );
      } else {
        setActive(null);
      }
    } catch (err: unknown) {
      setPeers([]);
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data
          ?.message || 'Could not load contacts';
      setError(String(msg));
    }
  }, [routePeerId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (routePeerId && active) {
    return (
      <>
        <div className="voice-direct-bar page">
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => navigate('/app/voice/direct')}
          >
            Back to contacts
          </button>
        </div>
        <VoicePage
          room="direct"
          peer={{ id: active.id, name: active.name }}
        />
      </>
    );
  }

  if (!peers) {
    return <SesLoader label="Loading contacts" />;
  }

  return (
    <div className="page">
      <h1>1-on-1 Voice</h1>
      <p className="muted">
        Private Contabo call with another person who also has 1-on-1 voice in
        your guild.
      </p>
      {error ? <p className="error">{error}</p> : null}
      {!enabled ? (
        <p className="muted">
          1-on-1 voice is not enabled on your account. Ask a platform admin.
        </p>
      ) : needsGuild ? (
        <p className="muted">
          Join a guild first — 1-on-1 only works inside the same guild.{' '}
          <Link to="/guild">Open guild</Link>
        </p>
      ) : peers.length === 0 ? (
        <p className="muted">
          Nobody else in your guild has 1-on-1 voice yet.
        </p>
      ) : (
        <ul className="voice-list">
          {peers.map((p) => {
            const src = resolveMediaUrl(p.avatarUrl);
            return (
              <li key={p.id} className="voice-person">
                {src ? (
                  <img className="voice-avatar" src={src} alt="" />
                ) : (
                  <span
                    className="voice-avatar voice-avatar-fallback"
                    aria-hidden="true"
                  >
                    {(p.name.trim()[0] || '?').toUpperCase()}
                  </span>
                )}
                <div className="voice-person-meta">
                  <span>{p.name}</span>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => navigate(`/app/voice/direct/${p.id}`)}
                  >
                    Call
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
