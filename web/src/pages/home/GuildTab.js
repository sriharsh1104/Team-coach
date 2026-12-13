import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { resolveMediaUrl } from '../../api/client';
import { getPublicRoster, } from '../../api/publicRoster';
import { GuildPageSkeleton } from '../../ui/LandingSkeleton';
import { formatInGameRole } from './teamPlayers';
import { TAB_PATHS } from './homeTabs';
const GUILD_FALLBACK = {
    name: 'Sacred Esports',
    id: '3015174327',
    logo: '/sacred-logo-512.png',
};
function initials(ign) {
    return ign.replace(/[^A-Za-z]/g, '').slice(0, 2).toUpperCase() || '?';
}
function PersonRow({ ign, role, sub, avatarUrl, }) {
    const src = resolveMediaUrl(avatarUrl ?? null);
    return (_jsxs("li", { className: "guild-person", children: [src ? (_jsx("img", { className: "guild-person-avatar guild-person-avatar--img", src: src, alt: "" })) : (_jsx("span", { className: "guild-person-avatar", "aria-hidden": "true", children: initials(ign) })), _jsxs("span", { className: "guild-person-main", children: [_jsx("span", { className: "guild-person-ign", children: ign }), sub ? _jsx("span", { className: "guild-person-sub", children: sub }) : null] }), role ? _jsx("span", { className: "guild-person-role", children: role }) : null] }));
}
function displayIgn(name, inGameName) {
    return (inGameName?.trim() || name).trim();
}
function formatRosterRole(p) {
    if (p.isOwner)
        return 'Mentor';
    if (p.role === 'COACH')
        return 'Coach';
    if (p.role === 'ANALYST')
        return 'Analyst';
    return 'Player';
}
function formatAchievementDate(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
    if (!m)
        return iso;
    return `${m[3]}/${m[2]}/${m[1]}`;
}
export function GuildTab() {
    const [orgName, setOrgName] = useState(GUILD_FALLBACK.name);
    const [guildId, setGuildId] = useState(GUILD_FALLBACK.id);
    const [roster, setRoster] = useState([]);
    const [achievements, setAchievements] = useState([]);
    const [loading, setLoading] = useState(true);
    useEffect(() => {
        let alive = true;
        void getPublicRoster()
            .then((data) => {
            if (!alive)
                return;
            setOrgName(data.orgName || GUILD_FALLBACK.name);
            setGuildId(data.freeFireGuildId || GUILD_FALLBACK.id);
            setRoster(data.roster ?? data.players ?? []);
            setAchievements(data.achievements ?? []);
            setLoading(false);
        })
            .catch(() => {
            if (!alive)
                return;
            setLoading(false);
        });
        return () => {
            alive = false;
        };
    }, []);
    // Esports org owners only — guild community list is hidden on this page.
    const owners = roster.filter((p) => p.isOwner);
    if (loading) {
        return _jsx(GuildPageSkeleton, {});
    }
    return (_jsx("section", { className: "landing-section landing-tab-panel guild-section", children: _jsxs("div", { className: "guild-layout", children: [_jsxs("div", { className: "guild-main-col", children: [_jsxs("article", { className: "guild-profile", children: [_jsx("div", { className: "guild-logo-wrap", children: _jsx("img", { src: GUILD_FALLBACK.logo, alt: `${orgName} guild logo` }) }), _jsxs("div", { className: "guild-profile-body", children: [_jsx("p", { className: "guild-kicker", children: "Guild profile" }), _jsx("h3", { className: "guild-name", children: orgName }), _jsxs("p", { className: "guild-id", children: [_jsx("span", { children: "Guild ID" }), _jsx("strong", { children: guildId })] }), _jsx("h4", { children: "Owner" }), _jsx("ul", { className: "guild-people", children: owners.length === 0 ? (_jsx("li", { className: "guild-person", children: _jsx("span", { className: "guild-person-main", children: _jsx("span", { className: "guild-person-sub", children: "No owner listed yet." }) }) })) : (owners.map((person) => (_jsx(PersonRow, { ign: displayIgn(person.name, person.inGameName), role: "Owner", avatarUrl: person.avatarUrl }, person.userId)))) })] })] }), _jsxs("article", { className: "guild-panel", children: [_jsxs("div", { className: "guild-panel-head", children: [_jsx("h4", { children: "Esports roster" }), _jsxs("p", { children: ["Sacred esports seats \u2014 full view on", ' ', _jsx(Link, { to: TAB_PATHS.players, children: "Roster" }), "."] })] }), _jsx("ul", { className: "guild-people", children: roster.length === 0 ? (_jsx("li", { className: "guild-person", children: _jsx("span", { className: "guild-person-main", children: _jsx("span", { className: "guild-person-sub", children: "No roster seats yet." }) }) })) : (roster.map((player) => (_jsx(PersonRow, { ign: displayIgn(player.name, player.inGameName), role: formatRosterRole(player), sub: (player.inGameRoles ?? [])
                                            .map(formatInGameRole)
                                            .join(' · '), avatarUrl: player.avatarUrl }, player.userId)))) })] })] }), _jsx("div", { className: "guild-side-col", children: _jsxs("article", { className: "guild-panel guild-achieve-panel", children: [_jsxs("div", { className: "guild-panel-head", children: [_jsx("h4", { children: "Achievements" }), _jsx("p", { children: "Grand finals and circuit highlights from the Sacred shelf." })] }), achievements.length === 0 ? (_jsx("div", { className: "guild-achieve-blank", "aria-hidden": "true" })) : (_jsx("ul", { className: "guild-people guild-achieve-list", children: achievements.map((item) => (_jsxs("li", { className: "guild-person guild-achieve-row", children: [_jsx("span", { className: "guild-person-avatar", "aria-hidden": "true", children: "\u2605" }), _jsxs("span", { className: "guild-person-main", children: [_jsx("span", { className: "guild-person-ign", children: item.name }), _jsx("span", { className: "guild-person-sub", children: formatAchievementDate(item.playedAt) })] }), _jsx("span", { className: "guild-person-role", children: item.standing })] }, item.id))) }))] }) })] }) }));
}
