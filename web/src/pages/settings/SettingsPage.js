import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { useDateTimeFormat } from '../../datetime/DateTimeFormatContext';
import { DATE_FORMAT_OPTIONS, TIME_FORMAT_OPTIONS, } from '../../datetime/formats';
import { useTheme } from '../../theme/ThemeContext';
import { THEME_PREFERENCE_OPTIONS, } from '../../theme/theme';
function appVersion() {
    return '1.0.0';
}
function SettingsGlyph({ name }) {
    const stroke = {
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 2,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
    };
    return (_jsxs("svg", { viewBox: "0 0 24 24", width: "20", height: "20", "aria-hidden": "true", children: [name === 'shield' ? (_jsx("path", { d: "M12 3 5 6v6c0 4.2 2.8 7.4 7 9 4.2-1.6 7-4.8 7-9V6z", ...stroke })) : null, name === 'phone' ? (_jsxs(_Fragment, { children: [_jsx("rect", { x: "7", y: "2", width: "10", height: "20", rx: "2", ...stroke }), _jsx("path", { d: "M11 18h2", ...stroke })] })) : null, name === 'share' ? (_jsxs(_Fragment, { children: [_jsx("circle", { cx: "6", cy: "12", r: "2", ...stroke }), _jsx("circle", { cx: "16", cy: "7", r: "2", ...stroke }), _jsx("circle", { cx: "16", cy: "17", r: "2", ...stroke }), _jsx("path", { d: "m8 11 6-3M8 13l6 3", ...stroke })] })) : null, name === 'sliders' ? (_jsxs(_Fragment, { children: [_jsx("path", { d: "M4 7h16M4 17h16", ...stroke }), _jsx("circle", { cx: "9", cy: "7", r: "2", ...stroke }), _jsx("circle", { cx: "15", cy: "17", r: "2", ...stroke })] })) : null, name === 'clock' ? (_jsxs(_Fragment, { children: [_jsx("circle", { cx: "12", cy: "12", r: "8", ...stroke }), _jsx("path", { d: "M12 8v5l3 2", ...stroke })] })) : null, name === 'book' ? (_jsx("path", { d: "M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zM6 3v16", ...stroke })) : null, name === 'info' ? (_jsxs(_Fragment, { children: [_jsx("circle", { cx: "12", cy: "12", r: "8", ...stroke }), _jsx("path", { d: "M12 11v5M12 8h.01", ...stroke })] })) : null, name === 'logout' ? (_jsxs(_Fragment, { children: [_jsx("path", { d: "M9 6H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h3", ...stroke }), _jsx("path", { d: "M14 16l4-4-4-4M18 12H9", ...stroke })] })) : null, name === 'pencil' ? (_jsxs(_Fragment, { children: [_jsx("path", { d: "M12 20h9", ...stroke }), _jsx("path", { d: "M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z", ...stroke })] })) : null] }));
}
function SettingsRow({ icon, to, onClick, label, subtitle, value, last, }) {
    const className = `settings-row${last ? ' last' : ''}`;
    const body = (_jsxs(_Fragment, { children: [_jsx("span", { className: "settings-row-icon", children: _jsx(SettingsGlyph, { name: icon }) }), _jsxs("div", { className: "settings-row-body", children: [_jsx("span", { className: "settings-row-label", children: label }), subtitle ? _jsx("span", { className: "settings-row-sub", children: subtitle }) : null] }), value ? _jsx("span", { className: "settings-row-value", children: value }) : null, _jsx("span", { className: "settings-row-chevron", "aria-hidden": true, children: "\u203A" })] }));
    if (to) {
        return (_jsx(Link, { to: to, className: className, children: body }));
    }
    return (_jsx("button", { type: "button", className: className, onClick: onClick, children: body }));
}
function useModalDialog(open) {
    const ref = useRef(null);
    useEffect(() => {
        const dialog = ref.current;
        if (!dialog)
            return;
        if (open) {
            if (!dialog.open)
                dialog.showModal();
        }
        else if (dialog.open) {
            dialog.close();
        }
    }, [open]);
    useEffect(() => {
        const dialog = ref.current;
        if (!dialog || 'closedBy' in HTMLDialogElement.prototype)
            return;
        const onClick = (event) => {
            if (event.target !== dialog)
                return;
            const rect = dialog.getBoundingClientRect();
            const inside = rect.top <= event.clientY &&
                event.clientY <= rect.top + rect.height &&
                rect.left <= event.clientX &&
                event.clientX <= rect.left + rect.width;
            if (!inside)
                dialog.close();
        };
        dialog.addEventListener('click', onClick);
        return () => dialog.removeEventListener('click', onClick);
    }, []);
    return ref;
}
/**
 * Unified Settings hub — mirrors mobile SettingsScreen.
 */
export function SettingsPage() {
    const { user, logout } = useAuth();
    const navigate = useNavigate();
    const { preference, setTheme } = useTheme();
    const { dateFormat, timeFormat, setDateFormat, setTimeFormat } = useDateTimeFormat();
    const [themePickerOpen, setThemePickerOpen] = useState(false);
    const [dateTimePickerOpen, setDateTimePickerOpen] = useState(false);
    const themeDialogRef = useModalDialog(themePickerOpen);
    const dateTimeDialogRef = useModalDialog(dateTimePickerOpen);
    const themeLabel = THEME_PREFERENCE_OPTIONS.find((o) => o.id === preference)?.label ??
        'Black';
    const dateLabel = DATE_FORMAT_OPTIONS.find((o) => o.id === dateFormat)?.label ?? 'DD/MM/YYYY';
    const timeLabel = TIME_FORMAT_OPTIONS.find((o) => o.id === timeFormat)?.label ?? '12-Hour';
    const initial = (user?.name?.trim()?.[0] ?? '?').toUpperCase();
    return (_jsxs(_Fragment, { children: [_jsx("div", { className: "topbar", children: _jsxs("div", { children: [_jsx("h1", { children: "Settings" }), _jsx("p", { children: "Account, preferences, and support" })] }) }), _jsxs("div", { className: "content settings-page", children: [_jsx("div", { className: "settings-block-profile", children: _jsxs("div", { className: "settings-profile-card", children: [_jsx("div", { className: "settings-avatar", "aria-hidden": true, children: user?.avatarUrl ? (_jsx("img", { src: user.avatarUrl, alt: "" })) : (_jsx("span", { children: initial })) }), _jsxs("div", { className: "settings-profile-text", children: [_jsx("div", { className: "settings-profile-name", children: user?.name ?? 'Player' }), _jsx("div", { className: "settings-profile-email", children: user?.email ?? '' })] }), _jsxs(Link, { to: "/profile?edit=1", className: "btn btn-primary settings-edit-btn", children: [_jsx(SettingsGlyph, { name: "pencil" }), "Edit"] })] }) }), _jsxs("div", { className: "settings-block-account", children: [_jsx("p", { className: "settings-section-label", children: "Account" }), _jsxs("div", { className: "settings-group", children: [_jsx(SettingsRow, { icon: "shield", to: "/settings/account", label: "Account Settings" }), _jsx(SettingsRow, { icon: "phone", to: "/settings/permissions", label: "Permissions" }), _jsx(SettingsRow, { icon: "share", to: "/profile?tab=social&edit=1", label: "My Social Handles", subtitle: "WhatsApp, Instagram, Discord, and more", last: true })] })] }), _jsxs("div", { className: "settings-block-prefs", children: [_jsx("p", { className: "settings-section-label", children: "Preferences" }), _jsxs("div", { className: "settings-group", children: [_jsx(SettingsRow, { icon: "sliders", label: "Theme", value: themeLabel, onClick: () => setThemePickerOpen(true) }), _jsx(SettingsRow, { icon: "clock", label: "Date & Time Format", value: `${dateLabel} · ${timeLabel}`, onClick: () => setDateTimePickerOpen(true), last: true })] })] }), _jsxs("div", { className: "settings-block-support", children: [_jsx("p", { className: "settings-section-label", children: "Support" }), _jsxs("div", { className: "settings-group", children: [_jsx(SettingsRow, { icon: "book", to: "/settings/help", label: "Help & Support" }), _jsx(SettingsRow, { icon: "info", to: "/settings/about", label: "About", subtitle: "Version, legal & publisher", value: `v${appVersion()}`, last: true })] })] }), _jsx("div", { className: "settings-block-logout", children: _jsxs("button", { type: "button", className: "settings-logout-btn", onClick: () => {
                                void logout().then(() => navigate('/'));
                            }, children: [_jsx(SettingsGlyph, { name: "logout" }), "Log Out"] }) })] }), _jsxs("dialog", { ref: themeDialogRef, className: "settings-dialog", closedby: "any", "aria-labelledby": "settings-theme-title", onClose: () => setThemePickerOpen(false), children: [_jsx("h1", { id: "settings-theme-title", className: "settings-modal-heading", children: "Theme" }), THEME_PREFERENCE_OPTIONS.map((opt) => {
                        const active = preference === opt.id;
                        return (_jsxs("button", { type: "button", className: "settings-modal-row", autoFocus: active, onClick: () => {
                                setTheme(opt.id);
                                setThemePickerOpen(false);
                            }, children: [_jsx("span", { className: "settings-theme-swatch", style: { backgroundColor: opt.swatch } }), _jsx("span", { className: "settings-modal-label", children: opt.label }), active ? _jsx("span", { className: "settings-modal-check", children: "\u2713" }) : null] }, opt.id));
                    }), _jsx("form", { method: "dialog", children: _jsx("button", { type: "submit", className: "settings-modal-done", children: "Close" }) })] }), _jsxs("dialog", { ref: dateTimeDialogRef, className: "settings-dialog", closedby: "any", "aria-labelledby": "settings-datetime-title", onClose: () => setDateTimePickerOpen(false), children: [_jsx("h1", { id: "settings-datetime-title", className: "settings-modal-heading", children: "Date Format" }), DATE_FORMAT_OPTIONS.map((opt, index) => {
                        const active = dateFormat === opt.id;
                        return (_jsxs("button", { type: "button", className: "settings-modal-row", autoFocus: index === 0, onClick: () => setDateFormat(opt.id), children: [_jsx("span", { className: "settings-modal-label", children: opt.label }), active ? _jsx("span", { className: "settings-modal-check", children: "\u2713" }) : null] }, opt.id));
                    }), _jsx("p", { className: "settings-modal-heading", style: { marginTop: 8 }, children: "Time Format" }), TIME_FORMAT_OPTIONS.map((opt) => {
                        const active = timeFormat === opt.id;
                        return (_jsxs("button", { type: "button", className: "settings-modal-row", onClick: () => setTimeFormat(opt.id), children: [_jsx("span", { className: "settings-modal-label", children: opt.label }), active ? _jsx("span", { className: "settings-modal-check", children: "\u2713" }) : null] }, opt.id));
                    }), _jsx("form", { method: "dialog", children: _jsx("button", { type: "submit", className: "settings-modal-done", autoFocus: false, children: "Done" }) })] })] }));
}
