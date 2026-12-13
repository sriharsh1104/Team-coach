export function unitVec(dx, dy) {
    const len = Math.hypot(dx, dy) || 1;
    return { x: dx / len, y: dy / len };
}
/**
 * First piece the cue/striker would kiss along `dir` — returns the ghost
 * centre (where the striking piece sits at contact) and the target centre.
 */
export function findGhostBall(cue, dir, obstacles, cueR) {
    let bestT = Infinity;
    let hit = null;
    for (const b of obstacles) {
        const ox = b.x - cue.x;
        const oy = b.y - cue.y;
        const proj = ox * dir.x + oy * dir.y;
        if (proj <= 0.05)
            continue;
        const closestX = cue.x + dir.x * proj;
        const closestY = cue.y + dir.y * proj;
        const dist = Math.hypot(b.x - closestX, b.y - closestY);
        const sumR = cueR + b.r;
        if (dist > sumR + 0.01)
            continue;
        const back = Math.sqrt(Math.max(0, sumR * sumR - dist * dist));
        const t = proj - back;
        if (t > 0.05 && t < bestT) {
            bestT = t;
            hit = b;
        }
    }
    if (!hit)
        return null;
    return {
        ghost: { x: cue.x + dir.x * bestT, y: cue.y + dir.y * bestT },
        target: { x: hit.x, y: hit.y },
        t: bestT,
    };
}
/**
 * Straight aim path that bounces once off a cushion when nothing is hit.
 * Points are table-space; `inset` keeps the ray off the rail face.
 */
export function aimWithBank(start, dir, width, height, inset, maxLen) {
    const pts = [start];
    let x = start.x;
    let y = start.y;
    let dx = dir.x;
    let dy = dir.y;
    let remaining = maxLen;
    let bounced = false;
    while (remaining > 0.5) {
        const left = inset;
        const right = width - inset;
        const top = inset;
        const bottom = height - inset;
        let tHit = remaining;
        let nx = 0;
        let ny = 0;
        if (dx < -1e-6) {
            const t = (left - x) / dx;
            if (t > 1e-4 && t < tHit) {
                tHit = t;
                nx = 1;
                ny = 0;
            }
        }
        else if (dx > 1e-6) {
            const t = (right - x) / dx;
            if (t > 1e-4 && t < tHit) {
                tHit = t;
                nx = -1;
                ny = 0;
            }
        }
        if (dy < -1e-6) {
            const t = (top - y) / dy;
            if (t > 1e-4 && t < tHit) {
                tHit = t;
                nx = 0;
                ny = 1;
            }
        }
        else if (dy > 1e-6) {
            const t = (bottom - y) / dy;
            if (t > 1e-4 && t < tHit) {
                tHit = t;
                nx = 0;
                ny = -1;
            }
        }
        x += dx * tHit;
        y += dy * tHit;
        remaining -= tHit;
        pts.push({ x, y });
        if (nx === 0 && ny === 0)
            break;
        if (bounced)
            break;
        const dot = dx * nx + dy * ny;
        dx -= 2 * dot * nx;
        dy -= 2 * dot * ny;
        bounced = true;
        x += dx * 0.05;
        y += dy * 0.05;
    }
    return pts;
}
