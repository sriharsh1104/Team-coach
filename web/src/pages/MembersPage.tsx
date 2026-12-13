import { Link } from 'react-router-dom';
import * as orgApi from '../api/org';
import { useCachedQuery } from '../hooks/useCachedQuery';
import { ListSkeleton } from '../ui/ListSkeleton';
import { InviteSharePanel } from '../ui/InviteSharePanel';

export function MembersPage() {
  const { data: org, error: loadError, loading } = useCachedQuery(
    'org:me',
    orgApi.getMyOrg,
  );
  const error = loadError && !org ? 'Could not load roster' : null;
  const members = org?.members ?? [];

  return (
    <>
      <div className="topbar">
        <div>
          <h1>Roster</h1>
          <p>
            {org
              ? `${members.length} roster member(s)`
              : 'Loading roster'}
          </p>
        </div>
      </div>
      <div className="content">
        {error ? <p className="error">{error}</p> : null}

        {org?.canInviteRoster && org.rosterReferralLink ? (
          <InviteSharePanel
            referralLink={org.rosterReferralLink}
            orgCode={org.rosterCode}
            title="Roster invite"
          />
        ) : null}

        {loading ? <ListSkeleton /> : null}

        <div className="list">
          {members.map((m, index) => (
            <div key={m.userId} className="list-row" style={{ cursor: 'default' }}>
              <span className="list-sno" aria-hidden="true">
                {index + 1}
              </span>
              <div>
                <Link className="member-name-link" to={`/members/${m.userId}`}>
                  <strong>
                    {m.name}
                    {m.isOwner ? ' · Owner' : ''}
                  </strong>
                </Link>
                <span>
                  {m.role ?? 'Owner'}
                  {m.inGameName ? ` · ${m.inGameName}` : ''}
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
