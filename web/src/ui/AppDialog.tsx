import { useEffect, useId, useRef, type ReactNode } from 'react';

/**
 * The one overlay for the web app.
 * Native modal dialog: focus trap, Esc, light-dismiss, same chrome everywhere.
 */
export function AppDialog({
  open,
  onClose,
  title,
  wide = false,
  className,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  wide?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if ('closedBy' in HTMLDialogElement.prototype) return;
    const onClick = (event: MouseEvent) => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      const inBox =
        rect.top <= event.clientY &&
        event.clientY <= rect.top + rect.height &&
        rect.left <= event.clientX &&
        event.clientX <= rect.left + rect.width;
      if (!inBox) dialog.close();
    };
    dialog.addEventListener('click', onClick);
    return () => dialog.removeEventListener('click', onClick);
  }, []);

  return (
    <dialog
      ref={ref}
      className={['app-dialog', wide ? 'app-dialog--wide' : '', className ?? '']
        .filter(Boolean)
        .join(' ')}
      closedby="any"
      aria-labelledby={titleId}
      onClose={onClose}
    >
      <header className="app-dialog-head">
        <h2 id={titleId}>{title}</h2>
        <button
          type="button"
          className="app-dialog-close"
          aria-label="Close"
          onClick={onClose}
        >
          ×
        </button>
      </header>
      <div className="app-dialog-body">{children}</div>
    </dialog>
  );
}
