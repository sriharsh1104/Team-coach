import { Animated } from 'react-native';

export type PieceAnim = { x: Animated.Value; y: Animated.Value };

/**
 * Walks a Pool/Carrom `frames` array in real time, interpolating smoothly
 * between the (comparatively sparse, ~30fps) physics samples rather than
 * snapping frame-to-frame — driven by requestAnimationFrame and written
 * straight into each piece's Animated.Value, so a shot's replay never waits
 * on a React re-render to keep moving.
 *
 * Returns a cancel function; always call it from the effect cleanup that
 * started the playback, or a superseding shot can race it.
 */
export function playPhysicsFrames(
  frames: { x: number; y: number }[][],
  anims: Record<number, PieceAnim>,
  msPerFrame: number,
  onDone: () => void,
): () => void {
  if (frames.length === 0) {
    onDone();
    return () => {};
  }
  const start = Date.now();
  const totalMs = (frames.length - 1) * msPerFrame;
  let raf = 0;
  let cancelled = false;

  const apply = (frame: { x: number; y: number }[]) => {
    frame.forEach((pos, id) => {
      const anim = anims[id];
      if (!anim) return;
      anim.x.setValue(pos.x);
      anim.y.setValue(pos.y);
    });
  };

  function tick() {
    if (cancelled) return;
    const elapsed = Date.now() - start;
    if (elapsed >= totalMs) {
      apply(frames[frames.length - 1]);
      onDone();
      return;
    }
    const frameFloat = elapsed / msPerFrame;
    const i0 = Math.floor(frameFloat);
    const t = frameFloat - i0;
    const f0 = frames[i0];
    const f1 = frames[Math.min(i0 + 1, frames.length - 1)];
    f0.forEach((pos, id) => {
      const anim = anims[id];
      if (!anim) return;
      const p1 = f1[id];
      anim.x.setValue(pos.x + (p1.x - pos.x) * t);
      anim.y.setValue(pos.y + (p1.y - pos.y) * t);
    });
    raf = requestAnimationFrame(tick);
  }

  tick();
  return () => {
    cancelled = true;
    cancelAnimationFrame(raf);
  };
}
