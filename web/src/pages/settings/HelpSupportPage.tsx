import { useState } from 'react';
import { Link } from 'react-router-dom';

type FaqItem = { q: string; a: string };

const FAQS: FaqItem[] = [
  {
    q: 'What Is Sacred Team Coach?',
    a: 'Sacred Team Coach is an esports team platform — chat, voice, scrims, stats, roster, guild community, and live tools in one place for your org.',
  },
  {
    q: 'How Do I Complete My Profile?',
    a: 'Open Settings → Edit Profile. Fill your name, then Free Fire IGN and UID on the Game tab. Other games (BGMI, Mobile Legends, LoL) are optional.',
  },
  {
    q: 'Who Can See My Phone And Social Links?',
    a: 'Only what you allow. Go to Account Settings → Privacy and toggle Phone, WhatsApp, Instagram, Discord, YouTube, Kick, plus each game’s IGN and UID.',
  },
  {
    q: 'How Do Team Voice Channels Work?',
    a: 'Open Team Chat or Guild Chat and join voice from the header. Mic and camera need browser permission — manage them under Settings → Permissions.',
  },
  {
    q: 'Why Is A Permission Button Not Working?',
    a: 'If you denied a permission earlier, the browser may hide the dialog. Use Settings → Permissions → Allow, or reset site permissions in your browser settings.',
  },
  {
    q: 'How Do I Change Theme Or Date Format?',
    a: 'Settings → Theme picks Automatic / Black / White / Lavender. Settings → Date & Time Format controls how dates and times appear for you.',
  },
  {
    q: 'What Is The Difference Between Deactivate And Delete?',
    a: 'Deactivate pauses your account; signing in again reactivates it. Delete permanently removes your account and cannot be undone. Both live under Account Settings → Delete Or Deactivate.',
  },
  {
    q: 'I Own A Team — Can I Delete My Account?',
    a: 'Not while you are still the org owner. Transfer ownership or delete the team first, then delete your account from Account Settings → Delete Or Deactivate.',
  },
  {
    q: 'How Do Scrims And Stats Work?',
    a: 'Coaches schedule scrims/tournaments from the Scrims section. Stats can match Free Fire scoreboard uploads to teammates by their Free Fire IGN.',
  },
  {
    q: 'Still Need Help?',
    a: 'Ask your team owner or coach first — most roster and guild issues are org-side. For account lockouts after deactivation, just sign in again to reactivate.',
  },
];

export function HelpSupportPage() {
  const [openIndex, setOpenIndex] = useState<number | null>(0);

  return (
    <>
      <div className="topbar">
        <div>
          <h1>Help & Support</h1>
          <p>Common questions about Sacred Team Coach</p>
        </div>
      </div>
      <div className="content settings-page">
        <p className="auth-footer" style={{ marginTop: 0 }}>
          <Link to="/settings">← Settings</Link>
        </p>
        <div className="settings-group settings-faq">
          {FAQS.map((item, index) => {
            const open = openIndex === index;
            return (
              <div
                key={item.q}
                className={`settings-faq-item${open ? ' open' : ''}${
                  index === FAQS.length - 1 ? ' last' : ''
                }`}
              >
                <button
                  type="button"
                  className="settings-faq-q"
                  aria-expanded={open}
                  onClick={() => setOpenIndex(open ? null : index)}
                >
                  <span>{item.q}</span>
                  <span aria-hidden>{open ? '−' : '+'}</span>
                </button>
                {open ? <p className="settings-faq-a">{item.a}</p> : null}
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
}
