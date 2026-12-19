import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Image,
  Modal,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { apiClient } from '../api/client';
import { ThemeColors } from '../theme';
import { useThemedStyles } from '../theme/useThemedStyles';
import {
  clearMaintenance,
  isMaintenanceActive,
  subscribeMaintenance,
} from './maintenanceBus';
import { GlassBackdrop } from './glass';

const sacredLogo = require('../../assets/sacred-logo-transparent.png');

/** How often to ping `/health` while the lock is up. */
const RECOVERY_POLL_MS = 4000;

/**
 * Full-screen hard lock while the API returns 502/503 (deploy / maintenance).
 * Blocks all interaction — no dismiss — and polls `/health` until the server
 * answers again. Mounted once in AppShell above the navigator.
 */
export function MaintenanceLock() {
  const styles = useThemedStyles(lockStyles);
  const insets = useSafeAreaInsets();
  const [visible, setVisible] = useState(isMaintenanceActive);
  const polling = useRef(false);

  useEffect(() => subscribeMaintenance(setVisible), []);

  const probe = useCallback(async () => {
    if (polling.current || !isMaintenanceActive()) return;
    polling.current = true;
    try {
      await apiClient.get('/health', {
        skipErrorToast: true,
        skipLoader: true,
        timeout: 8000,
      } as Record<string, unknown>);
      clearMaintenance();
    } catch {
      // Still down — stay locked; the next interval / foreground will retry.
    } finally {
      polling.current = false;
    }
  }, []);

  useEffect(() => {
    if (!visible) return;
    void probe();
    const timer = setInterval(() => void probe(), RECOVERY_POLL_MS);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void probe();
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [visible, probe]);

  if (!visible) return null;

  return (
    <Modal
      visible
      transparent={false}
      animationType="fade"
      onRequestClose={() => undefined}
    >
      <View
        style={[
          styles.root,
          { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 },
        ]}
        accessibilityViewIsModal
        accessibilityLabel="Server Under Maintenance"
      >
        <GlassBackdrop />
        <Image source={sacredLogo} style={styles.logo} resizeMode="contain" />
        <Text style={styles.title}>Server Under Maintenance</Text>
        <Text style={styles.body}>
          Please wait — you will be able to continue automatically when the
          server is back.
        </Text>
        <ActivityIndicator style={styles.spinner} accessibilityLabel="Checking server" />
        <Text style={styles.hint}>Checking server…</Text>
      </View>
    </Modal>
  );
}

function lockStyles(c: ThemeColors) {
  return StyleSheet.create({
    root: {
      flex: 1,
      backgroundColor: c.bg,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 32,
      gap: 12,
    },
    logo: { width: 120, height: 120, marginBottom: 8 },
    title: {
      fontSize: 24,
      fontWeight: '800',
      color: c.text,
      textAlign: 'center',
      textTransform: 'capitalize',
    },
    body: {
      fontSize: 15,
      lineHeight: 22,
      color: c.textMuted,
      textAlign: 'center',
      maxWidth: 340,
    },
    spinner: { marginTop: 20 },
    hint: { fontSize: 13, color: c.textDim, textAlign: 'center' },
  });
}
