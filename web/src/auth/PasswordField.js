import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useState } from 'react';
function EyeIcon({ off }) {
    return (_jsxs("svg", { width: "20", height: "20", viewBox: "0 0 24 24", fill: "none", "aria-hidden": "true", children: [_jsx("path", { d: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z", stroke: "currentColor", strokeWidth: "1.8", strokeLinejoin: "round" }), _jsx("circle", { cx: "12", cy: "12", r: "3", stroke: "currentColor", strokeWidth: "1.8" }), off ? (_jsx("path", { d: "M4 19 20 5", stroke: "currentColor", strokeWidth: "1.8", strokeLinecap: "round" })) : null] }));
}
export function PasswordField({ id, label, value, onChange, autoComplete, required, minLength, }) {
    const [visible, setVisible] = useState(false);
    return (_jsxs("div", { className: "field", children: [_jsx("label", { htmlFor: id, children: label }), _jsxs("div", { className: "password-field", children: [_jsx("input", { id: id, type: visible ? 'text' : 'password', autoComplete: autoComplete, value: value, minLength: minLength, required: required, onChange: (e) => onChange(e.target.value) }), _jsx("button", { type: "button", className: "password-toggle", "aria-label": visible ? 'Hide password' : 'Show password', "aria-pressed": visible, onClick: () => setVisible((open) => !open), children: _jsx(EyeIcon, { off: visible }) })] })] }));
}
