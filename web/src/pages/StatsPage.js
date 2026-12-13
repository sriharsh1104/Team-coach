import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { useCanManageMatchData } from '../hooks/useCanManageMatchData';
import { GrindPanel } from './stats/GrindPanel';
import { SchedulePanel } from './stats/SchedulePanel';
export function StatsPage() {
    const { org } = useAuth();
    const isReviewer = org?.role === 'COACH' || org?.isOwner === true;
    const canManageMatchData = useCanManageMatchData();
    const [section, setSection] = useState('records');
    const [recordMode, setRecordMode] = useState('BR');
    const hint = section === 'records'
        ? canManageMatchData
            ? `${recordMode} records — upload scoreboard screenshots. These stats stay separate from scrim and tournament results.`
            : `${recordMode} record leaderboard. Only the IGL (or coach/owner) can upload scoreboards.`
        : canManageMatchData
            ? 'Add a schedule and pick Scrim or Tournament. When the result is in, upload the scoreboard on that entry.'
            : 'Scrim and tournament schedule. Only the IGL (or coach/owner) can add entries or upload results.';
    return (_jsxs(_Fragment, { children: [_jsx("div", { className: "topbar", children: _jsxs("div", { children: [_jsx("h1", { children: "Stats & Schedule" }), _jsx("p", { children: hint })] }) }), _jsxs("div", { className: "content stats-page", children: [_jsx("nav", { className: "stats-mode-track", "aria-label": "Stats section", role: "tablist", children: [
                            ['records', 'BR / CS records'],
                            ['schedule', 'Schedule'],
                        ].map(([id, label]) => (_jsx("button", { type: "button", role: "tab", "aria-selected": section === id, className: `stats-mode-chip${section === id ? ' active' : ''}`, onClick: () => setSection(id), children: label }, id))) }), section === 'records' ? (_jsxs(_Fragment, { children: [_jsx("nav", { className: "stats-mode-track", "aria-label": "Record type", role: "tablist", children: [
                                    ['BR', 'BR'],
                                    ['CS', 'CS'],
                                ].map(([id, label]) => (_jsx("button", { type: "button", role: "tab", "aria-selected": recordMode === id, className: `stats-mode-chip${recordMode === id ? ' active' : ''}`, onClick: () => setRecordMode(id), children: label }, id))) }), _jsx(GrindPanel, { mode: recordMode, isReviewer: isReviewer, canUpload: canManageMatchData }, recordMode)] })) : (_jsx(SchedulePanel, { canManage: canManageMatchData }))] })] }));
}
