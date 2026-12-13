import { useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { useCanManageMatchData } from '../hooks/useCanManageMatchData';
import { StatMode } from '../api/types';
import { GrindPanel } from './stats/GrindPanel';
import { SchedulePanel } from './stats/SchedulePanel';

type Section = 'records' | 'schedule';
type RecordMode = Extract<StatMode, 'BR' | 'CS'>;

export function StatsPage() {
  const { org } = useAuth();
  const isReviewer = org?.role === 'COACH' || org?.isOwner === true;
  const canManageMatchData = useCanManageMatchData();
  const [section, setSection] = useState<Section>('records');
  const [recordMode, setRecordMode] = useState<RecordMode>('BR');

  const hint =
    section === 'records'
      ? canManageMatchData
        ? `${recordMode} records — upload scoreboard screenshots. These stats stay separate from scrim and tournament results.`
        : `${recordMode} record leaderboard. Only the IGL (or coach/owner) can upload scoreboards.`
      : canManageMatchData
        ? 'Add a schedule and pick Scrim or Tournament. When the result is in, upload the scoreboard on that entry.'
        : 'Scrim and tournament schedule. Only the IGL (or coach/owner) can add entries or upload results.';

  return (
    <>
      <div className="topbar">
        <div>
          <h1>Stats & Schedule</h1>
          <p>{hint}</p>
        </div>
      </div>

      <div className="content stats-page">
        <nav className="stats-mode-track" aria-label="Stats section" role="tablist">
          {(
            [
              ['records', 'BR / CS records'],
              ['schedule', 'Schedule'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={section === id}
              className={`stats-mode-chip${section === id ? ' active' : ''}`}
              onClick={() => setSection(id)}
            >
              {label}
            </button>
          ))}
        </nav>

        {section === 'records' ? (
          <>
            <nav className="stats-mode-track" aria-label="Record type" role="tablist">
              {(
                [
                  ['BR', 'BR'],
                  ['CS', 'CS'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={recordMode === id}
                  className={`stats-mode-chip${recordMode === id ? ' active' : ''}`}
                  onClick={() => setRecordMode(id)}
                >
                  {label}
                </button>
              ))}
            </nav>
            <GrindPanel
              key={recordMode}
              mode={recordMode}
              isReviewer={isReviewer}
              canUpload={canManageMatchData}
            />
          </>
        ) : (
          <SchedulePanel canManage={canManageMatchData} />
        )}
      </div>
    </>
  );
}
