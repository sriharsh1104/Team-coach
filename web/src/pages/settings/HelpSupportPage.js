import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useState } from 'react';
import { Link } from 'react-router-dom';
const FAQS = [
    {
        q: 'What Is Sacred Team Coach?',
        a: 'Sacred Team Coach is an esports team platform — chat, voice, scrims, stats, roster, guild community, and live tools in one place for your org.',
    },
    {
        q: 'How Do I Complete My Profile?',
        a: 'Open Settings → Edit Profile. Fill your name, then Free Fire IGN and UID on the Game tab. Other games (BGMI, Mobile Legends, LoL) are optional.',
    },
    {
        q: 'Who Can See My Phone And Social Links?',
        a: 'Only what you allow. Go to Account Settings → Privacy and toggle Phone, WhatsApp, Instagram, Discord, YouTube, Kick, plus each game’s IGN and UID.',
    },
    {
        q: 'How Do Team Voice Channels Work?',
        a: 'Open Team Chat or Guild Chat and join voice from the header. Mic and camera need browser permission — manage them under Settings → Permissions.',
    },
    {
        q: 'Why Is A Permission Button Not Working?',
        a: 'If you denied a permission earlier, the browser may hide the dialog. Use Settings → Permissions → Allow, or reset site permissions in your browser settings.',
    },
    {
        q: 'How Do I Change Theme Or Date Format?',
        a: 'Settings → Theme picks Automatic / Black / White / Lavender. Settings → Date & Time Format controls how dates and times appear for you.',
    },
    {
        q: 'What Is The Difference Between Deactivate And Delete?',
        a: 'Deactivate pauses your account; signing in again reactivates it. Delete permanently removes your account and cannot be undone. Both live under Account Settings → Delete Or Deactivate.',
    },
    {
        q: 'I Own A Team — Can I Delete My Account?',
        a: 'Not while you are still the org owner. Transfer ownership or delete the team first, then delete your account from Account Settings → Delete Or Deactivate.',
    },
    {
        q: 'How Do Scrims And Stats Work?',
        a: 'Coaches schedule scrims/tournaments from the Scrims section. Stats can match Free Fire scoreboard uploads to teammates by their Free Fire IGN.',
    },
    {
        q: 'Still Need Help?',
        a: 'Ask your team owner or coach first — most roster and guild issues are org-side. For account lockouts after deactivation, just sign in again to reactivate.',
    },
];
export function HelpSupportPage() {
    const [openIndex, setOpenIndex] = useState(0);
    return (_jsxs(_Fragment, { children: [_jsx("div", { className: "topbar", children: _jsxs("div", { children: [_jsx("h1", { children: "Help & Support" }), _jsx("p", { children: "Common questions about Sacred Team Coach" })] }) }), _jsxs("div", { className: "content settings-page", children: [_jsx("p", { className: "auth-footer", style: { marginTop: 0 }, children: _jsx(Link, { to: "/settings", children: "\u2190 Settings" }) }), _jsx("div", { className: "settings-group settings-faq", children: FAQS.map((item, index) => {
                            const open = openIndex === index;
                            return (_jsxs("div", { className: `settings-faq-item${open ? ' open' : ''}${index === FAQS.length - 1 ? ' last' : ''}`, children: [_jsxs("button", { type: "button", className: "settings-faq-q", "aria-expanded": open, onClick: () => setOpenIndex(open ? null : index), children: [_jsx("span", { children: item.q }), _jsx("span", { "aria-hidden": true, children: open ? '−' : '+' })] }), open ? _jsx("p", { className: "settings-faq-a", children: item.a }) : null] }, item.q));
                        }) })] })] }));
}
