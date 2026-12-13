import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import * as statsApi from '../../api/stats';
import * as usersApi from '../../api/users';
import { STAT_MODES } from '../../api/types';
import { ListSkeleton } from '../../ui/ListSkeleton';
function errorMessage(err, fallback) {
    const msg = err
        ?.response?.data?.message;
    return Array.isArray(msg) ? msg.join(', ') : msg?.toString() || fallback;
}
function kdRatio(kills, deaths) {
    if (deaths === 0)
        return kills.toFixed(2);
    return (kills / deaths).toFixed(2);
}
/** One player's K/D/A/damage totals and match history for a stat mode.
 * Mirrors mobile's PlayerStatsScreen. */
export function PlayerStatsPage() {
    const { userId } = useParams();
    const navigate = useNavigate();
    const [searchParams, setSearchParams] = useSearchParams();
    const mode = searchParams.get('mode') ?? 'BR';
    const [name, setName] = useState(null);
    const [detail, setDetail] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    useEffect(() => {
        if (!userId)
            return;
        usersApi.getMemberProfile(userId).then((p) => setName(p.name)).catch(() => undefined);
    }, [userId]);
    useEffect(() => {
        if (!userId) {
            setError('Missing player id');
            setLoading(false);
            return;
        }
        let cancelled = false;
        setLoading(true);
        setError(null);
        statsApi
            .getPlayerStats(userId, mode)
            .then((next) => {
            if (!cancelled)
                setDetail(next);
        })
            .catch((err) => {
            if (!cancelled)
                setError(errorMessage(err, 'Could not load player stats'));
        })
            .finally(() => {
            if (!cancelled)
                setLoading(false);
        });
        return () => {
            cancelled = true;
        };
    }, [userId, mode]);
    return (_jsxs(_Fragment, { children: [_jsx("div", { className: "topbar", children: _jsxs("div", { children: [_jsxs("h1", { children: [name ?? 'Player', " Stats"] }), _jsx("p", { children: _jsx("button", { type: "button", className: "btn btn-ghost", onClick: () => navigate(-1), children: "Back" }) })] }) }), _jsxs("div", { className: "content", children: [_jsx("nav", { className: "stats-mode-track", "aria-label": "Stats mode", role: "tablist", children: STAT_MODES.map((item) => (_jsx("button", { type: "button", role: "tab", "aria-selected": mode === item.mode, className: `stats-mode-chip${mode === item.mode ? ' active' : ''}`, onClick: () => setSearchParams({ mode: item.mode }), children: item.label }, item.mode))) }), error ? _jsx("p", { className: "error", children: error }) : null, loading ? (_jsx(ListSkeleton, { rows: 5 })) : detail ? (_jsxs(_Fragment, { children: [_jsxs("div", { className: "stat-tile-row", children: [_jsxs("div", { className: "stat-tile", children: [_jsx("span", { className: "muted", children: "Kills" }), _jsx("strong", { children: detail.totals.kills })] }), _jsxs("div", { className: "stat-tile", children: [_jsx("span", { className: "muted", children: "Deaths" }), _jsx("strong", { children: detail.totals.deaths })] }), _jsxs("div", { className: "stat-tile", children: [_jsx("span", { className: "muted", children: "Assists" }), _jsx("strong", { children: detail.totals.assists })] }), _jsxs("div", { className: "stat-tile", children: [_jsx("span", { className: "muted", children: "Damage" }), _jsx("strong", { children: detail.totals.damage })] }), _jsxs("div", { className: "stat-tile", children: [_jsx("span", { className: "muted", children: "K/D" }), _jsx("strong", { children: kdRatio(detail.totals.kills, detail.totals.deaths) })] }), _jsxs("div", { className: "stat-tile", children: [_jsx("span", { className: "muted", children: "Matches" }), _jsx("strong", { children: detail.matches })] })] }), _jsx("div", { className: "record-table-wrap", children: _jsxs("table", { className: "record-table", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "When" }), _jsx("th", { className: "points-col", children: "K" }), _jsx("th", { className: "points-col", children: "D" }), _jsx("th", { className: "points-col", children: "A" }), _jsx("th", { className: "points-col", children: "DMG" })] }) }), _jsxs("tbody", { children: [detail.entries.map((entry) => (_jsxs("tr", { children: [_jsx("td", { children: new Date(entry.recordedAt).toLocaleString() }), _jsx("td", { className: "points-col", children: entry.kills }), _jsx("td", { className: "points-col", children: entry.deaths }), _jsx("td", { className: "points-col", children: entry.assists }), _jsx("td", { className: "points-col", children: entry.damage })] }, entry.id))), detail.entries.length === 0 ? (_jsx("tr", { children: _jsxs("td", { colSpan: 5, className: "muted", children: ["No ", mode, " matches recorded yet."] }) })) : null] })] }) })] })) : null] })] }));
}
