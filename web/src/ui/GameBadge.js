import { jsx as _jsx } from "react/jsx-runtime";
/** Compact game letter badge for Content Creators. Free Fire → V (afar).
 *  Creator hexagon V + esports PRO are image badges (`CreatorBadge` / `ProBadge`).
 */
const META = {
    FREE_FIRE: { letter: 'V', label: 'Free Fire', tone: 'ff' },
    BGMI: { letter: 'B', label: 'BGMI', tone: 'bgmi' },
    MOBILE_LEGENDS: { letter: 'M', label: 'Mobile Legends', tone: 'ml' },
    LOL: { letter: 'L', label: 'League of Legends', tone: 'lol' },
};
function metaFor(game) {
    const known = META[game];
    if (known)
        return known;
    const letter = (game.trim().charAt(0) || '?').toUpperCase();
    return { letter, label: game, tone: 'other' };
}
export function GameBadge({ game }) {
    const { letter, label, tone } = metaFor(game);
    return (_jsx("span", { className: `game-badge game-badge--${tone}`, title: label, "aria-label": label, children: letter }));
}
export function GameBadgeRow({ games }) {
    if (!games.length) {
        return (_jsx("span", { className: "game-badge game-badge--all", title: "All games", "aria-label": "All games", children: "\u2605" }));
    }
    return (_jsx("span", { className: "game-badge-row", children: games.map((g) => (_jsx(GameBadge, { game: g }, g))) }));
}
/** Hexagon V — content creator mark. */
export function CreatorBadge({ compact = false }) {
    const size = compact ? 16 : 22;
    return (_jsx("img", { className: `role-badge-img${compact ? ' role-badge-img--sm' : ''}`, src: "/badges/v-badge.png", alt: "", title: "Content Creator", "aria-label": "Content Creator", width: size, height: size }));
}
/** Crown PRO — roster / esports only. Never for guild-only. */
export function ProBadge({ compact = false }) {
    const size = compact ? 16 : 22;
    return (_jsx("img", { className: `role-badge-img${compact ? ' role-badge-img--sm' : ''}`, src: "/badges/pro-badge.png", alt: "", title: "Esports Pro", "aria-label": "Esports Pro", width: size, height: size }));
}
