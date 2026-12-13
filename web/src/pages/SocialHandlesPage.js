import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useState } from 'react';
import * as orgApi from '../api/org';
import { IconButton } from '../ui/IconButton';
import { ListSkeleton } from '../ui/ListSkeleton';
import { AppDialog } from '../ui/AppDialog';
import { useAuth } from '../auth/AuthContext';
const FIELDS = [
    {
        key: 'email',
        field: 'contactEmail',
        label: 'Email',
        placeholder: 'org@example.com',
    },
    {
        key: 'instagram',
        field: 'instagramUrl',
        label: 'Instagram',
        placeholder: 'https://instagram.com/username',
    },
    {
        key: 'discord',
        field: 'discordUrl',
        label: 'Discord',
        placeholder: 'https://discord.gg/invite',
    },
    {
        key: 'youtube',
        field: 'youtubeUrl',
        label: 'YouTube',
        placeholder: 'https://youtube.com/@channel',
    },
    {
        key: 'kick',
        field: 'kickUrl',
        label: 'Kick',
        placeholder: 'https://kick.com/username',
    },
    {
        key: 'telegram',
        field: 'telegramUrl',
        label: 'Telegram',
        placeholder: 'https://t.me/username',
    },
];
const EMPTY = {
    contactEmail: null,
    instagramUrl: null,
    discordUrl: null,
    youtubeUrl: null,
    kickUrl: null,
    telegramUrl: null,
};
function hrefFor(key, value) {
    const v = value.trim();
    if (!v)
        return null;
    if (key === 'email')
        return `mailto:${v}`;
    if (v.includes('http'))
        return v;
    return null;
}
function PlatformIcon({ name }) {
    switch (name) {
        case 'email':
            return (_jsx("svg", { viewBox: "0 0 24 24", "aria-hidden": "true", children: _jsx("path", { fill: "currentColor", d: "M20 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm0 4-8 5L4 8V6l8 5 8-5v2z" }) }));
        case 'instagram':
            return (_jsx("svg", { viewBox: "0 0 24 24", "aria-hidden": "true", children: _jsx("path", { fill: "currentColor", d: "M7 2h10a5 5 0 0 1 5 5v10a5 5 0 0 1-5 5H7a5 5 0 0 1-5-5V7a5 5 0 0 1 5-5zm5 5.5A4.5 4.5 0 1 0 16.5 12 4.5 4.5 0 0 0 12 7.5zm0 7.2A2.7 2.7 0 1 1 14.7 12 2.7 2.7 0 0 1 12 14.7zM17.8 6.9a1.1 1.1 0 1 0 1.1 1.1 1.1 1.1 0 0 0-1.1-1.1z" }) }));
        case 'discord':
            return (_jsx("svg", { viewBox: "0 0 24 24", "aria-hidden": "true", children: _jsx("path", { fill: "currentColor", d: "M19.27 5.33A16.6 16.6 0 0 0 14.9 4.2l-.2.37a14.8 14.8 0 0 1 3.55 1.4 12.7 12.7 0 0 0-11.5 0 14.5 14.5 0 0 1 3.5-1.4l-.2-.37A16.5 16.5 0 0 0 5.7 5.33 17.7 17.7 0 0 0 2.5 16.6a16.3 16.3 0 0 0 5 2.5l.64-.99a10.7 10.7 0 0 1-1.6-.76l.4-.3a12.1 12.1 0 0 0 10.1 0l.4.3a10.7 10.7 0 0 1-1.6.76l.64.99a16.3 16.3 0 0 0 5-2.5 17.6 17.6 0 0 0-3.28-11.27zM9.3 14.3c-.9 0-1.64-.8-1.64-1.78S8.4 10.74 9.3 10.74s1.65.8 1.64 1.78-.74 1.78-1.64 1.78zm5.4 0c-.9 0-1.64-.8-1.64-1.78s.74-1.78 1.64-1.78 1.65.8 1.64 1.78-.74 1.78-1.64 1.78z" }) }));
        case 'youtube':
            return (_jsx("svg", { viewBox: "0 0 24 24", "aria-hidden": "true", children: _jsx("path", { fill: "currentColor", d: "M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.5 12 3.5 12 3.5s-7.5 0-9.4.6A3 3 0 0 0 .5 6.2 31.5 31.5 0 0 0 0 12a31.5 31.5 0 0 0 .5 5.8 3 3 0 0 0 2.1 2.1c1.9.6 9.4.6 9.4.6s7.5 0 9.4-.6a3 3 0 0 0 2.1-2.1A31.5 31.5 0 0 0 24 12a31.5 31.5 0 0 0-.5-5.8zM9.8 15.5v-7L16 12z" }) }));
        case 'kick':
            return (_jsx("svg", { viewBox: "0 0 24 24", "aria-hidden": "true", children: _jsx("path", { fill: "currentColor", d: "M2 2h6v6h2V6h2V2h6v6h-2v2h-2v4h2v2h2v6h-6v-4h-2v-2h-2v6H2z" }) }));
        case 'telegram':
            return (_jsx("svg", { viewBox: "0 0 24 24", "aria-hidden": "true", children: _jsx("path", { fill: "currentColor", d: "M21.9 4.2 2.9 11.4c-1.3.5-1.3 1.2-.2 1.5l4.9 1.5 1.9 5.7c.2.6.4.9.9.9.6 0 .8-.3 1.1-.6l2.3-2.2 4.8 3.5c.9.5 1.5.2 1.7-.8l3.1-14.7c.3-1.2-.5-1.8-1.5-1.4zM9.6 14.3l-.2 3.1-1.1-3.7L18.4 7 9.6 14.3z" }) }));
    }
}
export function SocialHandlesPage() {
    const { org } = useAuth();
    const [handles, setHandles] = useState(EMPTY);
    const [isOwner, setIsOwner] = useState(false);
    const [orgName, setOrgName] = useState(org?.name ?? 'Your org');
    const [loading, setLoading] = useState(true);
    const [editing, setEditing] = useState(null);
    const [draft, setDraft] = useState('');
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState(null);
    useEffect(() => {
        let cancelled = false;
        void (async () => {
            setLoading(true);
            try {
                const detail = await orgApi.getMyOrg();
                if (cancelled)
                    return;
                setHandles(detail.socialHandles ?? EMPTY);
                setIsOwner(detail.isOwner);
                setOrgName(detail.name);
            }
            catch {
                if (!cancelled)
                    setError('Could not load social handles');
            }
            finally {
                if (!cancelled)
                    setLoading(false);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, []);
    const openEdit = (field) => {
        if (!isOwner)
            return;
        setEditing(field);
        setDraft(handles[field.field] ?? '');
        setError(null);
    };
    const onSave = async (e) => {
        e.preventDefault();
        if (!editing)
            return;
        setSaving(true);
        setError(null);
        try {
            const next = await orgApi.updateOrgSocialHandles({
                [editing.field]: draft.trim(),
            });
            setHandles(next);
            setEditing(null);
        }
        catch {
            setError('Could not save — check the link format');
        }
        finally {
            setSaving(false);
        }
    };
    return (_jsxs(_Fragment, { children: [_jsx("div", { className: "topbar", children: _jsxs("div", { children: [_jsx("h1", { children: "Org Links" }), _jsxs("p", { children: [orgName, " \u00B7 partnerships & inquiries", isOwner ? ' · owners can edit' : ''] })] }) }), _jsxs("div", { className: "content", children: [loading ? (_jsx(ListSkeleton, { rows: 6 })) : (_jsx("div", { className: "contact-list", children: FIELDS.map((c) => {
                            const value = (handles[c.field] ?? '').trim();
                            const href = hrefFor(c.key, value);
                            return (_jsxs("div", { className: "contact-card", children: [_jsxs("div", { className: "contact-card-main", children: [_jsx("span", { className: `contact-platform-icon platform-${c.key}`, "aria-hidden": "true", children: _jsx(PlatformIcon, { name: c.key }) }), _jsxs("div", { style: { minWidth: 0 }, children: [_jsx("div", { className: "label", children: c.label }), href ? (_jsx("a", { className: "value", href: href, target: c.key === 'email' ? undefined : '_blank', rel: c.key === 'email' ? undefined : 'noreferrer', children: value })) : (_jsx("div", { className: "value", style: { fontStyle: 'italic', color: 'var(--text-dim)' }, children: isOwner ? 'Add your link here' : 'Not set' }))] })] }), _jsxs("div", { style: { display: 'flex', gap: 6 }, children: [isOwner ? (_jsx(IconButton, { icon: "edit", label: "Edit", onClick: () => openEdit(c) })) : null, _jsx(IconButton, { icon: "copy", label: "Copy", disabled: !value, onClick: () => navigator.clipboard.writeText(value) })] })] }, c.field));
                        }) })), editing ? (_jsx(AppDialog, { open: true, title: `Edit ${editing.label}`, onClose: () => setEditing(null), children: _jsxs("form", { onSubmit: onSave, children: [_jsx("input", { value: draft, onChange: (e) => setDraft(e.target.value), placeholder: editing.placeholder, autoComplete: "off" }), error ? _jsx("p", { className: "error", children: error }) : null, _jsxs("div", { className: "modal-actions", children: [_jsx("button", { type: "button", className: "btn btn-ghost", onClick: () => setEditing(null), children: "Cancel" }), _jsx("button", { type: "submit", className: "btn btn-primary", disabled: saving, children: saving ? 'Saving…' : 'Save' })] })] }) })) : null] })] }));
}
