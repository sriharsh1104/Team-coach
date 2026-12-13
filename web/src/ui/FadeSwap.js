import { jsx as _jsx } from "react/jsx-runtime";
/**
 * Remounts children whenever `contentKey` changes so the enter animation
 * plays — used for tab panels so switching sections feels smooth.
 */
export function FadeSwap({ contentKey, children, className, }) {
    return (_jsx("div", { className: `fade-swap${className ? ` ${className}` : ''}`, children: children }, contentKey));
}
