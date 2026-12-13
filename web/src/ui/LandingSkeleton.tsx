/**
 * Full-page skeleton for public landing tabs (Guild / Roster) while roster
 * data loads — same footprint as the real layout so nothing jumps.
 */

function Bone({ className = '' }: { className?: string }) {
  return <span className={`landing-bone ${className}`.trim()} aria-hidden="true" />;
}

function PersonBone() {
  return (
    <li className="guild-person landing-person-bone">
      <Bone className="landing-bone-avatar" />
      <span className="guild-person-main">
        <Bone className="landing-bone-line landing-bone-line--name" />
        <Bone className="landing-bone-line landing-bone-line--sub" />
      </span>
      <Bone className="landing-bone-pill" />
    </li>
  );
}

/** Guild tab: profile + roster list + achievements rail. */
export function GuildPageSkeleton() {
  return (
    <section
      className="landing-section landing-tab-panel guild-section"
      aria-busy="true"
    >
      <p className="sr-only" role="status">
        Loading guild
      </p>
      <div className="guild-layout landing-skeleton" inert aria-hidden="true">
        <div className="guild-main-col">
          <article className="guild-profile">
            <Bone className="landing-bone-logo" />
            <div className="guild-profile-body">
              <Bone className="landing-bone-line landing-bone-line--kicker" />
              <Bone className="landing-bone-line landing-bone-line--title" />
              <Bone className="landing-bone-line landing-bone-line--id" />
              <Bone className="landing-bone-line landing-bone-line--kicker" />
              <ul className="guild-people">
                <PersonBone />
              </ul>
            </div>
          </article>

          <article className="guild-panel">
            <div className="guild-panel-head">
              <Bone className="landing-bone-line landing-bone-line--kicker" />
              <Bone className="landing-bone-line landing-bone-line--sub" />
            </div>
            <ul className="guild-people">
              {Array.from({ length: 5 }, (_, i) => (
                <PersonBone key={i} />
              ))}
            </ul>
          </article>
        </div>

        <div className="guild-side-col">
          <article className="guild-panel guild-achieve-panel">
            <div className="guild-panel-head">
              <Bone className="landing-bone-line landing-bone-line--kicker" />
              <Bone className="landing-bone-line landing-bone-line--sub" />
            </div>
            <div className="guild-achieve-blank landing-bone-block" />
          </article>
        </div>
      </div>
    </section>
  );
}

/** Roster tab: game tags + two columns of player rows. */
export function RosterPageSkeleton() {
  return (
    <section
      className="landing-section landing-tab-panel roster-section"
      aria-busy="true"
    >
      <p className="sr-only" role="status">
        Loading roster
      </p>
      <div className="landing-skeleton" inert aria-hidden="true">
        <div className="game-tags">
          <Bone className="landing-bone-tag" />
          <Bone className="landing-bone-tag" />
        </div>
        <div className="roster-columns">
          <div className="roster-column">
            <Bone className="landing-bone-line landing-bone-line--kicker" />
            <div className="roster-list">
              {Array.from({ length: 6 }, (_, i) => (
                <div key={i} className="roster-row landing-person-bone">
                  <Bone className="landing-bone-avatar" />
                  <div className="roster-row-body">
                    <Bone className="landing-bone-line landing-bone-line--name" />
                    <Bone className="landing-bone-line landing-bone-line--sub" />
                  </div>
                </div>
              ))}
            </div>
          </div>
          <aside className="roster-column roster-column--mentor">
            <Bone className="landing-bone-line landing-bone-line--kicker" />
            <div className="roster-list">
              {Array.from({ length: 2 }, (_, i) => (
                <div key={i} className="roster-row landing-person-bone">
                  <Bone className="landing-bone-avatar" />
                  <div className="roster-row-body">
                    <Bone className="landing-bone-line landing-bone-line--name" />
                    <Bone className="landing-bone-line landing-bone-line--sub" />
                  </div>
                </div>
              ))}
            </div>
          </aside>
        </div>
      </div>
    </section>
  );
}
