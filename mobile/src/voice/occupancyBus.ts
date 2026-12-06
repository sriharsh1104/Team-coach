type Listener = () => void;

const listeners = new Set<Listener>();

/**
 * Local nudge when this device joins/leaves voice — chat headset hooks
 * refresh occupancy without waiting for the poll / SSE round-trip.
 */
export function emitVoiceOccupancyChanged() {
  listeners.forEach((fn) => {
    try {
      fn();
    } catch {
      // ignore listener errors
    }
  });
}

export function onVoiceOccupancyChanged(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
