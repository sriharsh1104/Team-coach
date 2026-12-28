import { Link } from 'react-router-dom';
import {
  ANDROID_APK_URL,
  DESKTOP_LINUX_DEB_URL,
  DESKTOP_WINDOWS_URL,
} from '../../lib/desktopDownloads';
import { isDesktopApp } from '../../lib/platform';
import { GuildLoginTab } from './GuildLoginTab';

function DownloadCta({ label, href }: { label: string; href: string }) {
  if (!href) {
    return (
      <button type="button" className="landing-cta" disabled>
        {label}
        <span className="landing-cta-soon">Coming soon</span>
      </button>
    );
  }
  return (
    <a className="landing-cta" href={href} rel="noreferrer">
      {label}
    </a>
  );
}

export function HomeHeroTab() {
  // Inside the installed desktop app the desktop installers are pointless;
  // only the Android CTA stays.
  const inDesktop = isDesktopApp();
  return (
    <section className="landing-home-split">
      <div className="landing-hero">
        <div className="landing-hero-glow" aria-hidden="true" />
        <p className="landing-eyebrow">Competitive Organisation</p>
        <h1 className="landing-title">Sacred Esports</h1>
        <p className="landing-lead">
          Improve every match. Perform as one. Download the team app, join
          tournaments, or reach the org for tryouts and partnerships.
        </p>
        <div className="landing-cta-row">
          {!inDesktop && (
            <>
              <DownloadCta
                label="Download for Linux (.deb)"
                href={DESKTOP_LINUX_DEB_URL}
              />
              <DownloadCta
                label="Download for Windows (.exe)"
                href={DESKTOP_WINDOWS_URL}
              />
            </>
          )}
          <DownloadCta label="Download Android APK" href={ANDROID_APK_URL} />
          {!inDesktop && (
            <Link className="landing-cta-ghost" to="/download">
              Install with command
            </Link>
          )}
        </div>
      </div>
      <aside className="landing-home-auth" aria-label="Sign in">
        <GuildLoginTab />
      </aside>
    </section>
  );
}
