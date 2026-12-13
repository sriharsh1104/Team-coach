import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useMemo, useState } from 'react';
import { resolveMediaUrl } from '../../api/client';
import { getPublicRoster, } from '../../api/publicRoster';
import { RosterPageSkeleton } from '../../ui/LandingSkeleton';
import { formatInGameRole } from './teamPlayers';
function displayIgn(p) {
    return (p.inGameName?.trim() || p.name).trim();
}
function initials(p) {
    const ign = displayIgn(p).replace(/[^A-Za-z0-9]/g, '');
    return (ign.slice(0, 2) || '?').toUpperCase();
}
function roleLabel(p) {
    if (p.isOwner)
        return 'Mentor';
    if (p.role === 'COACH')
        return 'Coach';
    if (p.role === 'ANALYST')
        return 'Analyst';
    return 'Player';
}
function PlayerRow({ player }) {
    const ign = displayIgn(player);
    const avatar = resolveMediaUrl(player.avatarUrl);
    const tags = (player.inGameRoles ?? []).map(formatInGameRole);
    return (_jsxs("article", { className: "roster-row", children: [avatar ? (_jsx("img", { className: "roster-row-avatar", src: avatar, alt: "" })) : (_jsx("span", { className: "roster-row-avatar roster-row-avatar--fallback", "aria-hidden": "true", children: initials(player) })), _jsxs("div", { className: "roster-row-body", children: [_jsxs("div", { className: "roster-row-top", children: [_jsx("h3", { children: ign }), _jsx("span", { className: "roster-row-role", children: roleLabel(player) })] }), player.inGameName && player.inGameName.trim() !== player.name.trim() ? (_jsx("p", { className: "roster-row-name", children: player.name })) : null, tags.length > 0 ? (_jsx("p", { className: "roster-row-tags", children: tags.join(' · ') })) : null] })] }));
}
export function TeamPlayersTab() {
    const [players, setPlayers] = useState(null);
    const [error, setError] = useState(null);
    useEffect(() => {
        let alive = true;
        void getPublicRoster()
            .then((data) => {
            if (!alive)
                return;
            setPlayers(data.roster ?? data.players ?? []);
            setError(null);
        })
            .catch(() => {
            if (!alive)
                return;
            setPlayers([]);
            setError('Could not load the Sacred roster right now.');
        });
        return () => {
            alive = false;
        };
    }, []);
    const { mentors, roster } = useMemo(() => {
        const list = players ?? [];
        const mentors = list.filter((p) => p.isOwner || p.role === 'COACH');
        const roster = list.filter((p) => !p.isOwner && p.role !== 'COACH');
        return { mentors, roster };
    }, [players]);
    if (players === null) {
        return _jsx(RosterPageSkeleton, {});
    }
    return (_jsxs("section", { className: "landing-section landing-tab-panel roster-section", children: [_jsxs("div", { className: "game-tags", role: "tablist", "aria-label": "Game", children: [_jsx("button", { type: "button", className: "game-tag active", role: "tab", "aria-selected": "true", children: "Free Fire" }), _jsxs("button", { type: "button", className: "game-tag", disabled: true, children: ["BGMI", _jsx("span", { className: "game-tag-soon", children: "Coming soon" })] })] }), error ? _jsx("p", { className: "roster-status", children: error }) : null, players.length === 0 && !error ? (_jsx("p", { className: "roster-status", children: "Roster will appear here once the team is set." })) : (_jsxs("div", { className: "roster-columns", children: [_jsxs("div", { className: "roster-column", children: [_jsx("h3", { className: "roster-heading", children: "Roster" }), _jsx("div", { className: "roster-list", children: roster.map((p) => (_jsx(PlayerRow, { player: p }, p.userId))) })] }), mentors.length > 0 ? (_jsxs("aside", { className: "roster-column roster-column--mentor", children: [_jsx("h3", { className: "roster-heading", children: "Mentor" }), _jsx("div", { className: "roster-list", children: mentors.map((p) => (_jsx(PlayerRow, { player: p }, p.userId))) })] })) : null] }))] }));
}
