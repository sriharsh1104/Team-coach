import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useId, useRef } from 'react';
/**
 * The one overlay for the web app.
 * Native modal dialog: focus trap, Esc, light-dismiss, same chrome everywhere.
 */
export function AppDialog({ open, onClose, title, wide = false, children, }) {
    const ref = useRef(null);
    const titleId = useId();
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
        if (!dialog)
            return;
        if ('closedBy' in HTMLDialogElement.prototype)
            return;
        const onClick = (event) => {
            if (event.target !== dialog)
                return;
            const rect = dialog.getBoundingClientRect();
            const inBox = rect.top <= event.clientY &&
                event.clientY <= rect.top + rect.height &&
                rect.left <= event.clientX &&
                event.clientX <= rect.left + rect.width;
            if (!inBox)
                dialog.close();
        };
        dialog.addEventListener('click', onClick);
        return () => dialog.removeEventListener('click', onClick);
    }, []);
    return (_jsxs("dialog", { ref: ref, className: `app-dialog${wide ? ' app-dialog--wide' : ''}`, closedby: "any", "aria-labelledby": titleId, onClose: onClose, children: [_jsxs("header", { className: "app-dialog-head", children: [_jsx("h2", { id: titleId, children: title }), _jsx("button", { type: "button", className: "app-dialog-close", "aria-label": "Close", onClick: onClose, children: "\u00D7" })] }), _jsx("div", { className: "app-dialog-body", children: children })] }));
}
