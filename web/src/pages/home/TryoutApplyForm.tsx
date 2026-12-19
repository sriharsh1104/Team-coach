import {
  FormEvent,
  useEffect,
  useId,
  useRef,
  useState,
  type InputHTMLAttributes,
} from 'react';
import { submitTryout } from '../../api/tryouts';
import { ROLE_LABELS, ROLE_OPTIONS, type RoleOption } from '../../api/roles';
import { AppDialog } from '../../ui/AppDialog';

const FIELDS = [
  'ign',
  'realName',
  'email',
  'contact',
  'uid',
  'clipsUrl',
] as const;

type FieldName = (typeof FIELDS)[number] | 'role';

function errorMessage(err: unknown, fallback: string) {
  const msg = (err as { response?: { data?: { message?: string | string[] } } })
    ?.response?.data?.message;
  return Array.isArray(msg) ? msg.join(', ') : msg?.toString() || fallback;
}

function syncInvalid(el: HTMLInputElement) {
  const invalid = el.matches(':user-invalid');
  el.setAttribute('aria-invalid', invalid ? 'true' : 'false');
  const errorId = el.dataset.error;
  if (!errorId) return;
  const ids = (el.getAttribute('aria-describedby') || '')
    .split(/\s+/)
    .filter((id) => id && id !== errorId);
  if (invalid) ids.push(errorId);
  if (ids.length) el.setAttribute('aria-describedby', ids.join(' '));
  else el.removeAttribute('aria-describedby');
}

export function TryoutApplyForm({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const formId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const [role, setRole] = useState<RoleOption | ''>('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [roleError, setRoleError] = useState(false);

  useEffect(() => {
    if (!open) {
      setDone(false);
      setError(null);
      setBusy(false);
      setRole('');
      setRoleError(false);
      formRef.current?.reset();
    }
  }, [open]);

  useEffect(() => {
    const form = formRef.current;
    if (!form || !open) return;
    const inputs = [...form.querySelectorAll('input')].filter(
      (el): el is HTMLInputElement => el instanceof HTMLInputElement && el.type !== 'radio',
    );
    for (const input of inputs) input.setAttribute('aria-invalid', 'false');
    const onSync = (event: Event) => {
      if (event.target instanceof HTMLInputElement && event.target.type !== 'radio') {
        syncInvalid(event.target);
      }
    };
    form.addEventListener('blur', onSync, true);
    form.addEventListener('input', onSync);
    return () => {
      form.removeEventListener('blur', onSync, true);
      form.removeEventListener('input', onSync);
    };
  }, [open, done]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const firstRadio = form.querySelector<HTMLInputElement>('input[name="role"]');
    if (!role) {
      setRoleError(true);
      firstRadio?.focus();
      return;
    }
    const data = new FormData(form);
    setBusy(true);
    setError(null);
    try {
      await submitTryout({
        ign: String(data.get('ign') ?? ''),
        realName: String(data.get('realName') ?? ''),
        email: String(data.get('email') ?? ''),
        contact: String(data.get('contact') ?? ''),
        uid: String(data.get('uid') ?? ''),
        role,
        clipsUrl: String(data.get('clipsUrl') ?? ''),
      });
      setDone(true);
    } catch (err) {
      setError(errorMessage(err, 'Could not send the tryout request'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AppDialog open={open} onClose={onClose} title="Apply for tryouts" wide>
      {done ? (
        <div className="tryout-success">
          <p>
            Thank you for applying. Check your email — for further connection
            you will receive an email regarding this.
          </p>
          <button type="button" className="btn" onClick={onClose}>
            Close
          </button>
        </div>
      ) : (
        <form
          ref={formRef}
          id={formId}
          className="tryout-form"
          method="post"
          action="#tryout-apply"
          aria-labelledby={`${formId}-title`}
          onSubmit={onSubmit}
        >
          <p id={`${formId}-title`} className="tryout-lead">
            Share your details and gameplay clips. The owner reviews every
            request.
          </p>

          <Field
            name="ign"
            label="IGN"
            autoComplete="nickname"
            autoCapitalize="characters"
            required
            minLength={2}
            maxLength={32}
            autoFocus
            error="Enter your in-game name."
          />
          <Field
            name="realName"
            label="Real name"
            autoComplete="name"
            required
            minLength={2}
            maxLength={80}
            error="Enter your real name."
          />
          <Field
            name="email"
            label="Email"
            type="email"
            autoComplete="email"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            required
            error="Enter an email address in the format you@example.com."
          />
          <Field
            name="contact"
            label="Contact number"
            type="tel"
            autoComplete="tel"
            inputMode="tel"
            required
            pattern="^\+?[0-9][0-9\s-]{6,18}[0-9]$"
            error="Enter a contact number with at least 8 digits."
          />
          <Field
            name="uid"
            label="UID number"
            inputMode="numeric"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            required
            pattern="\d{5,20}"
            error="Enter your UID as 5 to 20 digits."
          />

          <fieldset className="tryout-roles">
            <legend>
              Role <span aria-hidden="true">*</span>
            </legend>
            {ROLE_OPTIONS.map((option) => (
              <label key={option} className="tryout-role">
                <input
                  type="radio"
                  name="role"
                  value={option}
                  required
                  checked={role === option}
                  onChange={() => {
                    setRole(option);
                    setRoleError(false);
                  }}
                />
                {ROLE_LABELS[option]}
              </label>
            ))}
            {roleError ? (
              <p className="tryout-error" role="alert">
                Choose the role you play.
              </p>
            ) : null}
          </fieldset>

          <Field
            name="clipsUrl"
            label="Link for clips of gameplay"
            type="url"
            autoComplete="url"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            required
            error="Enter a clip link that starts with https://"
            hint="YouTube, Instagram, Drive, or any public clip URL."
          />

          {error ? (
            <p className="error" role="alert">
              {error}
            </p>
          ) : null}

          <button type="submit" className="btn" disabled={busy}>
            {busy ? 'Sending…' : 'Submit application'}
          </button>
        </form>
      )}
    </AppDialog>
  );
}

function Field({
  name,
  label,
  error,
  hint,
  ...input
}: {
  name: FieldName;
  label: string;
  error: string;
  hint?: string;
} & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = `${id}-error`;
  return (
    <div className="field">
      <label htmlFor={id}>
        {label} <span aria-hidden="true">*</span>
      </label>
      {hint ? (
        <span id={hintId} className="tryout-hint">
          {hint}
        </span>
      ) : null}
      <input
        id={id}
        name={name}
        aria-describedby={hintId}
        data-error={errorId}
        {...input}
      />
      <p id={errorId} className="tryout-error">
        {error}
      </p>
    </div>
  );
}
