import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { TOKEN_STORAGE_KEY, resolveMediaUrl } from '../../api/client';
import * as voiceApi from '../../api/voice';
import { useAuth } from '../../auth/AuthContext';
import { useSelfHostedVoiceChannel } from '../../voice/useSelfHostedVoiceChannel';
import type { VoiceRoomKind } from '../../voice/types';
import { SesLoader } from '../../ui/SesLoader';

type Props = {
  room: VoiceRoomKind;
};

/**
 * Team or guild voice over the same Contabo mediasoup SFU as the Android app.
 * Direct/1:1 stays mobile-only (LiveKit) for now.
 */
export function VoicePage({ room }: Props) {
  const { org, guild, user } = useAuth();
  const token = useMemo(
    () => localStorage.getItem(TOKEN_STORAGE_KEY) || '',
    [],
  );
  const [configError, setConfigError] = useState<string | null>(null);
  const [modeReady, setModeReady] = useState(false);
  const [occupancy, setOccupancy] = useState<voiceApi.VoiceOccupancy | null>(
    null,
  );

  const title = room === 'guild' ? 'Guild Voice' : 'Team Voice';
  const canUse =
    room === 'guild' ? Boolean(guild || org) : Boolean(org);

  const controller = useSelfHostedVoiceChannel(token, room);

  useEffect(() => {
    if (!canUse || !token) return;
    let cancelled = false;
    void (async () => {
      try {
        const cfg = await voiceApi.getVoiceConfig(room);
        if (cancelled) return;
        if (cfg.mode !== 'self') {
          setConfigError(
            'This server uses hosted LiveKit voice. Desktop/web voice needs self-hosted mediasoup (Contabo).',
          );
          return;
        }
        setModeReady(true);
        const occ = await voiceApi.getVoiceOccupancy(room).catch(() => null);
        if (!cancelled) setOccupancy(occ);
      } catch (err: unknown) {
        if (cancelled) return;
        const msg =
          (err as { response?: { data?: { message?: string } } })?.response
            ?.data?.message || 'Could not load voice config';
        setConfigError(String(msg));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [canUse, room, token]);

  useEffect(() => {
    if (controller.status !== 'idle') return;
    if (!modeReady) return;
    const id = setInterval(() => {
      void voiceApi
        .getVoiceOccupancy(room)
        .then(setOccupancy)
        .catch(() => undefined);
    }, 8_000);
    return () => clearInterval(id);
  }, [controller.status, modeReady, room]);

  if (!canUse) {
    return (
      <div className="page">
        <h1>{title}</h1>
        <p className="muted">
          {room === 'guild'
            ? 'Join a guild first to use guild voice.'
            : 'Join an org roster first to use team voice.'}
        </p>
        <Link to={room === 'guild' ? '/guild' : '/org'}>Go back</Link>
      </div>
    );
  }

  if (configError) {
    return (
      <div className="page">
        <h1>{title}</h1>
        <p className="error">{configError}</p>
      </div>
    );
  }

  if (!modeReady || !token) {
    return <SesLoader label="Loading voice" />;
  }

  const connected = controller.status === 'connected';
  const connecting = controller.status === 'connecting';

  return (
    <div className="page voice-page">
      <div className="voice-header">
        <div>
          <h1>{title}</h1>
          <p className="muted">
            Same Contabo voice rooms as the mobile app — join from phone or
            desktop and talk together.
            {occupancy && controller.status === 'idle'
              ? ` ${occupancy.count}/${occupancy.max} in channel.`
              : null}
            {connected && controller.roomCount != null && controller.roomMax != null
              ? ` ${controller.roomCount}/${controller.roomMax} live.`
              : null}
          </p>
        </div>
        <div className="voice-actions">
          {connected || connecting ? (
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => controller.leave()}
              disabled={connecting}
            >
              Leave
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void controller.join()}
            >
              Join
            </button>
          )}
        </div>
      </div>

      {controller.errorMessage ? (
        <p className="error">{controller.errorMessage}</p>
      ) : null}
      {controller.isHostMuted ? (
        <p className="muted">A host muted your mic for the room.</p>
      ) : null}
      {controller.isListenOnly ? (
        <p className="muted">Listen-only is on — only hosts can speak.</p>
      ) : null}

      {connected ? (
        <div className="voice-controls">
          <button
            type="button"
            className={`btn ${controller.isMuted ? 'btn-primary' : 'btn-ghost'}`}
            onClick={() => controller.toggleMute()}
          >
            {controller.isMuted ? 'Unmute' : 'Mute'}
          </button>
          <button
            type="button"
            className={`btn ${controller.isDeafened ? 'btn-primary' : 'btn-ghost'}`}
            onClick={() => controller.toggleDeafen()}
          >
            {controller.isDeafened ? 'Undeafen' : 'Deafen'}
          </button>
          <button
            type="button"
            className={`btn ${controller.isLocalHandRaised ? 'btn-primary' : 'btn-ghost'}`}
            onClick={() => controller.toggleHandRaise()}
          >
            {controller.isLocalHandRaised ? 'Lower hand' : 'Raise hand'}
          </button>
          {controller.canModerate ? (
            <>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => controller.muteAll?.()}
              >
                Mute all
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => controller.unmuteAll?.()}
              >
                Unmute all
              </button>
            </>
          ) : null}
        </div>
      ) : null}

      {connecting ? <SesLoader label="Connecting" /> : null}

      <section className="voice-roster">
        <h2>In channel</h2>
        {controller.status === 'idle' && occupancy ? (
          <ul className="voice-list">
            {occupancy.members.length === 0 ? (
              <li className="muted">Nobody is in voice yet.</li>
            ) : (
              occupancy.members.map((m) => (
                <li key={m.id} className="voice-person">
                  <Avatar name={m.name} url={m.avatarUrl} />
                  <span>{m.name}</span>
                </li>
              ))
            )}
          </ul>
        ) : null}
        {connected ? (
          <ul className="voice-list">
            <li className="voice-person you">
              <Avatar name={user?.name || 'You'} url={user?.avatarUrl ?? null} />
              <span>
                {user?.name || 'You'} (you)
                {controller.isMuted ? ' · muted' : ''}
                {controller.isLocalHandRaised ? ' · hand up' : ''}
              </span>
            </li>
            {controller.participants.map((p) => (
              <li
                key={p.id}
                className={`voice-person${p.isSpeaking ? ' speaking' : ''}`}
              >
                <Avatar name={p.name} url={p.avatarUrl ?? null} />
                <div className="voice-person-meta">
                  <span>
                    {p.name}
                    {p.isSpeaking ? ' · speaking' : ''}
                    {p.isHandRaised ? ' · hand up' : ''}
                    {p.isHostMuted ? ' · host-muted' : ''}
                    {p.isModerator ? ' · host' : ''}
                  </span>
                  {controller.canModerate ? (
                    <span className="voice-host-actions">
                      <button
                        type="button"
                        className="btn btn-ghost"
                        onClick={() =>
                          controller.setParticipantHostMuted?.(
                            p.id,
                            !p.isHostMuted,
                          )
                        }
                      >
                        {p.isHostMuted ? 'Unmute' : 'Mute'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost"
                        onClick={() => controller.kickParticipant?.(p.id)}
                      >
                        Kick
                      </button>
                    </span>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        ) : null}
        {connected && controller.participants.length === 0 ? (
          <p className="muted">Waiting for teammates…</p>
        ) : null}
      </section>
    </div>
  );
}

function Avatar({ name, url }: { name: string; url: string | null }) {
  const src = resolveMediaUrl(url);
  if (src) {
    return <img className="voice-avatar" src={src} alt="" />;
  }
  return (
    <span className="voice-avatar voice-avatar-fallback" aria-hidden="true">
      {(name.trim()[0] || '?').toUpperCase()}
    </span>
  );
}

export function TeamVoicePage() {
  return <VoicePage room="team" />;
}

export function GuildVoicePage() {
  return <VoicePage room="guild" />;
}
