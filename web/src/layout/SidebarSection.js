import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useRef, useState } from 'react';
/**
 * Collapsible sidebar block — same idea as mobile SideDrawer sections.
 * Built with native `<details>` so keyboard / AT get a real disclosure.
 * Manual collapse while on a section route is respected (not forced open).
 */
export function SidebarSection({ id, label, collapsedByDefault = true, pathActive = false, split = false, children, }) {
    const [open, setOpen] = useState(() => !collapsedByDefault || pathActive);
    /** User closed it while still on a route in this section — don't auto-reopen. */
    const userCollapsedRef = useRef(false);
    const wasPathActive = useRef(pathActive);
    useEffect(() => {
        if (pathActive && !wasPathActive.current) {
            // Navigated into this section — expand unless they just collapsed it.
            if (!userCollapsedRef.current)
                setOpen(true);
        }
        if (!pathActive) {
            userCollapsedRef.current = false;
        }
        wasPathActive.current = pathActive;
    }, [pathActive]);
    return (_jsxs("details", { className: `sidebar-section${split ? ' is-split' : ''}`, open: open, onToggle: (e) => {
            const next = e.currentTarget.open;
            setOpen(next);
            if (!next && pathActive)
                userCollapsedRef.current = true;
            if (next)
                userCollapsedRef.current = false;
        }, children: [_jsxs("summary", { className: "sidebar-section-summary", "data-section": id, "aria-label": `${label} section`, children: [_jsx("span", { children: label }), _jsx("span", { className: "sidebar-section-chevron", "aria-hidden": "true", children: "\u25BE" })] }), _jsx("div", { className: "sidebar-section-body", children: children })] }));
}
/** True when `pathname` matches any of the section's destinations. */
export function pathMatchesSection(pathname, search, items) {
    return items.some((item) => {
        const [path, query] = item.to.split('?');
        if (query) {
            return pathname === path && search.includes(query);
        }
        if (item.end) {
            return pathname === path;
        }
        return pathname === path || pathname.startsWith(`${path}/`);
    });
}
