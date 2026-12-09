import { useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { useCanManageMatchData } from '../hooks/useCanManageMatchData';
import { STAT_MODES, StatMode } from '../api/types';
import { GrindPanel } from './stats/GrindPanel';
import { SchedulePanel } from './stats/SchedulePanel';

function isGrind(mode: string) {
  return mode === 'BR' || mode === 'CS';
}

export function StatsPage() {
  const { org } = useAuth();
  const isReviewer = org?.role === 'COACH' || org?.isOwner === true;
  const canManageMatchData = useCanManageMatchData();
  const [mode, setMode] = useState<StatMode>('BR');

  const hint = isGrind(mode)
    ? canManageMatchData
      ? `${mode} grind — upload Free Fire scoreboards. Gemini Flash OCR matches teammates for the leaderboard.`
      : `${mode} grind leaderboard — visible to everyone. Only the IGL (or coach/owner) can upload scoreboards.`
    : canManageMatchData
      ? mode === 'SCRIM'
        ? 'Schedule scrims, then upload each match result for OCR.'
        : 'Schedule tournament rounds, then upload results for OCR.'
      : `${mode === 'SCRIM' ? 'Scrim' : 'Tournament'} schedule — visible to everyone. Only the IGL (or coach/owner) can add entries or upload results.`;

  return (
    <>
      <div className="topbar">
        <div>
          <h1>Stats & Schedule</h1>
          <p>{hint}</p>
        </div>
      </div>

      <div className="content stats-page">
        <nav className="stats-mode-track" aria-label="Stats mode" role="tablist">
          {STAT_MODES.map((item) => {
            const active = mode === item.mode;
            return (
              <button
                key={item.mode}
                type="button"
                role="tab"
                aria-selected={active}
                className={`stats-mode-chip${active ? ' active' : ''}`}
                onClick={() => setMode(item.mode)}
                aria-pressed={active}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {isGrind(mode) ? (
          <GrindPanel
            key={mode}
            mode={mode as Extract<StatMode, 'BR' | 'CS'>}
            isReviewer={isReviewer}
            canUpload={canManageMatchData}
          />
        ) : (
          <SchedulePanel
            key={mode}
            eventType={mode === 'TOURNAMENT' ? 'TOURNAMENT' : 'SCRIM'}
            canManage={canManageMatchData}
          />
        )}
      </div>
    </>
  );
}
