import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useState } from 'react';
import { copyText } from '../lib/copyText';
import { publicInviteUrl } from '../lib/publicInviteUrl';
import { InviteQr } from './InviteQr';
export function InviteSharePanel({ referralLink, orgCode, title = 'Invite', hint, inviteCount, }) {
    const [copied, setCopied] = useState(false);
    const shareUrl = publicInviteUrl(referralLink);
    async function onCopy() {
        const ok = await copyText(shareUrl);
        if (ok) {
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1600);
        }
    }
    return (_jsxs("div", { className: "panel invite-panel", children: [_jsxs("div", { className: "invite-panel-head", children: [_jsx("h2", { className: "profile-section-title", children: title }), orgCode ? (_jsxs("p", { className: "invite-org-code", children: ["Code ", _jsx("strong", { children: orgCode })] })) : null] }), hint ? _jsx("p", { className: "muted invite-hint", children: hint }) : null, typeof inviteCount === 'number' ? (_jsxs("p", { className: "invite-count-note", children: ["Your invites: ", _jsx("strong", { children: inviteCount }), " guild member", inviteCount === 1 ? '' : 's', " joined via your link."] })) : null, _jsxs("div", { className: "invite-layout", children: [_jsx(InviteQr, { url: shareUrl, label: "Scan to join", size: 148, fileName: `invite-${orgCode || 'org'}.png` }), _jsxs("div", { className: "invite-link-block", children: [_jsx("label", { htmlFor: "invite-link", children: "Invite link" }), _jsxs("div", { className: "invite-link-row", children: [_jsx("input", { id: "invite-link", readOnly: true, value: shareUrl, onFocus: (e) => e.currentTarget.select() }), _jsx("button", { type: "button", className: "btn btn-primary invite-copy-btn", onClick: () => void onCopy(), children: copied ? 'Copied' : 'Copy' })] })] })] })] }));
}
