import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { TOKEN_STORAGE_KEY, resolveMediaUrl } from '../../api/client';
import * as voiceApi from '../../api/voice';
import { useAuth } from '../../auth/AuthContext';
import { useSelfHostedVoiceChannel } from '../../voice/useSelfHostedVoiceChannel';
import type {
  VoiceClientPlatform,
  VoiceRoomKind,
  VoiceVideoShare,
} from '../../voice/types';
import { SesLoader } from '../../ui/SesLoader';

type Props = {
  room: VoiceRoomKind;
  /** 1-on-1 only — who is on the other end. */
  peer?: { id: string; name: string };
};

/** Team / guild / direct voice over the self-hosted mediasoup SFU. */
export function VoicePage({ room, peer }: Props) {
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
  const musicInputRef = useRef<HTMLInputElement>(null);

  const title =
    room === 'organization'
      ? 'Organization Voice'
      : room === 'guild'
      ? 'Guild Voice'
      : room === 'direct'
        ? peer?.name
          ? `Call · ${peer.name}`
          : '1-on-1 Voice'
        : room === 'game'
          ? 'Game Voice'
          : 'Team Voice';
  const canUse =
    room === 'guild' || room === 'organization'
      ? Boolean(guild || org)
      : room === 'direct'
        ? Boolean(peer?.id && user?.canDirectVoice)
        : Boolean(org);

  const controller = useSelfHostedVoiceChannel(
    token,
    room,
    user?.id,
    peer?.id,
  );

  useEffect(() => {
    if (!canUse || !token) return;
    if (room === 'direct' && !peer?.id) return;
    let cancelled = false;
    void (async () => {
      try {
        const cfg = await voiceApi.getVoiceConfig(room, peer?.id);
        if (cancelled) return;
        if (cfg.mode !== 'self') {
          setConfigError(
            'This server uses hosted LiveKit voice. Desktop/web needs self-hosted mediasoup.',
          );
          return;
        }
        setModeReady(true);
        const occ = await voiceApi
          .getVoiceOccupancy(room, peer?.id)
          .catch(() => null);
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
  }, [canUse, room, token, peer?.id]);

  // Kick + ban are org-owner only (the server enforces it too); not for 1-on-1.
  const isOwner = Boolean(org?.isOwner) && room !== 'direct';
  const banRoom: voiceApi.VoiceBanRoom = room === 'guild' ? 'guild' : 'team';
  const [bans, setBans] = useState<voiceApi.VoiceBanEntry[]>([]);
  const [banTarget, setBanTarget] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [banBusy, setBanBusy] = useState(false);
  const [banError, setBanError] = useState<string | null>(null);
  const banDialogRef = useRef<HTMLDialogElement>(null);

  const refreshBans = useCallback(async () => {
    if (!isOwner) return;
    try {
      setBans(await voiceApi.getVoiceBans(banRoom));
    } catch {
      // list is a convenience — ban/unban errors surface on their own actions
    }
  }, [isOwner, banRoom]);

  useEffect(() => {
    if (!modeReady) return;
    void refreshBans();
  }, [modeReady, refreshBans]);

  // Native modal: the browser handles focus, inert page and Esc.
  useEffect(() => {
    const dialog = banDialogRef.current;
    if (!dialog) return;
    if (banTarget) {
      setBanError(null);
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [banTarget]);

  const confirmBan = async () => {
    if (!banTarget || banBusy) return;
    setBanBusy(true);
    setBanError(null);
    try {
      await voiceApi.banVoiceUser(banRoom, banTarget.id);
      setBanTarget(null);
      void refreshBans();
      void voiceApi
        .getVoiceOccupancy(room, peer?.id)
        .then(setOccupancy)
        .catch(() => undefined);
    } catch (err: unknown) {
      setBanError(
        (err as { response?: { data?: { message?: string } } })?.response?.data
          ?.message || 'Could not ban this person',
      );
    } finally {
      setBanBusy(false);
    }
  };

  const unban = async (userId: string) => {
    try {
      await voiceApi.unbanVoiceUser(banRoom, userId);
    } finally {
      void refreshBans();
    }
  };

  useEffect(() => {
    if (controller.status !== 'idle') return;
    if (!modeReady) return;
    const id = setInterval(() => {
      void voiceApi
        .getVoiceOccupancy(room, peer?.id)
        .then(setOccupancy)
        .catch(() => undefined);
    }, 8_000);
    return () => clearInterval(id);
  }, [controller.status, modeReady, room, peer?.id]);

  if (!canUse) {
    return (
      <div className="page">
        <h1>{title}</h1>
        <p className="muted">
          {room === 'guild'
            ? 'Join a guild first to use guild voice.'
            : room === 'direct'
              ? '1-on-1 voice needs permission and a contact to call.'
              : 'Join an org roster first to use team voice.'}
        </p>
        <Link
          to={
            room === 'guild'
              ? '/guild'
              : room === 'direct'
                ? '/app/voice/direct'
                : '/org'
          }
        >
          Go back
        </Link>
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
  const activeScreen = controller.screenShare;
  // `remoteCamera` only ever resolves to someone else's feed — even picking
  // "You" from the stage's own picker had no effect, and your own camera was
  // never shown at all once anyone else's was on, so there was no way to see
  // what you were actually sending. `cameraShare` is the symmetric selection
  // (same idea as `screenShare`) that actually honors selecting yourself.
  const activeCamera = controller.cameraShare ?? null;
  const showSelfPreview =
    controller.isCameraOn && controller.localCamera && !activeCamera?.isLocal;

  return (
    <div className="page voice-page">
      <div className="voice-header">
        <div className="voice-header-text">
          <h1>{title}</h1>
          {occupancy && controller.status === 'idle' ? (
            <p className="muted">
              {occupancy.count}/{occupancy.max} in channel
            </p>
          ) : null}
          {connected &&
          controller.roomCount != null &&
          controller.roomMax != null ? (
            <p className="muted">
              {controller.roomCount}/{controller.roomMax} live
            </p>
          ) : null}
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
          {controller.canUseCamera ? (
            <button
              type="button"
              className={`btn ${controller.isCameraOn ? 'btn-primary' : 'btn-ghost'}`}
              onClick={() => controller.toggleCamera()}
            >
              {controller.isCameraOn ? 'Stop video' : 'Video'}
            </button>
          ) : null}
          {controller.canShareScreen ? (
            <button
              type="button"
              className={`btn ${controller.isScreenSharing ? 'btn-primary' : 'btn-ghost'}`}
              onClick={() => controller.toggleScreenShare()}
            >
              {controller.isScreenSharing ? 'Stop share' : 'Share screen'}
            </button>
          ) : null}
          {controller.canShareMusic ? (
            controller.musicShare?.isLocal ? (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => controller.stopMusicShare()}
              >
                Stop music
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => musicInputRef.current?.click()}
              >
                Share music
              </button>
            )
          ) : null}
          <input
            ref={musicInputRef}
            type="file"
            accept="audio/*,.mp3,.m4a,.wav,.aac,.ogg"
            className="voice-file-input"
            aria-label="Choose an audio file to share"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) controller.startMusicShare(file);
            }}
          />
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

      {connected && controller.musicShare ? (
        <p className="voice-music-banner" role="status">
          {controller.musicShare.isLocal
            ? `Playing ${controller.musicShare.title} for the room`
            : `${controller.musicShare.fromName} is sharing music`}
        </p>
      ) : null}

      {connected && (activeScreen || activeCamera) ? (
        <section className="voice-media" aria-label="Call video">
          {activeScreen ? (
            <VideoStage
              label={`${activeScreen.participantName}'s screen`}
              share={activeScreen}
              shares={controller.screenShares}
              onSelect={controller.selectScreenShare}
            />
          ) : null}
          {activeCamera ? (
            <div className="voice-camera-wrap">
              <VideoStage
                label={
                  activeCamera.isLocal
                    ? 'Your camera'
                    : `${activeCamera.participantName}'s camera`
                }
                share={activeCamera}
                shares={controller.cameraShares}
                onSelect={controller.selectCamera}
                mirrored={activeCamera.isLocal}
                onFlipCamera={
                  activeCamera.isLocal ? controller.switchCamera : undefined
                }
              />
              {showSelfPreview ? (
                <SelfCameraPreview
                  share={controller.localCamera!}
                  onFlipCamera={controller.switchCamera}
                />
              ) : null}
            </div>
          ) : null}
        </section>
      ) : null}

      <section className="voice-roster">
        <h2>In channel</h2>
        {controller.status === 'idle' && occupancy ? (
          <ul className="voice-list">
            {(occupancy.participants ?? []).length === 0 ? (
              <li className="muted">Nobody is in voice yet.</li>
            ) : (
              (occupancy.participants ?? []).map((m) => (
                <li key={m.id} className="voice-person">
                  <Avatar name={m.name} url={m.avatarUrl} />
                  <span className="voice-person-name">
                    {m.name}
                    <PlatformIcon platform={m.platform} />
                  </span>
                  {isOwner && m.id !== user?.id ? (
                    <span className="voice-host-actions">
                      <button
                        type="button"
                        className="btn btn-icon voice-mod-btn"
                        onClick={() => setBanTarget({ id: m.id, name: m.name })}
                        title={`Ban ${m.name}`}
                        aria-label={`Ban ${m.name} from voice`}
                      >
                        <BanIcon />
                      </button>
                    </span>
                  ) : null}
                </li>
              ))
            )}
          </ul>
        ) : null}
        {connected ? (
          <ul className="voice-list">
            <li className="voice-person you">
              <Avatar name={user?.name || 'You'} url={user?.avatarUrl ?? null} />
              <span className="voice-person-name">
                {user?.name || 'You'} (you)
                <PlatformIcon platform={voiceApi.voiceClientPlatform()} />
                {controller.isMuted ? ' · muted' : ''}
                {controller.isLocalHandRaised ? ' · hand up' : ''}
                {controller.isCameraOn ? ' · video' : ''}
                {controller.isScreenSharing ? ' · sharing' : ''}
                {controller.musicShare?.isLocal ? ' · music' : ''}
              </span>
            </li>
            {controller.participants
              .filter((p) => p.id !== user?.id)
              .map((p) => (
                <li
                  key={p.id}
                  className={`voice-person${p.isSpeaking ? ' speaking' : ''}`}
                >
                  <Avatar name={p.name} url={p.avatarUrl ?? null} />
                  <div className="voice-person-meta">
                    <span className="voice-person-name">
                      {p.name}
                      <PlatformIcon platform={p.platform} />
                      {p.isSpeaking ? ' · speaking' : ''}
                      {p.isHandRaised ? ' · hand up' : ''}
                      {p.isHostMuted ? ' · host-muted' : ''}
                      {p.isModerator ? ' · host' : ''}
                      {p.isCameraOn ? ' · video' : ''}
                      {p.isScreenSharing ? ' · sharing' : ''}
                      {p.isPlayingMusic ? ' · music' : ''}
                    </span>
                    {controller.canModerate || isOwner ? (
                      <span className="voice-host-actions">
                        {controller.canModerate ? (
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
                        ) : null}
                        {isOwner ? (
                          <>
                            <button
                              type="button"
                              className="btn btn-icon voice-mod-btn"
                              onClick={() => controller.kickParticipant?.(p.id)}
                              title={`Kick ${p.name}`}
                              aria-label={`Kick ${p.name} from voice`}
                            >
                              <KickIcon />
                            </button>
                            <button
                              type="button"
                              className="btn btn-icon voice-mod-btn"
                              onClick={() =>
                                setBanTarget({ id: p.id, name: p.name })
                              }
                              title={`Ban ${p.name}`}
                              aria-label={`Ban ${p.name} from voice`}
                            >
                              <BanIcon />
                            </button>
                          </>
                        ) : null}
                      </span>
                    ) : null}
                  </div>
                </li>
              ))}
          </ul>
        ) : null}
        {connected &&
        controller.participants.filter((p) => p.id !== user?.id).length ===
          0 ? (
          <p className="muted">Waiting for teammates…</p>
        ) : null}
      </section>

      {isOwner && bans.length > 0 ? (
        <section className="voice-roster voice-bans" aria-label="Banned from voice">
          <h2>Banned from voice</h2>
          <ul className="voice-list">
            {bans.map((b) => (
              <li key={b.userId} className="voice-person">
                <Avatar name={b.name} url={b.avatarUrl} />
                <span className="voice-person-name">{b.name}</span>
                <button
                  type="button"
                  className="btn btn-ghost voice-unban-btn"
                  onClick={() => void unban(b.userId)}
                  aria-label={`Unban ${b.name}`}
                >
                  Unban
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <dialog
        ref={banDialogRef}
        className="voice-confirm-dialog"
        closedby="any"
        aria-labelledby="voice-ban-title"
        onClose={() => setBanTarget(null)}
      >
        <h1 id="voice-ban-title" className="voice-confirm-title">
          Ban {banTarget?.name ?? ''}?
        </h1>
        <p className="muted">
          They will be removed from {title} right now and can’t join again until
          you unban them.
        </p>
        <p className="error voice-confirm-error" role="alert">
          {banError ?? ''}
        </p>
        <form method="dialog" className="voice-confirm-actions">
          <button type="submit" className="btn btn-ghost" autoFocus>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-danger"
            disabled={banBusy}
            onClick={() => void confirmBan()}
          >
            {banBusy ? 'Banning…' : 'Ban'}
          </button>
        </form>
      </dialog>
    </div>
  );
}

function KickIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <circle cx="9" cy="8" r="3.5" fill="none" stroke="currentColor" strokeWidth="1.7" />
      <path
        d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
      <path
        d="M17.5 9.5h4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
    </svg>
  );
}

function BanIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" strokeWidth="1.7" />
      <path
        d="M6 6l12 12"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
    </svg>
  );
}

function VideoStage({
  label,
  share,
  shares,
  onSelect,
  mirrored = false,
  onFlipCamera,
}: {
  label: string;
  share: VoiceVideoShare;
  shares: VoiceVideoShare[];
  onSelect: (shareId: string) => void;
  mirrored?: boolean;
  /** Only passed for a camera stage whose big view is your own feed. */
  onFlipCamera?: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.srcObject = share.stream;
    if (share.stream) {
      void el.play().catch(() => undefined);
    }
    return () => {
      el.srcObject = null;
    };
  }, [share.stream]);

  return (
    <figure className="voice-stage">
      <figcaption className="voice-stage-caption">{label}</figcaption>
      {shares.length > 1 ? (
        <div className="voice-stage-picker" role="group" aria-label="Pick a feed">
          {shares.map((s) => (
            <button
              key={s.shareId}
              type="button"
              className={`btn btn-ghost${
                s.shareId === share.shareId ? ' is-active' : ''
              }`}
              onClick={() => onSelect(s.shareId)}
            >
              {s.isLocal ? 'You' : s.participantName}
            </button>
          ))}
        </div>
      ) : null}
      <div className="voice-stage-media">
        {share.stream ? (
          <video
            ref={videoRef}
            className={`voice-stage-video${mirrored ? ' mirrored' : ''}`}
            autoPlay
            playsInline
            muted={share.isLocal}
          />
        ) : (
          <p className="muted voice-stage-empty">
            {share.isLocal
              ? 'Others can see your share — local preview is hidden for screen share.'
              : 'Waiting for video…'}
          </p>
        )}
        {onFlipCamera ? (
          <button
            type="button"
            className="voice-camera-flip"
            onClick={onFlipCamera}
            aria-label="Flip camera (front/back)"
          >
            <CameraFlipIcon />
          </button>
        ) : null}
      </div>
    </figure>
  );
}

function CameraFlipIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
      <path
        d="M9 3h6l1.6 2H19a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-1M15 21H9l-1.6-2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h1"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M16 7l2.5-2.2M16 7l2.3 2.4M8 17l-2.5 2.2M8 17l-2.3-2.4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="12" cy="12" r="3.2" fill="none" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  );
}

/**
 * Small always-on self-preview, same idea as WhatsApp/FaceTime — without it,
 * the big view can be showing someone else's camera with no way to tell
 * what your own camera is actually pointed at and sending out. Only rendered
 * while the big view isn't already yours, so you're never shown twice.
 */
function SelfCameraPreview({
  share,
  onFlipCamera,
}: {
  share: VoiceVideoShare;
  onFlipCamera?: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.srcObject = share.stream;
    if (share.stream) {
      void el.play().catch(() => undefined);
    }
    return () => {
      el.srcObject = null;
    };
  }, [share.stream]);

  return (
    <div className="voice-self-preview-wrap">
      <video
        ref={videoRef}
        className="voice-self-preview"
        autoPlay
        playsInline
        muted
      />
      {onFlipCamera ? (
        <button
          type="button"
          className="voice-camera-flip voice-camera-flip-self"
          onClick={onFlipCamera}
          aria-label="Flip camera (front/back)"
        >
          <CameraFlipIcon />
        </button>
      ) : null}
    </div>
  );
}

function PlatformIcon({
  platform,
}: {
  platform?: VoiceClientPlatform | null;
}) {
  if (!platform) return null;
  const label =
    platform === 'desktop'
      ? 'Desktop'
      : platform === 'mobile'
        ? 'Mobile'
        : 'Web';
  return (
    <span
      className={`voice-platform voice-platform-${platform}`}
      title={label}
      aria-label={label}
    >
      {platform === 'desktop' ? (
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
          <rect x="1.5" y="2" width="13" height="9" rx="1.2" fill="currentColor" />
          <rect x="5" y="12" width="6" height="1.5" fill="currentColor" />
          <rect x="3.5" y="13.5" width="9" height="1" fill="currentColor" />
        </svg>
      ) : platform === 'mobile' ? (
        <svg viewBox="0 0 16 16" width="12" height="14" aria-hidden="true">
          <rect x="4" y="1" width="8" height="14" rx="1.5" fill="currentColor" />
          <rect x="6.5" y="12.2" width="3" height="1.2" rx="0.4" fill="#0a0a0c" />
        </svg>
      ) : (
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
          <circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" strokeWidth="1.4" />
          <ellipse cx="8" cy="8" rx="2.6" ry="6.2" fill="none" stroke="currentColor" strokeWidth="1.2" />
          <path d="M2 8h12M3.2 5h9.6M3.2 11h9.6" fill="none" stroke="currentColor" strokeWidth="1.1" />
        </svg>
      )}
    </span>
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

export function OrganizationVoicePage() {
  return <VoicePage room="organization" />;
}
