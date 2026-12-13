import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useRef } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { isDesktopApp } from '../lib/platform';
import { startDirectionalTransition } from '../lib/viewTransition';
import { HomeHeroTab } from './home/HomeHeroTab';
import { HOME_TABS, TAB_PATHS, pathToTab } from './home/homeTabs';
import { SocialFooter } from './home/SocialFooter';
import { GuildTab } from './home/GuildTab';
import { TeamPlayersTab } from './home/TeamPlayersTab';
import { TournamentsTab } from './home/TournamentsTab';
function tabIndex(id) {
    return HOME_TABS.findIndex((t) => t.id === id);
}
function TabView({ id }) {
    switch (id) {
        case 'home':
            return _jsx(HomeHeroTab, {});
        case 'tournaments':
            return _jsx(TournamentsTab, {});
        case 'players':
            return _jsx(TeamPlayersTab, {});
        case 'guild':
            return _jsx(GuildTab, {});
    }
}
// The installed desktop app (Tauri) is for members, not marketing: it opens
// straight on Home (sign-in) and skips the other landing tabs.
function DesktopHome() {
    const location = useLocation();
    if (location.pathname !== TAB_PATHS.home) {
        return _jsx(Navigate, { to: TAB_PATHS.home, replace: true });
    }
    return (_jsxs("div", { className: "landing landing-desktop", children: [_jsx("div", { className: "brand-watermark", "aria-hidden": "true", children: _jsx("img", { src: "/sacred-logo-512.png", alt: "" }) }), _jsx("main", { className: "landing-main landing-stage", tabIndex: -1, children: _jsx("div", { className: "landing-page", children: _jsx(HomeHeroTab, {}) }) }), _jsx(SocialFooter, {})] }));
}
export function HomePage() {
    if (isDesktopApp())
        return _jsx(DesktopHome, {});
    return _jsx(BrowserHome, {});
}
function BrowserHome() {
    const location = useLocation();
    const navigate = useNavigate();
    // The URL path is the source of truth for which tab is open (not local
    // state) — that's what makes refresh, deep-links, and the browser
    // back/forward buttons land on the right tab instead of always resetting
    // to Home. See TAB_PATHS in homeTabs.ts for the id <-> path mapping.
    const tab = pathToTab(location.pathname);
    const stageRef = useRef(null);
    const skipFocusRef = useRef(true);
    useEffect(() => {
        // Skip the first paint so refresh doesn't yank focus into the stage.
        if (skipFocusRef.current) {
            skipFocusRef.current = false;
            return;
        }
        stageRef.current?.focus({ preventScroll: true });
    }, [tab]);
    function openTab(next) {
        if (next === tab)
            return;
        const direction = tabIndex(next) > tabIndex(tab) ? 'forward' : 'backward';
        startDirectionalTransition(() => {
            navigate(TAB_PATHS[next]);
        }, direction);
    }
    return (_jsxs("div", { className: "landing", children: [_jsx("div", { className: "brand-watermark", "aria-hidden": "true", children: _jsx("img", { src: "/sacred-logo-512.png", alt: "" }) }), _jsx("header", { className: "landing-nav", children: _jsx("nav", { className: "landing-tabs", "aria-label": "Home sections", children: HOME_TABS.map((t) => {
                        const selected = tab === t.id;
                        return (_jsx("button", { type: "button", role: "tab", "aria-selected": selected, className: `landing-tab${selected ? ' active' : ''}`, onClick: () => openTab(t.id), children: t.label }, t.id));
                    }) }) }), _jsx("main", { ref: stageRef, className: "landing-main landing-stage", tabIndex: -1, id: "landing-stage", children: _jsx("div", { className: "landing-page", children: _jsx(TabView, { id: tab }) }) }), _jsx(SocialFooter, {})] }));
}
