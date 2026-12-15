import { FormEvent, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import * as helpApi from '../../api/help';
import type { HelpFaq } from '../../api/help';
import { isAdminHost } from '../../admin/adminHost';

type FaqItem = { key: string; q: string; a: string; id?: string };

const BUILTIN_FAQS: FaqItem[] = [
  {
    key: 'what',
    q: 'What Is Sacred Team Coach?',
    a: 'Sacred Team Coach is an esports team platform — chat, voice, scrims, stats, roster, guild community, and live tools in one place for your org.',
  },
  {
    key: 'profile',
    q: 'How Do I Complete My Profile?',
    a: 'Open Settings → Edit Profile. Fill your name, then Free Fire IGN and UID on the Game tab. Other games (BGMI, Mobile Legends, LoL) are optional.',
  },
  {
    key: 'privacy',
    q: 'Who Can See My Phone And Social Links?',
    a: 'Only what you allow. Go to Account Settings → Privacy and toggle Phone, WhatsApp, Instagram, Discord, YouTube, Kick, plus each game’s IGN and UID.',
  },
  {
    key: 'voice',
    q: 'How Do Team Voice Channels Work?',
    a: 'Open Team Chat or Guild Chat and join voice from the header. Mic and camera need browser permission — manage them under Settings → Permissions.',
  },
  {
    key: 'permission',
    q: 'Why Is A Permission Button Not Working?',
    a: 'If you denied a permission earlier, the browser may hide the dialog. Use Settings → Permissions → Allow, or reset site permissions in your browser settings.',
  },
  {
    key: 'theme',
    q: 'How Do I Change Theme Or Date Format?',
    a: 'Settings → Theme picks Automatic / Black / White / Lavender. Settings → Date & Time Format controls how dates and times appear for you.',
  },
  {
    key: 'deactivate',
    q: 'What Is The Difference Between Deactivate And Delete?',
    a: 'Deactivate pauses your account; signing in again reactivates it. Delete permanently removes your account and cannot be undone. Both live under Account Settings → Delete Or Deactivate.',
  },
  {
    key: 'owner',
    q: 'I Own A Team — Can I Delete My Account?',
    a: 'Not while you are still the org owner. Transfer ownership or delete the team first, then delete your account from Account Settings → Delete Or Deactivate.',
  },
  {
    key: 'scrims',
    q: 'How Do Scrims And Stats Work?',
    a: 'Coaches schedule scrims/tournaments from the Scrims section. Stats can match Free Fire scoreboard uploads to teammates by their Free Fire IGN.',
  },
  {
    key: 'still',
    q: 'Still Need Help?',
    a: 'Ask your team owner or coach first — most roster and guild issues are org-side. For account lockouts after deactivation, just sign in again to reactivate.',
  },
];

export function HelpSupportPage() {
  const canEdit = isAdminHost();
  const [custom, setCustom] = useState<HelpFaq[]>([]);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    helpApi
      .listHelpFaqs()
      .then((rows) => {
        if (!cancelled) setCustom(rows);
      })
      .catch(() => {
        if (!cancelled) setCustom([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const faqs: FaqItem[] = [
    ...BUILTIN_FAQS,
    ...custom.map((row) => ({
      key: row.id,
      id: row.id,
      q: row.question,
      a: row.answer,
    })),
  ];

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const question = String(data.get('question') ?? '').trim();
    const answer = String(data.get('answer') ?? '').trim();
    if (question.length < 3 || answer.length < 1) {
      setFormError('Write a question and an answer.');
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      const created = await helpApi.createHelpFaq({ question, answer });
      setCustom((prev) => [...prev, created]);
      form.reset();
    } catch {
      setFormError('Could not save that question. Try again.');
    } finally {
      setSaving(false);
    }
  };

  const remove = async (id: string) => {
    if (!window.confirm('Remove this question?')) return;
    setFormError(null);
    try {
      await helpApi.deleteHelpFaq(id);
      setCustom((prev) => prev.filter((row) => row.id !== id));
    } catch {
      setFormError('Could not remove that question.');
    }
  };

  return (
    <>
      <div className="topbar">
        <div>
          <h1>Help & Support</h1>
          <p>Questions and answers about Sacred Team Coach</p>
        </div>
      </div>
      <div className="content help-page">
        <p className="auth-footer" style={{ marginTop: 0 }}>
          <Link to="/settings">← Settings</Link>
        </p>

        {canEdit ? (
          <form
            className="help-add"
            aria-labelledby="help-add-title"
            onSubmit={(event) => void onSubmit(event)}
          >
            <h2 id="help-add-title">Add a question</h2>
            <p className="muted help-add-note">
              Saved questions show here for every signed-in user, under the
              built-in list.
            </p>
            <div className="field">
              <label htmlFor="help-question">
                Question <span aria-hidden="true">*</span>
              </label>
              <input
                id="help-question"
                name="question"
                type="text"
                required
                minLength={3}
                maxLength={200}
                enterKeyHint="next"
              />
            </div>
            <div className="field">
              <label htmlFor="help-answer">
                Answer <span aria-hidden="true">*</span>
              </label>
              <textarea
                id="help-answer"
                name="answer"
                required
                minLength={1}
                maxLength={4000}
                rows={4}
              />
            </div>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'Saving…' : 'Add question'}
            </button>
            {formError ? (
              <p className="error" role="alert">
                {formError}
              </p>
            ) : null}
          </form>
        ) : null}

        <section className="help-list" aria-labelledby="help-faq-title">
          <h2 id="help-faq-title">All questions</h2>
          {faqs.map((item) => (
            <article key={item.key} className="help-entry">
              <h3>{item.q}</h3>
              <p>{item.a}</p>
              {canEdit && item.id ? (
                <button
                  type="button"
                  className="btn btn-ghost help-remove"
                  onClick={() => void remove(item.id!)}
                >
                  Remove
                </button>
              ) : null}
            </article>
          ))}
        </section>
      </div>
    </>
  );
}
