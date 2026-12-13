import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { Link } from 'react-router-dom';
/**
 * Shell for a single public legal page. Intentionally no tabs / footer links
 * to sibling legal docs — Privacy, Terms, and Delete Account each open alone
 * so one page cannot jump into another.
 */
export function LegalDocLayout({ title, updated, children }) {
    return (_jsxs("div", { className: "landing legal-landing", children: [_jsx("div", { className: "brand-watermark", "aria-hidden": "true", children: _jsx("img", { src: "/sacred-logo-512.png", alt: "" }) }), _jsxs("header", { className: "landing-nav legal-topnav", children: [_jsxs(Link, { to: "/", className: "legal-brand", children: ["Sacred ", _jsx("span", { children: "Esports" })] }), _jsx(Link, { to: "/", className: "legal-home-link", children: "Back to Home" })] }), _jsx("main", { className: "legal-main", children: _jsxs("article", { className: "legal-doc", children: [_jsx("div", { className: "legal-doc-glow", "aria-hidden": "true" }), _jsx("p", { className: "landing-eyebrow", children: "Sacred Team Coach" }), _jsx("h1", { className: "legal-title", children: title }), _jsxs("p", { className: "legal-updated", children: ["Last updated: ", updated] }), _jsx("div", { className: "legal-body", children: children }), _jsx("nav", { className: "legal-nav", "aria-label": "Leave this page", children: _jsx(Link, { to: "/", children: "Back to Home" }) })] }) })] }));
}
