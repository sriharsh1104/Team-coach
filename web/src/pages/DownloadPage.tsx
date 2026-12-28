import { Link } from 'react-router-dom';
import {
  ANDROID_APK_URL,
  DESKTOP_LINUX_APPIMAGE_URL,
  DESKTOP_LINUX_DEB_URL,
  DESKTOP_WINDOWS_URL,
  LINUX_APPIMAGE_INSTALL_CMD,
  LINUX_APPIMAGE_UNINSTALL_CMD,
  LINUX_APPIMAGE_UPDATE_CMD,
  LINUX_DEB_INSTALL_CMD,
  LINUX_DEB_UNINSTALL_CMD,
  LINUX_DEB_UPDATE_CMD,
  WINDOWS_INSTALL_CMD,
  WINDOWS_UNINSTALL_CMD,
  WINDOWS_UPDATE_CMD,
} from '../lib/desktopDownloads';
import { CopySnippet, useCopySnippetListener } from '../ui/CopySnippet';

export function DownloadPage() {
  useCopySnippetListener();

  return (
    <div className="landing legal-landing download-landing">
      <div className="brand-watermark" aria-hidden="true">
        <img src="/sacred-logo-512.png" alt="" />
      </div>

      <header className="landing-nav legal-topnav">
        <Link to="/" className="legal-brand">
          Sacred <span>Esports</span>
        </Link>
        <Link to="/" className="legal-home-link">
          Back to Home
        </Link>
      </header>

      <main className="legal-main">
        <article className="legal-doc download-doc">
          <div className="legal-doc-glow" aria-hidden="true" />
          <p className="landing-eyebrow">Desktop &amp; Android</p>
          <h1 className="legal-title" id="download" tabIndex={-1}>
            Install Sacred Esports
          </h1>
          <p className="download-lead">
            Download the installer, or paste a command for your system. Install,
            update, and uninstall all use the same latest GitHub release. A push
            that changes the desktop app republishes those files automatically.
          </p>

          <nav className="download-jump" aria-label="Install sections">
            <a href="#linux-deb">Linux</a>
            <a href="#windows">Windows</a>
            <a href="#android">Android</a>
          </nav>

          <div className="download-link-row">
            <a className="landing-cta" href={DESKTOP_LINUX_DEB_URL} rel="noreferrer">
              Download Linux (.deb)
            </a>
            <a
              className="landing-cta"
              href={DESKTOP_WINDOWS_URL}
              rel="noreferrer"
            >
              Download Windows (.exe)
            </a>
            <a
              className="landing-cta-ghost"
              href={DESKTOP_LINUX_APPIMAGE_URL}
              rel="noreferrer"
            >
              Linux AppImage
            </a>
            <a className="landing-cta-ghost" href={ANDROID_APK_URL} rel="noreferrer">
              Android APK
            </a>
          </div>

          <section className="download-section" aria-labelledby="linux-deb">
            <h2 id="linux-deb">Linux — Ubuntu / Debian</h2>
            <p>
              Open Terminal and paste a command. Install and update ask for
              your password because <code>apt</code> changes system packages.
            </p>
            <p className="download-direct">
              Direct file:{' '}
              <a href={DESKTOP_LINUX_DEB_URL} rel="noreferrer">
                sacred-esports-linux-x64.deb
              </a>
            </p>
            <h3>Install</h3>
            <ol>
              <li>Open Terminal.</li>
              <li>Paste the install command and press Enter.</li>
              <li>
                Launch <strong>Sacred Esports</strong> from the app menu, or run{' '}
                <code>sacred-esports</code>.
              </li>
            </ol>
            <CopySnippet
              label="Linux .deb install command"
              code={LINUX_DEB_INSTALL_CMD}
            />
            <h3>Update</h3>
            <p>
              Already installed and a new desktop build is out? Paste this.
              It closes the app, downloads the latest <code>.deb</code>, and
              reinstalls it.
            </p>
            <CopySnippet
              label="Linux .deb update command"
              code={LINUX_DEB_UPDATE_CMD}
            />
            <h3>Uninstall</h3>
            <CopySnippet
              label="Linux .deb uninstall command"
              code={LINUX_DEB_UNINSTALL_CMD}
            />
          </section>

          <section className="download-section" aria-labelledby="linux-appimage">
            <h2 id="linux-appimage">Linux — Any Distro (AppImage)</h2>
            <p>
              Use this on Fedora, Arch, or any Linux that is not Ubuntu/Debian.
              No <code>sudo</code> needed.
            </p>
            <p className="download-direct">
              Direct file:{' '}
              <a href={DESKTOP_LINUX_APPIMAGE_URL} rel="noreferrer">
                sacred-esports-linux-x64.AppImage
              </a>
            </p>
            <h3>Install</h3>
            <CopySnippet
              label="Linux AppImage install command"
              code={LINUX_APPIMAGE_INSTALL_CMD}
            />
            <h3>Update</h3>
            <CopySnippet
              label="Linux AppImage update command"
              code={LINUX_APPIMAGE_UPDATE_CMD}
            />
            <h3>Uninstall</h3>
            <CopySnippet
              label="Linux AppImage uninstall command"
              code={LINUX_APPIMAGE_UNINSTALL_CMD}
            />
          </section>

          <section className="download-section" aria-labelledby="windows">
            <h2 id="windows">Windows 10 / 11</h2>
            <p>
              Open <strong>PowerShell</strong> (Start menu → type PowerShell)
              and paste a command.
            </p>
            <p className="download-direct">
              Direct file:{' '}
              <a href={DESKTOP_WINDOWS_URL} rel="noreferrer">
                sacred-esports-windows-x64-setup.exe
              </a>
            </p>
            <h3>Install</h3>
            <ol>
              <li>Open PowerShell.</li>
              <li>Paste the install command and press Enter.</li>
              <li>Finish the installer, then open Sacred Esports from Start.</li>
            </ol>
            <CopySnippet
              label="Windows PowerShell install command"
              code={WINDOWS_INSTALL_CMD}
            />
            <h3>Update</h3>
            <p>
              Already installed? Paste this. It closes the app, downloads the
              latest setup, and installs it quietly.
            </p>
            <CopySnippet
              label="Windows PowerShell update command"
              code={WINDOWS_UPDATE_CMD}
            />
            <h3>Uninstall</h3>
            <CopySnippet
              label="Windows PowerShell uninstall command"
              code={WINDOWS_UNINSTALL_CMD}
            />
          </section>

          <section className="download-section" aria-labelledby="android">
            <h2 id="android">Android</h2>
            <p>
              Download the APK on the phone, allow install from this source if
              Android asks, then open the file. After that, the app offers new
              versions automatically when a mobile build is pushed.
            </p>
            <p className="download-direct">
              Direct file:{' '}
              <a href={ANDROID_APK_URL} rel="noreferrer">
                SacredTeamCoach.apk
              </a>
            </p>
          </section>

          <nav className="legal-nav" aria-label="Leave this page">
            <Link to="/">Back to Home</Link>
          </nav>
        </article>
      </main>
    </div>
  );
}
