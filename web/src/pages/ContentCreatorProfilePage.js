import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { resolveMediaUrl } from '../api/client';
import * as ccApi from '../api/contentCreators';
import { CreatorBadge, GameBadgeRow, ProBadge } from '../ui/GameBadge';
import { ListSkeleton } from '../ui/ListSkeleton';
function fmtMinutes(mins) {
    if (mins < 60)
        return `${mins}m`;
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return m ? `${h}h ${m}m` : `${h}h`;
}
function fmtDuration(sec) {
    if (sec == null)
        return 'Still live';
    return fmtMinutes(Math.round(sec / 60));
}
function fmtDate(iso) {
    try {
        return new Date(iso).toLocaleString();
    }
    catch {
        return iso;
    }
}
function platformLabel(id) {
    if (id === 'youtube')
        return 'YouTube';
    if (id === 'twitch')
        return 'Twitch';
    if (id === 'kick')
        return 'Kick';
    return id;
}
export function ContentCreatorProfilePage() {
    const { userId = '' } = useParams();
    const [profile, setProfile] = useState(null);
    const [error, setError] = useState(null);
    useEffect(() => {
        if (!userId)
            return;
        let alive = true;
        void ccApi
            .getContentCreatorProfile(userId)
            .then((data) => {
            if (alive) {
                setProfile(data);
                setError(null);
            }
        })
            .catch((err) => {
            if (alive) {
                setError(err?.response?.data?.message || 'Could not load creator profile');
            }
        });
        return () => {
            alive = false;
        };
    }, [userId]);
    const stats = ccApi.normalizeCreatorStats(profile?.stats);
    const per = {
        ...ccApi.emptyCreatorStats().perPlatform,
        ...(stats.perPlatform ?? {}),
    };
    const src = resolveMediaUrl(profile?.avatarUrl ?? null);
    return (_jsxs(_Fragment, { children: [_jsx("div", { className: "topbar", children: _jsxs("div", { children: [_jsx("h1", { children: profile?.name ?? 'Content creator' }), _jsx("p", { children: _jsx(Link, { to: "/app/content-creators", children: "\u2190 Back to creators" }) })] }) }), _jsxs("div", { className: "content", children: [error ? _jsx("p", { className: "error", children: error }) : null, !profile && !error ? _jsx(ListSkeleton, { rows: 5 }) : null, profile ? (_jsxs(_Fragment, { children: [_jsxs("div", { className: "cc-profile-head", children: [_jsx("span", { className: "games-avatar games-avatar-lg", children: src ? (_jsx("img", { src: src, alt: "" })) : (_jsx("span", { children: (profile.name[0] ?? '?').toUpperCase() })) }), _jsx("div", { children: _jsxs("h2", { className: "cc-row-name name-with-badge", children: [_jsx(CreatorBadge, {}), profile.onRoster ? _jsx(ProBadge, {}) : null, _jsx(GameBadgeRow, { games: profile.games }), _jsx("span", { children: profile.name })] }) })] }), _jsx("h3", { className: "cc-section", children: "Overall live time" }), _jsxs("div", { className: "cc-stat-cards", children: [_jsxs("div", { children: [_jsx("strong", { children: stats.totalSessions }), _jsx("span", { children: "Times live" })] }), _jsxs("div", { children: [_jsx("strong", { children: fmtMinutes(stats.totalMinutes) }), _jsx("span", { children: "Live time" })] }), _jsxs("div", { children: [_jsx("strong", { children: fmtMinutes(stats.avgMinutesPerDay) }), _jsx("span", { children: "Avg / active day" })] })] }), _jsx("h3", { className: "cc-section", children: "Per platform" }), _jsx("div", { className: "list", children: ['youtube', 'twitch', 'kick'].map((id) => (_jsx("div", { className: "list-row", style: { cursor: 'default' }, children: _jsxs("div", { children: [_jsx("strong", { children: platformLabel(id) }), _jsxs("span", { children: [per[id]?.totalSessions ?? 0, " live \u00B7", ' ', fmtMinutes(per[id]?.totalMinutes ?? 0)] })] }) }, id))) }), _jsx("h3", { className: "cc-section", children: "Live history" }), !profile.history.length ? (_jsx("p", { className: "muted", children: "No live sessions recorded yet." })) : (_jsx("div", { className: "list", children: profile.history.map((h) => (_jsxs("div", { className: "list-row", style: { cursor: 'default' }, children: [_jsxs("div", { children: [_jsx("strong", { children: fmtDate(h.startedAt) }), _jsx("span", { children: (h.platforms ?? []).map(platformLabel).join(' · ') ||
                                                        '—' })] }), _jsx("span", { className: "muted", children: fmtDuration(h.durationSec) })] }, h.id))) }))] })) : null] })] }));
}
