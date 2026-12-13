import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useRef, useState } from 'react';
const TURN_MS = 560;
/** Hook form so parents can trigger book turns from Continue buttons. */
export function useBookTabs(tabs, initial) {
    const [tab, setTab] = useState(initial);
    const [turn, setTurn] = useState(null);
    const timer = useRef(null);
    useEffect(() => {
        return () => {
            if (timer.current)
                window.clearTimeout(timer.current);
        };
    }, []);
    function openTab(next) {
        if (next === tab)
            return;
        const from = tabs.indexOf(tab);
        const to = tabs.indexOf(next);
        if (from < 0 || to < 0) {
            setTab(next);
            return;
        }
        const dir = to > from ? 'next' : 'prev';
        setTurn({ id: tab, dir });
        setTab(next);
        if (timer.current)
            window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => setTurn(null), TURN_MS);
    }
    return { tab, openTab, turn };
}
export function BookStage({ tab, turn, className, children, }) {
    return (_jsxs("div", { className: `book-stage${className ? ` ${className}` : ''}`, children: [turn ? (_jsx("div", { className: `book-page is-leaving leave-${turn.dir}`, children: children(turn.id) }, `leave-${turn.id}`)) : null, _jsx("div", { className: `book-page${turn ? ` enter-${turn.dir}` : ''}`, children: children(tab) }, `page-${tab}`)] }));
}
