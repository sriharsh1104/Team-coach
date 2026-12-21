import { apiErrorMessage } from '../api/apiErrorMessage';

export type AppErrorPayload = {
  title: string;
  message: string;
};

type ErrorListener = (payload: AppErrorPayload | null) => void;

let listener: ErrorListener | null = null;
let lastShownAt = 0;
let lastMessage = '';

export function setErrorListener(next: ErrorListener | null) {
  listener = next;
}

function isExpectedGuildAbsence(err: unknown): boolean {
  const status = (err as { response?: { status?: number } })?.response?.status;
  if (status !== 404) return false;
  return /not part of (a )?(guild|org)/i.test(apiErrorMessage(err, ''));
}

/**
 * Show the shared error dialog. Pass the caught error so the message returned
 * by the backend is displayed; a plain string is shown as written.
 */
export function showAppError(
  errorOrMessage: unknown,
  fallback = 'Something went wrong',
  title = 'Something Went Wrong',
) {
  if (isExpectedGuildAbsence(errorOrMessage)) return;

  const message =
    typeof errorOrMessage === 'string'
      ? errorOrMessage.trim() || fallback
      : apiErrorMessage(errorOrMessage, fallback);
  if (!message) return;

  const now = Date.now();
  // Screen code often reports a generic failure right after the API layer
  // already reported the backend message. Keep the backend wording.
  const generic = /^(could not|failed|something went wrong)/i.test(message);
  if (generic && now - lastShownAt < 2500 && lastMessage && lastMessage !== message) {
    return;
  }
  if (message === lastMessage && now - lastShownAt < 1200) return;

  lastShownAt = now;
  lastMessage = message;
  listener?.({ title, message });
}

/** Failure copy that used to appear in the top toast. */
export function isErrorToastMessage(message: string): boolean {
  return /\b(could not|couldn't|failed|failure|cannot reach|timed out|something went wrong|under maintenance|not available|permission is required|permission needed)\b/i.test(
    message,
  );
}

export function dismissAppError() {
  listener?.(null);
}
