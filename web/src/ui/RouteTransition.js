import { jsx as _jsx } from "react/jsx-runtime";
/** Stable outlet wrapper — keeps the shell mounted; only page content swaps. */
export function RouteTransition({ children, className, }) {
    return (_jsx("div", { className: `route-fade${className ? ` ${className}` : ''}`, children: children }));
}
