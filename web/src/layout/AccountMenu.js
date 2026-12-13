import { jsx as _jsx } from "react/jsx-runtime";
import { useNavigate } from 'react-router-dom';
/** Gear opens the Settings hub — same path as mobile header settings. */
export function AccountMenu() {
    const navigate = useNavigate();
    return (_jsx("div", { className: "account-menu", children: _jsx("button", { type: "button", className: "account-menu-btn", "aria-label": "Settings", onClick: () => navigate('/settings'), children: "\u2699" }) }));
}
