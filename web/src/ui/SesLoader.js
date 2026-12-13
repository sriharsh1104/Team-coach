import { jsx as _jsx } from "react/jsx-runtime";
export function SesLoader({ label, fullscreen = false }) {
    return (_jsx("div", { className: `ses-loader${fullscreen ? ' ses-loader-fullscreen' : ''}`, role: "status", "aria-live": "polite", "aria-label": label, children: _jsx("img", { src: "/sacred-logo-512.png", alt: "" }) }));
}
