/**
 * Directional same-document View Transition with an instant DOM fallback.
 * Types map to `:active-view-transition-type(forward|backward)` in CSS.
 */
export function startDirectionalTransition(update, direction) {
    const start = document.startViewTransition;
    if (typeof start !== 'function') {
        update();
        return;
    }
    try {
        start.call(document, { update, types: [direction] });
    }
    catch {
        // Older VT implementations only accept a callback.
        start.call(document, update);
    }
}
