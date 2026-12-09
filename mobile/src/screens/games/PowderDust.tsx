import React, { useEffect, useMemo, useRef } from 'react';
import { Animated } from 'react-native';
import { Circle, G } from 'react-native-svg';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

export type PowderSpotView = { x: number; y: number; by?: string };

/** Settled dust patches already on the table / board. */
export function PowderSpots({
  spots,
  radius,
}: {
  spots: PowderSpotView[];
  radius: number;
}) {
  return (
    <>
      {spots.map((s, i) => (
        <G key={`${s.x}-${s.y}-${i}`} opacity={0.7}>
          <Circle cx={s.x} cy={s.y} r={radius} fill="rgba(255,255,255,0.1)" />
          <Circle
            cx={s.x}
            cy={s.y}
            r={radius * 0.58}
            fill="rgba(255,252,240,0.16)"
          />
          <Circle
            cx={s.x - radius * 0.25}
            cy={s.y - radius * 0.15}
            r={radius * 0.12}
            fill="rgba(255,255,255,0.35)"
          />
          <Circle
            cx={s.x + radius * 0.3}
            cy={s.y + radius * 0.2}
            r={radius * 0.09}
            fill="rgba(255,255,255,0.28)"
          />
          <Circle
            cx={s.x + radius * 0.05}
            cy={s.y - radius * 0.32}
            r={radius * 0.07}
            fill="rgba(255,255,255,0.3)"
          />
        </G>
      ))}
    </>
  );
}

type Particle = {
  ox: number;
  oy: number;
  size: number;
  delay: number;
  progress: Animated.Value;
};

/**
 * Short “powder falling” burst onto `(x, y)` — speckles drop from above and
 * settle into a soft white cloud. Fires `onDone` when the animation ends.
 */
export function PowderFallBurst({
  x,
  y,
  radius,
  onDone,
}: {
  x: number;
  y: number;
  radius: number;
  onDone?: () => void;
}) {
  const particles = useMemo(() => {
    const list: Particle[] = [];
    for (let i = 0; i < 14; i++) {
      const angle = (i / 14) * Math.PI * 2;
      const spread = radius * (0.15 + (i % 5) * 0.12);
      list.push({
        ox: Math.cos(angle) * spread,
        oy: Math.sin(angle) * spread * 0.55,
        size: 0.7 + (i % 4) * 0.35,
        delay: (i % 5) * 35,
        progress: new Animated.Value(0),
      });
    }
    return list;
  }, [radius, x, y]);

  const doneRef = useRef(onDone);
  doneRef.current = onDone;

  useEffect(() => {
    const anims = particles.map((p) =>
      Animated.timing(p.progress, {
        toValue: 1,
        duration: 520,
        delay: p.delay,
        useNativeDriver: false,
      }),
    );
    const run = Animated.parallel(anims);
    run.start(({ finished }) => {
      if (finished) doneRef.current?.();
    });
    return () => run.stop();
  }, [particles]);

  return (
    <G>
      {/* Soft landing cloud that fades in */}
      <AnimatedCircle
        cx={x}
        cy={y}
        r={particles[0].progress.interpolate({
          inputRange: [0, 1],
          outputRange: [radius * 0.2, radius],
        })}
        fill={particles[0].progress.interpolate({
          inputRange: [0, 0.4, 1],
          outputRange: [
            'rgba(255,255,255,0)',
            'rgba(255,252,240,0.28)',
            'rgba(255,255,255,0.12)',
          ],
        })}
      />
      {particles.map((p, i) => {
        const startY = y - radius * 1.6 - (i % 3) * 3;
        const endY = y + p.oy;
        const endX = x + p.ox;
        return (
          <AnimatedCircle
            key={i}
            cx={p.progress.interpolate({
              inputRange: [0, 1],
              outputRange: [x + p.ox * 0.2, endX],
            })}
            cy={p.progress.interpolate({
              inputRange: [0, 1],
              outputRange: [startY, endY],
            })}
            r={p.size}
            fill={p.progress.interpolate({
              inputRange: [0, 0.7, 1],
              outputRange: [
                'rgba(255,255,255,0.95)',
                'rgba(255,252,240,0.7)',
                'rgba(255,255,255,0.15)',
              ],
            })}
          />
        );
      })}
    </G>
  );
}
