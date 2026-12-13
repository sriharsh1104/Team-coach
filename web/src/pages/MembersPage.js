import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { Link } from 'react-router-dom';
import * as orgApi from '../api/org';
import { useCachedQuery } from '../hooks/useCachedQuery';
import { ListSkeleton } from '../ui/ListSkeleton';
import { InviteSharePanel } from '../ui/InviteSharePanel';
export function MembersPage() {
    const { data: org, error: loadError, loading } = useCachedQuery('org:me', orgApi.getMyOrg);
    const error = loadError && !org ? 'Could not load roster' : null;
    const members = org?.members ?? [];
    return (_jsxs(_Fragment, { children: [_jsx("div", { className: "topbar", children: _jsxs("div", { children: [_jsx("h1", { children: "Roster" }), _jsx("p", { children: org
                                ? `${members.length} roster member(s)`
                                : 'Loading roster' })] }) }), _jsxs("div", { className: "content", children: [error ? _jsx("p", { className: "error", children: error }) : null, org?.canInviteRoster && org.rosterReferralLink ? (_jsx(InviteSharePanel, { referralLink: org.rosterReferralLink, orgCode: org.rosterCode, title: "Roster invite" })) : null, loading ? _jsx(ListSkeleton, {}) : null, _jsx("div", { className: "list", children: members.map((m, index) => (_jsxs("div", { className: "list-row", style: { cursor: 'default' }, children: [_jsx("span", { className: "list-sno", "aria-hidden": "true", children: index + 1 }), _jsxs("div", { children: [_jsx(Link, { className: "member-name-link", to: `/members/${m.userId}`, children: _jsxs("strong", { children: [m.name, m.isOwner ? ' · Owner' : ''] }) }), _jsxs("span", { children: [m.role ?? 'Owner', m.inGameName ? ` · ${m.inGameName}` : ''] })] })] }, m.userId))) })] })] }));
}
