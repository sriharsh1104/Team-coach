import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { isDesktopApp } from '../../lib/platform';
import { GuildLoginTab } from './GuildLoginTab';
// Desktop installers are published by .github/workflows/desktop-build.yml to
// GitHub Releases under STABLE file names, so "latest/download/<name>" always
// points at the newest build. Override per deploy via env if you host them
// elsewhere (see web/DESKTOP.md "Website download links").
const RELEASES_LATEST = 'https://github.com/sriharsh1104/Team-coach/releases/latest/download';
const LINUX_URL = import.meta.env.VITE_DESKTOP_LINUX_URL?.trim() ||
    `${RELEASES_LATEST}/sacred-esports-linux-x64.deb`;
const WINDOWS_URL = import.meta.env.VITE_DESKTOP_WINDOWS_URL?.trim() ||
    `${RELEASES_LATEST}/sacred-esports-windows-x64-setup.exe`;
// android-apk.yml republishes this exact asset on every mobile push.
// sacredesports.com/app-release.apk redirects here (in-app updates use that).
const APK_URL = import.meta.env.VITE_APK_URL?.trim() ||
    'https://github.com/sriharsh1104/Team-coach/releases/download/mobile-latest/SacredTeamCoach.apk';
function DownloadCta({ label, href }) {
    if (!href) {
        return (_jsxs("button", { type: "button", className: "landing-cta", disabled: true, children: [label, _jsx("span", { className: "landing-cta-soon", children: "Coming soon" })] }));
    }
    return (_jsx("a", { className: "landing-cta", href: href, rel: "noreferrer", children: label }));
}
export function HomeHeroTab() {
    // Inside the installed desktop app the desktop installers are pointless;
    // only the Android CTA stays.
    const inDesktop = isDesktopApp();
    return (_jsxs("section", { className: "landing-home-split", children: [_jsxs("div", { className: "landing-hero", children: [_jsx("div", { className: "landing-hero-glow", "aria-hidden": "true" }), _jsx("p", { className: "landing-eyebrow", children: "Competitive Organisation" }), _jsx("h1", { className: "landing-title", children: "Sacred Esports" }), _jsx("p", { className: "landing-lead", children: "Improve every match. Perform as one. Download the team app, join tournaments, or reach the org for tryouts and partnerships." }), _jsxs("div", { className: "landing-cta-row", children: [!inDesktop && (_jsxs(_Fragment, { children: [_jsx(DownloadCta, { label: "Download for Linux (.deb)", href: LINUX_URL }), _jsx(DownloadCta, { label: "Download for Windows (.exe)", href: WINDOWS_URL })] })), _jsx(DownloadCta, { label: "Download Android APK", href: APK_URL })] })] }), _jsx("aside", { className: "landing-home-auth", "aria-label": "Sign in", children: _jsx(GuildLoginTab, {}) })] }));
}
