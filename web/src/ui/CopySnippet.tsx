import { useEffect, useId, useRef } from 'react';
import { copyText } from '../lib/copyText';

const copyTimers = new WeakMap<HTMLButtonElement, number>();
let lastCopyMessage = '';
let copyListenerReady = false;

function reportCopy(button: HTMLButtonElement, ok: boolean) {
  const tip = button.nextElementSibling;
  if (!(tip instanceof HTMLElement)) return;
  window.clearTimeout(copyTimers.get(button));
  button.removeAttribute('data-copied');
  button.removeAttribute('data-failed');
  let message = ok ? 'Copied' : 'Copy failed';
  if (message === lastCopyMessage) message += '\u00A0';
  lastCopyMessage = message;
  tip.textContent = '';
  void button.offsetWidth;
  button.setAttribute(ok ? 'data-copied' : 'data-failed', '');
  requestAnimationFrame(() => {
    tip.textContent = message;
  });
  copyTimers.set(
    button,
    window.setTimeout(() => {
      button.removeAttribute('data-copied');
      button.removeAttribute('data-failed');
      tip.textContent = '';
    }, 2000),
  );
}

function legacyCopy(text: string) {
  const previousFocus = document.activeElement;
  const field = Object.assign(document.createElement('textarea'), {
    value: text,
  });
  field.setAttribute('readonly', '');
  field.style.cssText = 'position:fixed;inset-block-start:0;opacity:0';
  document.body.append(field);
  field.select();
  try {
    return document.execCommand('copy');
  } finally {
    field.remove();
    if (previousFocus instanceof HTMLElement) {
      previousFocus.focus({ preventScroll: true });
    }
  }
}

async function copyFromButton(
  button: HTMLButtonElement,
  target: HTMLElement | null,
) {
  const text = target?.innerText.trim() || '';
  if (!text) return;
  let ok = await copyText(text);
  if (!ok) ok = legacyCopy(text);
  reportCopy(button, ok);
}

export function useCopySnippetListener() {
  useEffect(() => {
    if (copyListenerReady || typeof document === 'undefined') return;
    copyListenerReady = true;
    if ('CommandEvent' in window) {
      document.addEventListener(
        'command',
        (event) => {
          const commandEvent = event as Event & {
            command?: string;
            source?: EventTarget | null;
          };
          if (!commandEvent.command?.startsWith('--copy')) return;
          const button = commandEvent.source;
          if (!(button instanceof HTMLButtonElement)) return;
          if (!button.closest('.copy-snippet')) return;
          const id = button.getAttribute('commandfor');
          const target = id ? document.getElementById(id) : null;
          void copyFromButton(button, target);
        },
        true,
      );
      return;
    }
    document.addEventListener('click', (event) => {
      if (event.defaultPrevented) return;
      if (!(event.target instanceof Element)) return;
      const button = event.target.closest(
        '.copy-snippet button[command^="--copy"]',
      );
      if (!(button instanceof HTMLButtonElement)) return;
      const id = button.getAttribute('commandfor');
      const target = id ? document.getElementById(id) : null;
      void copyFromButton(button, target);
    });
  }, []);
}

export function CopySnippet({
  label,
  code,
}: {
  label: string;
  code: string;
}) {
  const snippetId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const button = buttonRef.current;
    if (!button) return;
    button.setAttribute('command', '--copy');
    button.setAttribute('commandfor', snippetId);
  }, [snippetId]);

  return (
    <div className="copy-snippet copyable">
      <div className="copy-snippet-bar">
        <span className="copy-snippet-label">{label}</span>
        <span className="copy">
          <button
            ref={buttonRef}
            type="button"
            className="copy-button"
            aria-label={`Copy ${label}`}
          >
            <svg
              className="icon-copy"
              viewBox="0 0 24 24"
              width="16"
              height="16"
              aria-hidden="true"
            >
              <rect
                x="9"
                y="9"
                width="13"
                height="13"
                rx="2"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              />
              <path
                d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              />
            </svg>
            <svg
              className="icon-check"
              viewBox="0 0 24 24"
              width="16"
              height="16"
              aria-hidden="true"
            >
              <path
                d="M5 12.5 9.5 17 19 7"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              />
            </svg>
          </button>
          <span className="tip" role="status" />
        </span>
      </div>
      <pre tabIndex={0}>
        <code id={snippetId}>{code}</code>
      </pre>
    </div>
  );
}
