import { useState } from 'react';
import { copyText } from '../lib/copyText';
import { publicInviteUrl } from '../lib/publicInviteUrl';
import { InviteQr } from './InviteQr';

export function InviteSharePanel({
  referralLink,
  orgCode,
  title = 'Invite',
  hint,
  inviteCount,
}: {
  referralLink: string;
  orgCode?: string | null;
  title?: string;
  /** Optional short note — omit for a clean QR + link card. */
  hint?: string;
  /** Total guild joins attributed to this user's invite link. */
  inviteCount?: number;
}) {
  const [copied, setCopied] = useState(false);
  const shareUrl = publicInviteUrl(referralLink);

  async function onCopy() {
    const ok = await copyText(shareUrl);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    }
  }

  return (
    <div className="panel invite-panel">
      <div className="invite-panel-head">
        <h2 className="profile-section-title">{title}</h2>
        {orgCode ? (
          <p className="invite-org-code">
            Code <strong>{orgCode}</strong>
          </p>
        ) : null}
      </div>
      {hint ? <p className="muted invite-hint">{hint}</p> : null}
      {typeof inviteCount === 'number' ? (
        <p className="invite-count-note">
          Your invites: <strong>{inviteCount}</strong> guild member
          {inviteCount === 1 ? '' : 's'} joined via your link.
        </p>
      ) : null}
      <div className="invite-layout">
        <InviteQr
          url={shareUrl}
          label="Scan to join"
          size={148}
          fileName={`invite-${orgCode || 'org'}.png`}
        />
        <div className="invite-link-block">
          <label htmlFor="invite-link">Invite link</label>
          <div className="invite-link-row">
            <input
              id="invite-link"
              readOnly
              value={shareUrl}
              onFocus={(e) => e.currentTarget.select()}
            />
            <button
              type="button"
              className="btn btn-primary invite-copy-btn"
              onClick={() => void onCopy()}
            >
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
