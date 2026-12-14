import { Link } from 'react-router-dom';

const WEBSITE_URL = 'https://www.sacredesports.com/';
const SUPPORT_EMAIL = 'sacredesportsss@gmail.com';

export function AboutPage() {
  const year = new Date().getFullYear();

  return (
    <>
      <div className="topbar">
        <div>
          <h1>About</h1>
          <p>Version, publisher, and legal</p>
        </div>
      </div>
      <div className="content settings-page">
        <p className="auth-footer" style={{ marginTop: 0 }}>
          <Link to="/settings">← Settings</Link>
        </p>

        <div className="settings-about-hero">
          <img
            src="/sacred-logo-transparent.png"
            alt="Sacred Esports"
            className="settings-about-logo"
          />
          <h2 className="settings-about-name">Sacred Team Coach</h2>
          <p className="muted">
            Team chat, voice, scrims & habits for esports squads
          </p>
          <p className="settings-about-version">Version 1.0.0</p>
          <p className="muted">Published by Sacred Esports</p>
        </div>

        <p className="settings-section-label">Links</p>
        <div className="settings-group">
          <a
            className="settings-row"
            href={WEBSITE_URL}
            target="_blank"
            rel="noreferrer"
          >
            <div className="settings-row-body">
              <span className="settings-row-label">Website</span>
              <span className="settings-row-sub">www.sacredesports.com</span>
            </div>
            <span className="settings-row-chevron" aria-hidden>
              ›
            </span>
          </a>
          <a
            className="settings-row last"
            href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('Sacred Team Coach support')}`}
          >
            <div className="settings-row-body">
              <span className="settings-row-label">Support Email</span>
              <span className="settings-row-sub">{SUPPORT_EMAIL}</span>
            </div>
            <span className="settings-row-chevron" aria-hidden>
              ›
            </span>
          </a>
        </div>

        <p className="settings-section-label">Legal</p>
        <div className="settings-group">
          <Link className="settings-row" to="/privacy">
            <div className="settings-row-body">
              <span className="settings-row-label">Privacy Policy</span>
            </div>
            <span className="settings-row-chevron" aria-hidden>
              ›
            </span>
          </Link>
          <Link className="settings-row last" to="/terms">
            <div className="settings-row-body">
              <span className="settings-row-label">Terms of Service</span>
            </div>
            <span className="settings-row-chevron" aria-hidden>
              ›
            </span>
          </Link>
        </div>

        <p className="settings-copyright">
          © {year} Sacred Esports. All rights reserved.
        </p>
      </div>
    </>
  );
}
