/**
 * Web port of mobile/src/games/playPhysicsFrames.ts.
 *
 * Walks a Pool/Carrom `frames` array in real time, interpolating smoothly
 * between the ~30 fps physics samples. Instead of Animated.Value, this
 * version calls `onFrame` on every animation frame with an interpolated
 * positions map, letting callers choose their own update mechanism
 * (setState, direct DOM attribute, etc.).
 *
 * Pass `skipAnimation = true` (from a prefers-reduced-motion check) to
 * jump straight to the final frame and call onDone immediately.
 *
 * Returns a cancel function; call it from effect cleanup to prevent a
 * superseding shot from racing with an in-flight replay.
 */
export type PiecePos = { x: number; y: number };

export function playPhysicsFrames(
  frames: PiecePos[][],
  onFrame: (positions: Record<number, PiecePos>) => void,
  msPerFrame: number,
  onDone: () => void,
  skipAnimation = false,
): () => void {
  if (frames.length === 0) {
    onDone();
    return () => {};
  }

  if (skipAnimation) {
    const last = frames[frames.length - 1];
    const positions: Record<number, PiecePos> = {};
    last.forEach((pos, id) => { positions[id] = pos; });
    onFrame(positions);
    onDone();
    return () => {};
  }

  const start = performance.now();
  const totalMs = (frames.length - 1) * msPerFrame;
  let raf = 0;
  let cancelled = false;

  function tick(now: number) {
    if (cancelled) return;
    const elapsed = now - start;

    if (elapsed >= totalMs) {
      const finalPositions: Record<number, PiecePos> = {};
      frames[frames.length - 1].forEach((pos, id) => { finalPositions[id] = pos; });
      onFrame(finalPositions);
      onDone();
      return;
    }

    const frameFloat = elapsed / msPerFrame;
    const i0 = Math.floor(frameFloat);
    const t = frameFloat - i0;
    const f0 = frames[i0];
    const f1 = frames[Math.min(i0 + 1, frames.length - 1)];

    const positions: Record<number, PiecePos> = {};
    f0.forEach((pos, id) => {
      const p1 = f1[id] ?? pos;
      positions[id] = {
        x: pos.x + (p1.x - pos.x) * t,
        y: pos.y + (p1.y - pos.y) * t,
      };
    });
    onFrame(positions);

    raf = requestAnimationFrame(tick);
  }

  raf = requestAnimationFrame(tick);
  return () => {
    cancelled = true;
    cancelAnimationFrame(raf);
  };
}
