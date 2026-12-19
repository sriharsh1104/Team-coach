import React from 'react';
import { View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

type Props = {
  size?: number;
  segments: number;
  viewedFlags: boolean[];
  children: React.ReactNode;
};

/** WhatsApp-style segmented ring: green unread, grey viewed. */
export function StatusRing({
  size = 68,
  segments,
  viewedFlags,
  children,
}: Props) {
  const stroke = 2.6;
  const radius = (size - stroke) / 2;
  const cx = size / 2;
  const cy = size / 2;
  const count = Math.max(1, segments);
  const gap = count === 1 ? 0 : 8;
  const sweep = (360 - gap * count) / count;
  const circumference = 2 * Math.PI * radius;

  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} style={{ position: 'absolute' }}>
        {Array.from({ length: count }).map((_, i) => {
          const viewed = viewedFlags[i] ?? false;
          const length = (sweep / 360) * circumference;
          const dash = `${length} ${circumference - length}`;
          const rotate = -90 + i * (sweep + gap);
          return (
            <Circle
              key={i}
              cx={cx}
              cy={cy}
              r={radius}
              stroke={viewed ? '#9aa0a6' : '#25D366'}
              strokeWidth={stroke}
              fill="none"
              strokeDasharray={dash}
              strokeLinecap="round"
              transform={`rotate(${rotate} ${cx} ${cy})`}
            />
          );
        })}
      </Svg>
      {children}
    </View>
  );
}
