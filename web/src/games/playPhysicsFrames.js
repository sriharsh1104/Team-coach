export function playPhysicsFrames(frames, onFrame, msPerFrame, onDone, skipAnimation = false) {
    if (frames.length === 0) {
        onDone();
        return () => { };
    }
    if (skipAnimation) {
        const last = frames[frames.length - 1];
        const positions = {};
        last.forEach((pos, id) => { positions[id] = pos; });
        onFrame(positions);
        onDone();
        return () => { };
    }
    const start = performance.now();
    const totalMs = (frames.length - 1) * msPerFrame;
    let raf = 0;
    let cancelled = false;
    function tick(now) {
        if (cancelled)
            return;
        const elapsed = now - start;
        if (elapsed >= totalMs) {
            const finalPositions = {};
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
        const positions = {};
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
