import React from 'react';
import { StyleSheet, Text, TextStyle } from 'react-native';
import { useOnlineStatus } from '../net/useOnlineStatus';
import { pingColor, useServerPing } from '../perf/serverPing';

/**
 * Inline "(42ms)" next to the org name — live server round-trip, refreshed
 * every 3 s. Shows "(Offline)" immediately when disconnected or unreachable
 * so the rest of the screen (especially chat composer) stays unobstructed.
 */
export function PingLabel({ style }: { style?: TextStyle }) {
  const online = useOnlineStatus();
  const { ms, failed, offline } = useServerPing();
  const isOffline = !online || !!offline || failed;
  if (!isOffline && ms === null) return null;
  const color = pingColor(isOffline ? null : ms, isOffline);
  return (
    <Text
      style={[styles.label, { color }, style]}
      accessibilityLabel={isOffline ? 'Offline' : 'Server ping'}
    >
      {' '}({isOffline || ms === null ? 'Offline' : `${ms}ms`})
    </Text>
  );
}

const styles = StyleSheet.create({
  label: {
    fontSize: 11,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
});
