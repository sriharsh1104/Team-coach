import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

type Props = {
  title: string;
  updated: string;
  children: ReactNode;
};

/**
 * Shell for a single public legal page. Intentionally no tabs / footer links
 * to sibling legal docs — Privacy, Terms, and Delete Account each open alone
 * so one page cannot jump into another.
 */
export function LegalDocLayout({ title, updated, children }: Props) {
  return (
    <div className="landing legal-landing">
      <div className="brand-watermark" aria-hidden="true">
        <img src="/sacred-logo-transparent.png" alt="" />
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
        <article className="legal-doc">
          <div className="legal-doc-glow" aria-hidden="true" />
          <p className="landing-eyebrow">Sacred Team Coach</p>
          <h1 className="legal-title">{title}</h1>
          <p className="legal-updated">Last updated: {updated}</p>
          <div className="legal-body">{children}</div>
          <nav className="legal-nav" aria-label="Leave this page">
            <Link to="/">Back to Home</Link>
          </nav>
        </article>
      </main>
    </div>
  );
}
