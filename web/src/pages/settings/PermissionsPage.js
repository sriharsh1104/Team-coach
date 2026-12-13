import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
const PERMS = [
    {
        key: 'microphone',
        title: 'Microphone',
        why: 'Needed for Team Voice, Guild Voice, and Direct Voice.',
        queryName: 'microphone',
    },
    {
        key: 'camera',
        title: 'Camera',
        why: 'Optional video in voice channels.',
        queryName: 'camera',
    },
    {
        key: 'notifications',
        title: 'Notifications',
        why: 'Browser alerts for messages and calls when the tab is in the background.',
        queryName: 'notifications',
    },
];
async function readState(queryName) {
    if (queryName === 'notifications') {
        if (!('Notification' in window))
            return 'unknown';
        const n = Notification.permission;
        if (n === 'granted')
            return 'granted';
        if (n === 'denied')
            return 'denied';
        return 'prompt';
    }
    if (!navigator.permissions?.query)
        return 'unknown';
    try {
        const status = await navigator.permissions.query({
            name: queryName,
        });
        if (status.state === 'granted')
            return 'granted';
        if (status.state === 'denied')
            return 'denied';
        return 'prompt';
    }
    catch {
        return 'unknown';
    }
}
export function PermissionsPage() {
    const [states, setStates] = useState({
        microphone: 'unknown',
        camera: 'unknown',
        notifications: 'unknown',
    });
    const [busy, setBusy] = useState(null);
    const [hint, setHint] = useState(null);
    const refresh = useCallback(async () => {
        const next = {
            microphone: 'unknown',
            camera: 'unknown',
            notifications: 'unknown',
        };
        for (const p of PERMS) {
            next[p.key] = await readState(p.queryName);
        }
        setStates(next);
    }, []);
    useEffect(() => {
        void refresh();
    }, [refresh]);
    async function onAllow(key) {
        setBusy(key);
        setHint(null);
        try {
            if (key === 'notifications') {
                if (!('Notification' in window)) {
                    setHint('Notifications are not supported in this browser.');
                    return;
                }
                const result = await Notification.requestPermission();
                if (result !== 'granted') {
                    setHint('Notifications blocked — enable them in your browser site settings.');
                }
            }
            else {
                const constraints = key === 'microphone'
                    ? { audio: true, video: false }
                    : { audio: false, video: true };
                const stream = await navigator.mediaDevices.getUserMedia(constraints);
                stream.getTracks().forEach((t) => t.stop());
            }
        }
        catch {
            setHint(`Could not enable ${key}. Check the lock icon in the address bar or browser site settings.`);
        }
        finally {
            setBusy(null);
            await refresh();
        }
    }
    return (_jsxs(_Fragment, { children: [_jsx("div", { className: "topbar", children: _jsxs("div", { children: [_jsx("h1", { children: "Permissions" }), _jsx("p", { children: "Browser mic, camera, and notifications" })] }) }), _jsxs("div", { className: "content settings-page", children: [_jsx("p", { className: "auth-footer", style: { marginTop: 0 }, children: _jsx(Link, { to: "/settings", children: "\u2190 Settings" }) }), _jsx("p", { className: "muted", children: "Asked when you use voice or notifications. Allow here, or open browser site settings to turn something off." }), hint ? _jsx("p", { className: "error", children: hint }) : null, _jsx("div", { className: "settings-group", children: PERMS.map((p, index) => {
                            const granted = states[p.key] === 'granted';
                            return (_jsxs("div", { className: `settings-perm-row${index === PERMS.length - 1 ? ' last' : ''}`, children: [_jsx("span", { className: `settings-perm-dot${granted ? ' on' : ''}`, "aria-hidden": true }), _jsxs("div", { className: "settings-row-body", children: [_jsx("span", { className: "settings-row-label", children: p.title }), _jsx("span", { className: "settings-row-sub", children: p.why })] }), granted ? (_jsx("span", { className: "settings-row-value", children: "On" })) : (_jsx("button", { type: "button", className: "btn btn-ghost", disabled: busy === p.key, onClick: () => void onAllow(p.key), children: busy === p.key ? '…' : 'Allow' }))] }, p.key));
                        }) })] })] }));
}
