import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { FINAL_PRINCIPLE_LINES, GAMEPLAY_RULES, MINDSET_RULES, OFFICIAL_FF_RULES, } from './home/ruleBookData';
import { BookStage, useBookTabs } from '../ui/BookTabs';
const TABS = [
    { id: 'mindset', label: 'Mindset' },
    { id: 'gameplay', label: 'Gameplay' },
    { id: 'principle', label: 'Principle' },
    { id: 'official', label: 'FF Official' },
];
const TAB_IDS = TABS.map((t) => t.id);
function SectionHeader({ eyebrow, title, countLabel, }) {
    return (_jsxs("div", { className: "rule-section-head", children: [_jsxs("div", { children: [_jsx("p", { className: "rule-eyebrow", children: eyebrow }), _jsx("h2", { className: "rule-section-title", children: title })] }), _jsx("span", { className: "rule-count-pill", children: countLabel })] }));
}
function RuleList({ rules }) {
    return (_jsx("div", { className: "rules", children: rules.map((rule) => (_jsxs("div", { className: "rule", children: [_jsxs("div", { className: "rule-header", children: [_jsx("span", { className: "rule-num", children: rule.number }), _jsx("h3", { children: rule.title })] }), _jsx("p", { children: rule.body }), rule.bullets?.length ? (_jsx("ul", { className: "rule-bullets", children: rule.bullets.map((item) => (_jsx("li", { children: item }, item))) })) : null, rule.note ? _jsxs("p", { className: "rule-note", children: ["Note: ", rule.note] }) : null] }, rule.number))) }));
}
function renderSection(tab) {
    if (tab === 'mindset') {
        return (_jsxs("div", { children: [_jsx(SectionHeader, { eyebrow: "Part 1", title: "Mindset & Discipline", countLabel: `${MINDSET_RULES.length} rules` }), _jsx(RuleList, { rules: MINDSET_RULES })] }));
    }
    if (tab === 'gameplay') {
        return (_jsxs("div", { children: [_jsx(SectionHeader, { eyebrow: "Part 2", title: "Gameplay & Practice", countLabel: `${GAMEPLAY_RULES.length} rules` }), _jsx(RuleList, { rules: GAMEPLAY_RULES })] }));
    }
    if (tab === 'principle') {
        return (_jsxs("div", { children: [_jsx(SectionHeader, { eyebrow: "Closing", title: "Final Team Principle", countLabel: "1 focus" }), _jsx("div", { className: "principle-card", children: FINAL_PRINCIPLE_LINES.map((line) => (_jsx("div", { className: "principle-row", children: line }, line))) })] }));
    }
    return (_jsxs("div", { children: [_jsx(SectionHeader, { eyebrow: "Garena FFWS", title: "Free Fire Esports Official Rules", countLabel: `${OFFICIAL_FF_RULES.length} points` }), _jsx("p", { className: "rulebook-source muted", children: "Condensed from Garena Free Fire World Series competition rulebooks (FFWS Africa 2026 Fall / MENA 2026 Spring). Always follow the live event PDF for that tournament." }), _jsx(RuleList, { rules: OFFICIAL_FF_RULES })] }));
}
export function RuleBookPage() {
    const { tab, openTab, turn } = useBookTabs(TAB_IDS, 'mindset');
    return (_jsxs(_Fragment, { children: [_jsx("div", { className: "topbar", children: _jsxs("div", { children: [_jsx("h1", { children: "Rule Book" }), _jsx("p", { children: "Rules every competitive player must follow" })] }) }), _jsxs("div", { className: "content rulebook-page", children: [_jsx("nav", { className: "pill-switch rulebook-pill", "aria-label": "Rule book sections", role: "tablist", children: TABS.map((t) => (_jsx("button", { type: "button", role: "tab", "aria-selected": tab === t.id, className: `pill-switch-btn${tab === t.id ? ' active' : ''}`, onClick: () => openTab(t.id), children: t.label }, t.id))) }), _jsx(BookStage, { tab: tab, turn: turn, className: "rulebook-stage", children: (active) => renderSection(active) })] })] }));
}
