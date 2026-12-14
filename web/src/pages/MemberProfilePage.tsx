import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { knownRolesOnly, roleLabel } from '../api/roles';
import * as usersApi from '../api/users';
import { MembershipRole, Profile } from '../api/types';
import { useCachedQuery } from '../hooks/useCachedQuery';
import { copyText } from '../lib/copyText';
import { ListSkeleton } from '../ui/ListSkeleton';
import { IconButton } from '../ui/IconButton';
import { CreatorBadge, EditorBadge, ManagerBadge, OwnerBadge, ProBadge } from '../ui/GameBadge';
import { visibleNameBadges } from '../ui/nameBadges';

const SOCIAL: Array<{
  key: keyof Pick<
    Profile,
    'whatsappUrl' | 'instagramUrl' | 'discordUrl' | 'youtubeUrl' | 'kickUrl'
  >;
  label: string;
}> = [
  { key: 'whatsappUrl', label: 'WhatsApp' },
  { key: 'instagramUrl', label: 'Instagram' },
  { key: 'discordUrl', label: 'Discord' },
  { key: 'youtubeUrl', label: 'YouTube' },
  { key: 'kickUrl', label: 'Kick' },
];

function roleBadge(role: MembershipRole | null, isOwner: boolean): string | null {
  if (!role) return isOwner ? 'Owner' : null;
  const label = role.charAt(0) + role.slice(1).toLowerCase();
  return `${label}${isOwner ? ' (Owner)' : ''}`;
}

function errorMessage(err: unknown) {
  const msg = (err as { response?: { data?: { message?: string | string[] } } })
    ?.response?.data?.message;
  return Array.isArray(msg) ? msg.join(', ') : msg?.toString() || 'Could not load profile';
}

function CopyRow({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="member-profile-row">
      <div>
        <span className="muted">{label}</span>
        <strong>{value}</strong>
      </div>
      <IconButton
        icon={copied ? 'check' : 'copy'}
        label={copied ? 'Copied' : 'Copy'}
        onClick={async () => {
          if (await copyText(value)) {
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1200);
          }
        }}
      />
    </div>
  );
}

/** Read-only teammate profile: game, devices, social — phone only if they opted in. */
export function MemberProfilePage() {
  const { userId } = useParams<{ userId: string }>();
  const navigate = useNavigate();
  const {
    data: profile,
    error: loadError,
    loading: queryLoading,
  } = useCachedQuery(`member:${userId ?? ''}`, () =>
    userId
      ? usersApi.getMemberProfile(userId)
      : Promise.reject(new Error('Missing member id')),
  );
  const error = !userId
    ? 'Missing member id'
    : loadError && !profile
      ? errorMessage(loadError)
      : null;
  const loading = userId ? queryLoading : false;

  if (loading) {
    return (
      <>
        <div className="topbar">
          <div>
            <h1>Member</h1>
          </div>
        </div>
        <div className="content">
          <ListSkeleton rows={6} />
        </div>
      </>
    );
  }

  if (error || !profile) {
    return (
      <>
        <div className="topbar">
          <div>
            <h1>Member</h1>
            <p>
              <button type="button" className="btn btn-ghost" onClick={() => navigate(-1)}>
                Back
              </button>
            </p>
          </div>
        </div>
        <div className="content">
          <p className="error">{error ?? 'Not found'}</p>
        </div>
      </>
    );
  }

  const badge = roleBadge(profile.role, profile.isOwner);
  const gameRoles = knownRolesOnly(profile.roles ?? []);
  const socials = SOCIAL.filter((s) => profile[s.key]);
  const devices = profile.devices ?? [];

  return (
    <>
      <div className="topbar">
        <div>
          <h1 className="name-with-badge">
            {visibleNameBadges(profile).creator ? <CreatorBadge /> : null}
            {visibleNameBadges(profile).pro ? <ProBadge /> : null}
            {visibleNameBadges(profile).owner ? <OwnerBadge /> : null}
            {visibleNameBadges(profile).manager ? <ManagerBadge /> : null}
            {visibleNameBadges(profile).editor ? <EditorBadge /> : null}
            <span>{profile.name}</span>
          </h1>
          <p>
            {badge ?? 'Guild member'}
            {' · '}
            <button type="button" className="btn btn-ghost" onClick={() => navigate(-1)}>
              Back
            </button>
          </p>
        </div>
      </div>
      <div className="content member-profile">
        <section className="panel">
          <h2 className="profile-section-title">Game</h2>
          {gameRoles.length > 0 ? (
            <p className="member-role-chips">
              {gameRoles.map((role) => (
                <span key={role} className="role-chip">
                  {roleLabel(role)}
                </span>
              ))}
            </p>
          ) : (
            <p className="muted">No in-game role set yet</p>
          )}
          {profile.inGameName ? (
            <CopyRow label="In-game name" value={profile.inGameName} />
          ) : null}
          {profile.inGameUid ? (
            <CopyRow label="UID" value={profile.inGameUid} />
          ) : null}
          {profile.phone ? (
            <CopyRow
              label={profile.phoneVerifiedAt ? 'Phone (verified)' : 'Phone'}
              value={profile.phone}
            />
          ) : null}
          {!profile.inGameName && !profile.inGameUid ? (
            <p className="muted">No IGN / UID yet</p>
          ) : null}
        </section>

        <section className="panel">
          <h2 className="profile-section-title">Devices</h2>
          {devices.length === 0 ? (
            <p className="muted">No devices listed</p>
          ) : (
            devices.map((device) => (
              <CopyRow
                key={device.id}
                label={device.name}
                value={device.model}
              />
            ))
          )}
        </section>

        <section className="panel">
          <h2 className="profile-section-title">Social</h2>
          {socials.length === 0 ? (
            <p className="muted">No social links yet</p>
          ) : (
            socials.map(({ key, label }) => {
              const url = profile[key] as string;
              return (
                <div key={key} className="member-profile-row">
                  <div>
                    <span className="muted">{label}</span>
                    <a href={url} target="_blank" rel="noreferrer">
                      {url}
                    </a>
                  </div>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => copyText(url)}
                  >
                    Copy
                  </button>
                </div>
              );
            })
          )}
        </section>

        <p className="muted">
          Email stays private. Phone and social links follow each member&apos;s
          privacy settings.{' '}
          <Link to="/profile">Edit your own profile</Link>
        </p>
      </div>
    </>
  );
}
