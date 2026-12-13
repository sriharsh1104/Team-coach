import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * Placeholder rows while a list loads from the API.
 * Same footprint as real `.list-row` / announcement rows so content does not jump.
 */
export function ListSkeleton({ rows = 6, variant = 'row', }) {
    return (_jsx("div", { className: `skeleton-list skeleton-list--${variant}`, role: "status", "aria-busy": "true", "aria-label": "Loading", children: Array.from({ length: rows }, (_, i) => variant === 'feed' ? (_jsxs("div", { className: "skeleton-feed", "aria-hidden": "true", children: [_jsx("div", { className: "skeleton-feed-title" }), _jsx("div", { className: "skeleton-feed-line" }), _jsx("div", { className: "skeleton-feed-line skeleton-feed-line--short" })] }, i)) : (_jsxs("div", { className: "skeleton-person", "aria-hidden": "true", children: [_jsx("span", { className: "skeleton-avatar" }), _jsxs("span", { className: "skeleton-copy", children: [_jsx("span", { className: "skeleton-line skeleton-line--title" }), _jsx("span", { className: "skeleton-line skeleton-line--sub" })] })] }, i))) }));
}
