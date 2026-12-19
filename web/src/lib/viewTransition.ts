type TransitionDirection = 'forward' | 'backward';

type StartViewTransition = (
  callbackOrOptions:
    | (() => void | Promise<void>)
    | {
        update: () => void | Promise<void>;
        types?: string[];
      },
) => { finished: Promise<void> };

/**
 * Directional same-document View Transition with an instant DOM fallback.
 * Types map to `:active-view-transition-type(forward|backward)` in CSS.
 *
 * `update` must commit the destination DOM before it returns. View transitions
 * snapshot as soon as the callback finishes, so an async React render would
 * capture the old tab and flash when the real update landed.
 */
export function startDirectionalTransition(
  update: () => void,
  direction: TransitionDirection,
): void {
  const start = (
    document as Document & { startViewTransition?: StartViewTransition }
  ).startViewTransition;

  if (typeof start !== 'function') {
    update();
    return;
  }

  try {
    const transition = start.call(document, { update, types: [direction] });
    transition.finished.catch(() => {});
  } catch {
    // Older VT implementations only accept a callback.
    start.call(document, update);
  }
}
